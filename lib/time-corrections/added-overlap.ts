import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import {
  countsAsTime,
  getEffectiveTimeEntries,
  sortTimeEntries,
} from '@/lib/time-tracking/effective-entries';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { calculateWorkSessions, isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import { applyApprovedTimeCorrections } from './projection';
import type { TimeCorrectionApplicationProjection, TimeCorrectionSource } from './types';

type WorkSpan = { start: number; end: number };

/**
 * The entries' work as spans; a time without its counterpart is no work. Only
 * the last entry of `timeline`, the person's whole time, can be open work,
 * which runs until `now`.
 */
function workSpans(entries: TimeEntry[], timeline: TimeEntry[], now: number): WorkSpan[] {
  const lastId = getEffectiveTimeEntries(timeline).at(-1)?.id;
  return calculateWorkSessions(entries).flatMap(({ clockIn, clockOut, isOrphan }) =>
    clockIn && !isOrphan && (clockOut || clockIn.id === lastId)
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
 * The entries that count, in time order, split into blocks. A clock-out or the
 * end of the Berlin day closes one, and a clock-in opens one unless it resumes
 * work at the end of a break.
 */
function blocksOf(entries: readonly TimeEntry[]): TimeEntry[][] {
  const blocks: TimeEntry[][] = [];
  for (const entry of sortTimeEntries(entries.filter(countsAsTime))) {
    const block = blocks.at(-1);
    const last = block?.at(-1);
    const isOpen =
      last &&
      last.entryType !== 'clock_out' &&
      (entry.entryType !== 'clock_in' || last.entryType === 'break_end') &&
      entryBusinessDate(last) === entryBusinessDate(entry);
    if (block && isOpen) block.push(entry);
    else blocks.push([entry]);
  }
  return blocks;
}

const isWholeBlock = (block: readonly TimeEntry[]) =>
  block[0]?.entryType === 'clock_in' && block.at(-1)?.entryType === 'clock_out';

/** Which time an entry belongs to: the entered one a direct change may write, or the stamped one. */
type TimeSide = 'entered' | 'stamped';

/** The side of the recorded time a correction goes back to, through the corrections before it. */
function sourceSide(
  applicationId: string,
  applications: ReadonlyMap<string, TimeCorrectionApplicationProjection>,
): TimeSide | null {
  const kinds = new Set<TimeCorrectionSource['kind']>();
  const seen = new Set<string>();
  const follow = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const source of applications.get(id)?.sources ?? []) {
      if (source.kind === 'correction_application') follow(source.id);
      else kinds.add(source.kind);
    }
  };
  follow(applicationId);
  if (kinds.has('legacy_entry')) return 'entered';
  return kinds.size > 0 ? 'stamped' : null;
}

/**
 * The ids of the corrected facts that belong to entered time. A correction
 * without a source adds time: whole blocks stand on their own and count with
 * the stamped time, while a single missed time belongs to the block it completes.
 */
function enteredFactIds(
  timeline: readonly TimeEntry[],
  applications: readonly TimeCorrectionApplicationProjection[],
): Set<string> {
  const byId = new Map(applications.map((application) => [application.applicationId, application]));
  const addsWholeBlocks = (applicationId: string) =>
    blocksOf(timeline.filter((entry) => entry.correctionApplicationId === applicationId)).every(isWholeBlock);
  const knownSide = ({ canonicalSegmentId, correctionApplicationId }: TimeEntry): TimeSide | null => {
    if (!correctionApplicationId) return canonicalSegmentId ? 'stamped' : 'entered';
    const side = sourceSide(correctionApplicationId, byId);
    return side ?? (addsWholeBlocks(correctionApplicationId) ? 'stamped' : null);
  };
  return new Set(
    blocksOf(timeline).flatMap((block) => {
      const sides = block.map(knownSide);
      return block.flatMap((entry, index) => {
        const side =
          sides.slice(0, index + 1).findLast((known) => known !== null) ??
          sides.slice(index).find((known) => known !== null);
        return entry.correctionApplicationId && side === 'entered' ? [entry.id] : [];
      });
    }),
  );
}

/**
 * Whether a direct change of a person's time entries on one day counts time
 * twice that it did not count twice before: work it adds lies on stamped work,
 * on another entered block or on an approved correction. An overlap that was
 * there before may stay, shrink or go, and spans that only touch do not overlap.
 *
 * All time is read as the week reads it, with the approved corrections
 * applied. A corrected fact counts with the time it corrects, so a correction
 * that stores one boundary still pairs with the other one.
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
  const corrected = (entries: readonly TimeEntry[]) =>
    applyApprovedTimeCorrections(entries, day.applications, day.organizationId).filter(
      (entry) => entry.userId === day.userId,
    );
  const enteredFacts = enteredFactIds(corrected([...day.before, ...day.stamped]), day.applications);
  const entered = (entries: readonly TimeEntry[]) =>
    corrected(entries).filter((entry) => !entry.correctionApplicationId || enteredFacts.has(entry.id));
  const work = (entries: readonly TimeEntry[], timeline: TimeEntry[]) =>
    workSpans(
      entries.filter((entry) => isInEntryWindow(entry, day.window)),
      timeline,
      day.now,
    );

  // A whole block that the change leaves alone is taken time. Everything else
  // may pair with a changed entry and is read before and after.
  const placeOf = (entry: TimeEntry) => `${entry.entryType} ${Date.parse(entry.timestamp)}`;
  const placesAfter = new Map(entered(day.after).map((entry) => [entry.id, placeOf(entry)]));
  const untouched = blocksOf(entered(day.before))
    .filter(
      (block) => isWholeBlock(block) && block.every((entry) => placesAfter.get(entry.id) === placeOf(entry)),
    )
    .flat();
  const untouchedIds = new Set(untouched.map((entry) => entry.id));
  const changed = (entries: readonly TimeEntry[]) => {
    const timeline = entered(entries);
    return work(
      timeline.filter((entry) => !untouchedIds.has(entry.id)),
      timeline,
    );
  };
  const stamped = corrected(day.stamped).filter((entry) => !enteredFacts.has(entry.id));
  const taken = [...work(untouched, untouched), ...work(stamped, stamped)];
  return spansOutside(changed(day.after), changed(day.before)).some((added) =>
    taken.some((span) => added.start < span.end && span.start < added.end),
  );
}
