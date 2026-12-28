import { formatBerlinLocalDateTime, getLocalDayEnd } from '@werkflow/domain/berlin';
import type { CalendarJob } from '@/lib/jobs/types';
import type { BoardColumn } from './board-layout';

type TimedVisit = Pick<CalendarJob, 'id' | 'startAt' | 'endAt' | 'occurrenceStatus' | 'timeKind'>;
export type RowOverlaps = {
  visits: Map<string, Set<string>>;
  ranges: Map<string, string[]>;
};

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
    const row: RowOverlaps = { visits: new Map(), ranges: new Map() };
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
            const until = end >= midnight ? '24:00' : formatBerlinLocalDateTime(new Date(end)).slice(11, 16);
            const ranges = row.ranges.get(date) ?? [];
            ranges.push(`${wall.slice(11, 16)}–${until}`);
            row.ranges.set(date, ranges);
            for (const id of [first.id, second.id]) {
              const days = row.visits.get(id) ?? new Set<string>();
              days.add(date);
              row.visits.set(id, days);
            }
            count++;
          }
          start = midnight;
        }
      }
    }
    if (row.ranges.size) rows.set(key, row);
  }
  return { rows, count };
}
