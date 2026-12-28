import { formatBerlinLocalDateTime, getLocalDayEnd } from '@werkflow/domain/berlin';
import type { CalendarJob } from '@/lib/jobs/types';
import type { BoardColumn } from './board-layout';

type TimedVisit = Pick<CalendarJob, 'id' | 'startAt' | 'endAt' | 'occurrenceStatus' | 'timeKind'>;
export type RowOverlaps = {
  visits: Map<string, Set<string>>;
  ranges: Map<string, string[]>;
};

type Interval = { start: number; end: number };

/** The repeated autumn hour can put a later instant at or before the start on the Berlin clock. */
export function visitInterval(start: Date, end: Date, dayEnd = false): string {
  const from = formatBerlinLocalDateTime(start);
  const to = formatBerlinLocalDateTime(end);
  const clock = from.slice(11);
  if (to <= from && end > start)
    return `${clock} · ${Math.round((end.getTime() - start.getTime()) / 60_000)} min`;
  return `${clock}–${dayEnd ? '24:00' : to.slice(11)}`;
}

/** Join intervals on the timeline before formatting the Berlin clock, including on a clock change. */
function overlapLabels(intervals: Interval[]): string[] {
  const merged: Interval[] = [];
  for (const interval of intervals.sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous && interval.start <= previous.end) previous.end = Math.max(previous.end, interval.end);
    else merged.push(interval);
  }
  return merged.map(({ start, end }) =>
    visitInterval(new Date(start), new Date(end), end > getLocalDayEnd(new Date(start)).getTime()),
  );
}

/** Display only. The inputs have already passed the board's person and visit filters. */
export function visitOverlaps(
  jobsByRow: ReadonlyMap<string, readonly TimedVisit[]>,
  columns: readonly Pick<BoardColumn, 'date'>[],
): { rows: Map<string, RowOverlaps>; count: number } {
  const dates = new Set(columns.map(({ date }) => date));
  const rows = new Map<string, RowOverlaps>();
  let count = 0;
  for (const [key, jobs] of jobsByRow) {
    if (key === 'unassigned' || jobs.length < 2) continue;
    const intervals = jobs
      .flatMap((job) => {
        if (
          !job.startAt ||
          !job.endAt ||
          job.timeKind === 'all_day' ||
          job.occurrenceStatus === 'skipped' ||
          job.occurrenceStatus === 'cancelled'
        )
          return [];
        const start = Date.parse(job.startAt);
        const end = Date.parse(job.endAt);
        return start < end ? [{ id: job.id, start, end }] : [];
      })
      .sort((a, b) => a.start - b.start);
    const visits: RowOverlaps['visits'] = new Map();
    const byDate = new Map<string, Interval[]>();
    for (const [index, first] of intervals.entries()) {
      for (let i = index + 1; i < intervals.length; i++) {
        const second = intervals[i];
        if (!second || second.start >= first.end) break;
        // Intersect instants first. A repeated hour on the autumn clock change is not a double booking.
        const end = Math.min(first.end, second.end);
        for (let start = second.start; start < end; ) {
          const wall = formatBerlinLocalDateTime(new Date(start));
          const date = wall.slice(0, 10);
          const midnight = getLocalDayEnd(new Date(start)).getTime() + 1;
          if (dates.has(date)) {
            const intervalsForDay = byDate.get(date) ?? [];
            intervalsForDay.push({ start, end: Math.min(end, midnight) });
            byDate.set(date, intervalsForDay);
            for (const id of [first.id, second.id]) {
              const days = visits.get(id) ?? new Set<string>();
              days.add(date);
              visits.set(id, days);
            }
            count++;
          }
          start = midnight;
        }
      }
    }
    if (byDate.size) {
      const ranges = new Map([...byDate].map(([date, parts]) => [date, overlapLabels(parts)] as const));
      rows.set(key, { visits, ranges });
    }
  }
  return { rows, count };
}
