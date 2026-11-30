import { supabase } from './supabase';
import { logFleetActivity } from './fleet';

export type NotifyChannel = 'app' | 'sms' | 'email';

export async function updateDriverNotifyPreference(
  driverId: string,
  channel: NotifyChannel
) {
  const { error } = await supabase
    .from('profiles')
    .update({ notify_preference: channel })
    .eq('id', driverId);

  if (error) throw error;
  await logFleetActivity(driverId, 'NOTIFY_PREF_UPDATED', 'profile', driverId, {
    notify_preference: channel,
  });
}

export async function dispatchDriverNotification(params: {
  driverId: string;
  title: string;
  message: string;
}) {
  const { data, error } = await supabase.functions.invoke('send-notification', {
    body: params,
  });
  if (error) {
    console.warn('Notification dispatch fallback:', error.message);
  }
  return data;
}
