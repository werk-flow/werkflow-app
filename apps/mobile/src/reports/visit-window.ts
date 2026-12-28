import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { pairActivityIntervals } from '@werkflow/domain/activity-intervals';
import { isSameLocalDay } from '@werkflow/domain/berlin';
import { TIME_ENTRY_TYPES, type RecordedTimeEntry } from '@werkflow/domain/time-entries';

/** The pack has only the worker's own job entries. Like the web, leave an open break and a same-minute end blank. */
export function visitWindow(
  jobId: string,
  userId: string,
  ownTime: FieldWorkPack['ownTime'] | undefined,
  running: string | null,
  now: Date,
) {
  const fallback = { startedAt: running, endedAt: null };
  if (!ownTime || ownTime.overflow) return fallback;
  const entries: RecordedTimeEntry[] = [];
  for (const item of ownTime.items) {
    const entryType = TIME_ENTRY_TYPES.find((type) => type === item.entryType);
    if (!entryType || !Number.isFinite(Date.parse(item.timestamp))) return fallback;
    entries.push({ ...item, entryType, userId, status: 'approved' });
  }
  const intervals = pairActivityIntervals(entries, now);
  const work = intervals.filter(
    ({ start, jobId: id }) => id === jobId && start && isSameLocalDay(new Date(start.timestamp), now),
  );
  const startedAt = work[0]?.start?.timestamp;
  if (!startedAt) return fallback;
  const last = work.at(-1)?.end;
  if (running || !last || work.some(({ end }) => !end)) return { startedAt, endedAt: null };
  const end =
    last.entryType === 'break_start' ? intervals.find(({ start }) => start?.id === last.id)?.end : last;
  const minute = (stamp: string) => Math.floor(Date.parse(stamp) / 60_000);
  return {
    startedAt,
    endedAt:
      end?.entryType === 'clock_out' && minute(end.timestamp) > minute(startedAt) ? end.timestamp : null,
  };
}
