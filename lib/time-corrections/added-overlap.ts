import type { TimeEntry } from '@/lib/time-tracking/types';
import { calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { correctedEntriesInWindow } from './projection';
import type { TimeCorrectionApplicationProjection } from './types';

type WorkSpan = { start: number; end: number };

/** The entries' work as spans; open work runs until `now`, and a time without its counterpart is no work. */
function workSpans(entries: TimeEntry[], now: number): WorkSpan[] {
  return calculateWorkSessions(entries).flatMap(({ clockIn, clockOut, isOrphan }) =>
    clockIn && !isOrphan
      ? [
          {
            start: Date.parse(clockIn.timestamp),
            end: clockOut ? Date.parse(clockOut.timestamp) : now,
          },
        ]
      : [],
  );
}

/** What is left of the spans outside every span of `taken`. */
function spansOutside(spans: WorkSpan[], taken: readonly WorkSpan[]): WorkSpan[] {
  return taken.reduce(
    (left, { start, end }) =>
      left
        .flatMap((span) => [
          { start: span.start, end: Math.min(span.end, start) },
          { start: Math.max(span.start, end), end: span.end },
        ])
        .filter((span) => span.start < span.end),
    spans,
  );
}

/**
 * Whether a direct change of a person's time entries on one day counts time
 * twice that it did not count twice before: work it adds lies on stamped work
 * or on an approved correction. An overlap that was there before may stay,
 * shrink or go, and spans that only touch do not overlap.
 *
 * Stamped time is read as the week reads it, with the approved corrections
 * applied, so a corrected segment counts once and takes a missing boundary
 * from its neighbour.
 */
export function addsWorkOnStampedTime(day: {
  userId: string;
  organizationId: string;
  window: { fromMs: number; toMs: number };
  before: readonly TimeEntry[];
  after: readonly TimeEntry[];
  stamped: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  now: number;
}): boolean {
  const read = (entries: readonly TimeEntry[]) =>
    correctedEntriesInWindow(entries, day.applications, day.organizationId, day.window).filter(
      (entry) => entry.userId === day.userId,
    );
  // Every reading holds the corrected facts, which count with the stamped time.
  const entered = (entries: readonly TimeEntry[]) =>
    workSpans(
      read(entries).filter((entry) => !entry.correctionApplicationId),
      day.now,
    );
  const stamped = workSpans(read(day.stamped), day.now);
  return spansOutside(entered(day.after), entered(day.before)).some((added) =>
    stamped.some((span) => added.start < span.end && span.start < added.end),
  );
}
