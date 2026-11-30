import { supabase } from './supabase';

export interface DriverGpsPoint {
  trip_id: string;
  driver_id: string;
  last_lat: number | null;
  last_lng: number | null;
  last_location_at: string | null;
}

/**
 * Haversine distance in miles between two GPS coordinates
 */
export function calculateDistanceMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3958.8; // Earth radius in miles
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function estimateEtaText(distanceMiles: number, avgSpeedMph = 58): string {
  if (distanceMiles <= 0.5) return 'Arriving now';
  const totalMinutes = Math.round((distanceMiles / avgSpeedMph) * 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

export async function pushDriverLocation(
  tripId: string,
  driverId: string,
  lat: number,
  lng: number
) {
  const { error } = await supabase
    .from('trip_drivers')
    .update({
      last_lat: lat,
      last_lng: lng,
      last_location_at: new Date().toISOString(),
    })
    .eq('trip_id', tripId)
    .eq('driver_id', driverId);

  if (error) throw error;
}

/**
 * Watches phone GPS while a trip is active (SSR-safe)
 */
export function startLiveGpsWatcher(params: {
  tripId: string;
  driverId: string;
  onLocation?: (lat: number, lng: number) => void;
  onError?: (message: string) => void;
}): () => void {
  if (typeof window === 'undefined' || !('geolocation' in navigator)) {
    return () => {};
  }

  let lastSentAt = 0;
  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      params.onLocation?.(latitude, longitude);

      // Throttle DB writes to once every 15 seconds
      const now = Date.now();
      if (now - lastSentAt >= 15_000) {
        lastSentAt = now;
        pushDriverLocation(params.tripId, params.driverId, latitude, longitude).catch(() => {});
      }
    },
    (err) => {
      params.onError?.(err.message);
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }
  );

  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}

export function subscribeToFleetLocations(onUpdate: (row: DriverGpsPoint) => void) {
  if (typeof window === 'undefined') return () => {};

  const channel = supabase
    .channel('fleet-gps')
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'trip_drivers' },
      (payload) => {
        onUpdate(payload.new as DriverGpsPoint);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
