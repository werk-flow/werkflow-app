import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { countsAsTime, sortTimeEntries } from '@/lib/time-tracking/effective-entries';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { calculateWorkSessions, isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import { applyApprovedTimeCorrections } from './projection';
import type { TimeCorrectionApplicationProjection, TimeCorrectionSource } from './types';

type WorkSpan = { start: number; end: number };

/** The entries' work as spans; open work runs until `now`, and a time without its counterpart is no work. */
function workSpans(entries: TimeEntry[], now: number): WorkSpan[] {
  return calculateWorkSessions(entries)
    .flatMap(({ clockIn, clockOut, isOrphan }) =>
      clockIn && !isOrphan
        ? [
            {
              start: Date.parse(clockIn.timestamp),
              end: clockOut ? Date.parse(clockOut.timestamp) : now,
            },
          ]
        : [],
    )
    .filter((span) => span.start < span.end);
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
 * work at the minute a break ends.
 */
function blocksOf(entries: readonly TimeEntry[]): TimeEntry[][] {
  const blocks: TimeEntry[][] = [];
  for (const entry of sortTimeEntries(entries.filter(countsAsTime))) {
    const block = blocks.at(-1);
    const last = block?.at(-1);
    const resumes =
      last?.entryType === 'break_end' && Date.parse(last.timestamp) === Date.parse(entry.timestamp);
    const isOpen =
      last &&
      last.entryType !== 'clock_out' &&
      (entry.entryType !== 'clock_in' || resumes) &&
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
 * The ids of the edited block: every block that holds a new, removed, re-timed
 * or re-typed entry, before or after the change. Time without a clock-in of its
 * own, such as a new break, belongs to the block it lies in.
 */
function editedBlockIds(before: readonly TimeEntry[], after: readonly TimeEntry[]): Set<string> {
  const placeOf = (entry: TimeEntry) => `${entry.entryType} ${Date.parse(entry.timestamp)}`;
  const placesAfter = new Map(after.map((entry) => [entry.id, placeOf(entry)]));
  const others = blocksOf(before).filter(
    ([start, ...rest]) =>
      start?.entryType === 'clock_in' &&
      [start, ...rest].every((entry) => placesAfter.get(entry.id) === placeOf(entry)),
  );
  for (;;) {
    const otherIds = new Set(others.flat().map((entry) => entry.id));
    const isEdited = (entry: TimeEntry) => !otherIds.has(entry.id);
    const edited = blocksOf(after.filter(isEdited));
    const joined = others.findLastIndex((other) => edited.some(([first]) => holds(other, first)));
    if (joined < 0) return new Set([...before, ...after].filter(isEdited).map((entry) => entry.id));
    others.splice(joined, 1);
  }
}

/** Whether time without a clock-in of its own, such as a new break, lies in the block, on its day. */
function holds(block: readonly TimeEntry[], entry: TimeEntry | undefined): boolean {
  const [first, last] = [block[0], block.at(-1)];
  if (!first || !last || !entry || entry.entryType === 'clock_in') return false;
  const isAfterStart = sortTimeEntries([first, entry])[0] === first;
  const isBeforeEnd =
    last.entryType !== 'clock_out' || Date.parse(entry.timestamp) < Date.parse(last.timestamp);
  return isAfterStart && isBeforeEnd && entryBusinessDate(first) === entryBusinessDate(entry);
}

/**
 * Whether a direct change of a person's time entries on one day counts time
 * twice that it did not count twice before: the edited block then covers time
 * that other work covers, and that it did not cover before. Other work is every
 * other entered block, the stamped time and the approved corrections. An
 * overlap that was there before may stay, shrink or go, and spans that only
 * touch do not overlap.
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
  const [before, after] = [entered(day.before), entered(day.after)];
  const stamped = corrected(day.stamped).filter((entry) => !enteredFacts.has(entry.id));

  const editedIds = editedBlockIds(before, after);
  const work = (entries: readonly TimeEntry[]) =>
    workSpans(
      entries.filter((entry) => isInEntryWindow(entry, day.window)),
      day.now,
    );
  const edited = (entries: readonly TimeEntry[]) => work(entries.filter((entry) => editedIds.has(entry.id)));
  const taken = [...work(after.filter((entry) => !editedIds.has(entry.id))), ...work(stamped)];
  return spansOutside(edited(after), edited(before)).some((added) =>
    taken.some((span) => added.start < span.end && span.start < added.end),
  );
}
