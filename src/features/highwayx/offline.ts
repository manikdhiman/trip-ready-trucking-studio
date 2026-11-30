const QUEUE_KEY = 'highwayx_offline_queue_v1';

export interface OfflineQueueItem {
  id: string;
  kind: 'confirm_load' | 'start_trip' | 'gps_ping' | 'expense_json';
  payload: Record<string, unknown>;
  createdAt: string;
}

export function getOfflineQueue(): OfflineQueueItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineAction(
  kind: OfflineQueueItem['kind'],
  payload: Record<string, unknown>
): OfflineQueueItem {
  const item: OfflineQueueItem = {
    id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    payload,
    createdAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    const current = getOfflineQueue();
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify([...current, item]));
  }
  return item;
}

export async function flushOfflineQueue(
  handler: (item: OfflineQueueItem) => Promise<void>
): Promise<number> {
  if (typeof window === 'undefined' || !navigator.onLine) return 0;

  const queue = getOfflineQueue();
  if (queue.length === 0) return 0;

  const remaining: OfflineQueueItem[] = [];
  let syncedCount = 0;

  for (const item of queue) {
    try {
      await handler(item);
      syncedCount += 1;
    } catch {
      remaining.push(item);
    }
  }

  window.localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return syncedCount;
}
