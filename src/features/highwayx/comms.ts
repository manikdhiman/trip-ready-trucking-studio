import { supabase } from './supabase';
import { uploadPrivateFile } from './storage';
import { logFleetActivity } from './fleet';

export interface DbMessage {
  id: string;
  driver_thread_id: string;
  sender_id: string;
  body: string | null;
  attachment_file_id: string | null;
  created_at: string;
  sender?: { full_name: string; role: 'admin' | 'driver' } | null;
  attachment?: { id: string; storage_path: string; file_type: string } | null;
}

export async function fetchThreadMessages(driverThreadId: string): Promise<DbMessage[]> {
  const { data, error } = await supabase
    .from('messages')
    .select(
      '*, sender:profiles!messages_sender_id_fkey(full_name, role), attachment:trip_files(id, storage_path, file_type)'
    )
    .eq('driver_thread_id', driverThreadId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return (data ?? []) as DbMessage[];
}

export async function sendChatMessage(params: {
  driverThreadId: string;
  senderId: string;
  body: string;
  attachmentFile?: File | null;
  tripId?: string | null;
}): Promise<DbMessage> {
  let attachmentFileId: string | null = null;

  if (params.attachmentFile) {
    const uploaded = await uploadPrivateFile({
      driverId: params.driverThreadId,
      tripId: params.tripId ?? null,
      category: 'chat',
      rawFile: params.attachmentFile,
    });
    attachmentFileId = uploaded.id;
  }

  const { data, error } = await supabase
    .from('messages')
    .insert({
      driver_thread_id: params.driverThreadId,
      sender_id: params.senderId,
      body: params.body.trim() || null,
      attachment_file_id: attachmentFileId,
    })
    .select(
      '*, sender:profiles!messages_sender_id_fkey(full_name, role), attachment:trip_files(id, storage_path, file_type)'
    )
    .single();

  if (error || !data) throw error ?? new Error('Failed to send message');

  await logFleetActivity(params.senderId, 'MESSAGE_SENT', 'message', data.id, {
    driver_thread_id: params.driverThreadId,
    has_attachment: Boolean(attachmentFileId),
  });

  return data as DbMessage;
}

export function subscribeToDriverThread(
  driverThreadId: string,
  onNewMessage: (msg: DbMessage) => void
) {
  if (typeof window === 'undefined') return () => {};

  const channel = supabase
    .channel(`chat:${driverThreadId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `driver_thread_id=eq.${driverThreadId}`,
      },
      async (payload) => {
        const { data } = await supabase
          .from('messages')
          .select(
            '*, sender:profiles!messages_sender_id_fkey(full_name, role), attachment:trip_files(id, storage_path, file_type)'
          )
          .eq('id', payload.new.id)
          .single();

        if (data) onNewMessage(data as DbMessage);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Requirement #8: Per-driver, per-trip Trip Instructions (pit stops, gas stations, tank fill level)
 */
export async function saveTripDriverInstructions(params: {
  adminId: string;
  tripId: string;
  driverId: string;
  instructions: string;
}) {
  const { error } = await supabase
    .from('trip_drivers')
    .update({ instructions: params.instructions })
    .eq('trip_id', params.tripId)
    .eq('driver_id', params.driverId);

  if (error) throw error;

  await logFleetActivity(params.adminId, 'INSTRUCTIONS_UPDATED', 'trip', params.tripId, {
    driver_id: params.driverId,
  });
}
