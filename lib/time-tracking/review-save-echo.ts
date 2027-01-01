import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import type { SaveEcho } from '@/lib/realtime/save-echoes';
import type { ReviewStamp } from './types';

/** Whole microseconds of an ISO timestamp, whatever its offset or trailing zeros. */
function microseconds(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const milliseconds = Date.parse(value);
  if (Number.isNaN(milliseconds)) return null;
  const fraction = /\.(\d+)/.exec(value)?.[1] ?? '';
  return milliseconds * 1000 + (Number(fraction.padEnd(6, '0').slice(3, 6)) || 0);
}

/**
 * The echo of one review (`review_seen_time_entries`): it wrote only the reviewed
 * entries, all in one transaction, so each carries that transaction's
 * `updated_at`, the stamp. Any reviewed entry at the stamp names the echo, as
 * one UPDATE writes its rows in no promised order; any other entry reads,
 * even in the same millisecond.
 */
export function reviewSaveEcho(entryIds: readonly string[], stamp: ReviewStamp): SaveEcho {
  const reviewed = new Set(entryIds);
  const stampedAt = microseconds(stamp.updatedAt);
  return {
    names: (event: RealtimeChangeEvent) =>
      event.table === 'time_entries' &&
      typeof event.new?.id === 'string' &&
      reviewed.has(event.new.id) &&
      stampedAt !== null &&
      microseconds(event.new.updated_at) === stampedAt,
    wrote: (event: RealtimeChangeEvent) =>
      event.table === 'time_entries' && typeof event.new?.id === 'string' && reviewed.has(event.new.id),
  };
}
