import { supabase } from './supabase';
import type { UserProfile } from './auth';

export interface DbTrip {
  id: string;
  load_number: string;
  truck_number: string;
  trailer_number: string;
  origin: string;
  destination: string;
  stops: string[];
  border_crossing: boolean;
  start_date: string;
  finish_date: string | null;
  status: 'assigned' | 'confirmed' | 'active' | 'complete' | 'cancelled';
  created_by: string | null;
  created_at: string;
  trip_drivers?: {
    id: string;
    driver_id: string;
    load_confirmed: boolean;
    instructions: string;
    last_lat: number | null;
    last_lng: number | null;
    last_location_at: string | null;
  }[];
}

export interface ActivityLogRow {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
  actor?: { full_name: string } | null;
}

export async function logFleetActivity(
  actorId: string,
  action: string,
  entityType: string,
  entityId?: string,
  details: Record<string, unknown> = {}
) {
  await supabase.from('activity_logs').insert({
    actor_id: actorId,
    action,
    entity_type: entityType,
    entity_id: entityId ?? null,
    details,
  });
}

export async function fetchDrivers(): Promise<UserProfile[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('role', 'driver')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as UserProfile[];
}

export async function createDriverAccount(input: {
  full_name: string;
  driver_id: string;
  email: string;
  phone: string;
  password: string;
}): Promise<UserProfile> {
  const { data, error } = await supabase.functions.invoke('create-driver', {
    body: input,
  });
  if (error || data?.error) {
    throw new Error(data?.error || error?.message || 'Failed to create driver');
  }
  return data.driver as UserProfile;
}

export async function updateDriverContact(
  actorId: string,
  driverUuid: string,
  updates: { phone: string; email: string }
) {
  const { error } = await supabase
    .from('profiles')
    .update({ phone: updates.phone, email: updates.email })
    .eq('id', driverUuid);

  if (error) throw error;
  await logFleetActivity(actorId, 'DRIVER_UPDATED', 'driver', driverUuid, updates);
}

export async function fetchTrips(): Promise<DbTrip[]> {
  const { data, error } = await supabase
    .from('trips')
    .select('*, trip_drivers(*)')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as DbTrip[];
}

export interface SaveTripInput {
  id?: string;
  load_number: string;
  truck_number: string;
  trailer_number: string;
  origin: string;
  destination: string;
  stops: string[];
  border_crossing: boolean;
  start_date: string;
  finish_date: string;
  driver_ids: string[];
}

export async function saveTripRecord(actorId: string, input: SaveTripInput): Promise<string> {
  let tripId = input.id;

  if (tripId) {
    const { error } = await supabase
      .from('trips')
      .update({
        load_number: input.load_number,
        truck_number: input.truck_number,
        trailer_number: input.trailer_number,
        origin: input.origin,
        destination: input.destination,
        stops: input.stops,
        border_crossing: input.border_crossing,
        start_date: input.start_date,
        finish_date: input.finish_date || null,
      })
      .eq('id', tripId);

    if (error) throw error;
    await supabase.from('trip_drivers').delete().eq('trip_id', tripId);
  } else {
    const { data, error } = await supabase
      .from('trips')
      .insert({
        load_number: input.load_number,
        truck_number: input.truck_number,
        trailer_number: input.trailer_number,
        origin: input.origin,
        destination: input.destination,
        stops: input.stops,
        border_crossing: input.border_crossing,
        start_date: input.start_date,
        finish_date: input.finish_date || null,
        created_by: actorId,
      })
      .select('id')
      .single();

    if (error || !data) throw error ?? new Error('Failed to create trip');
    tripId = data.id;
  }

  const uniqueDrivers = Array.from(new Set(input.driver_ids.filter(Boolean))).slice(0, 2);
  if (uniqueDrivers.length > 0) {
    const rows = uniqueDrivers.map((dId) => ({
      trip_id: tripId,
      driver_id: dId,
    }));
    const { error: assignErr } = await supabase.from('trip_drivers').insert(rows);
    if (assignErr) throw assignErr;
  }

  await logFleetActivity(
    actorId,
    input.id ? 'TRIP_UPDATED' : 'TRIP_CREATED',
    'trip',
    tripId,
    { load_number: input.load_number, truck_number: input.truck_number }
  );

  return tripId!;
}

export async function cancelTripRecord(actorId: string, tripId: string, loadNumber: string) {
  const { error } = await supabase
    .from('trips')
    .update({ status: 'cancelled' })
    .eq('id', tripId);

  if (error) throw error;
  await logFleetActivity(actorId, 'TRIP_CANCELLED', 'trip', tripId, { load_number: loadNumber });
}

export async function fetchActivityLogs(limit = 30): Promise<ActivityLogRow[]> {
  const { data, error } = await supabase
    .from('activity_logs')
    .select('*, actor:profiles!activity_logs_actor_id_fkey(full_name)')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data ?? []) as ActivityLogRow[];
}
