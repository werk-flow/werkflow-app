import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { countsAsTime, sortTimeEntries } from '@werkflow/domain/time-entries';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { calculateWorkSessions, isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import { applyApprovedTimeCorrections } from './projection';
import type { TimeCorrectionApplicationProjection } from './types';

type Correction = TimeCorrectionApplicationProjection;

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

/** How many blocks hold time whose clock-in is not among them. */
const withoutStart = (blocks: readonly (readonly TimeEntry[])[]) =>
  blocks.filter(([first]) => first?.entryType !== 'clock_in').length;

/**
 * The recorded entries split into blocks by the times they count with, so that an entry a correction
 * moved away never parts the block that now lies in its old place. A replaced entry goes with the
 * time that counts for it, or alone when none does. An end that an older correction put into the next
 * block would part both blocks, so such a day is split as recorded.
 */
function enteredBlocks(
  recorded: readonly TimeEntry[],
  applications: readonly Correction[],
  read: (corrections: readonly string[]) => TimeEntry[],
): TimeEntry[][] {
  const asRecorded = blocksOf(recorded);
  const byId = new Map(applications.map((application) => [application.applicationId, application]));
  const recordedIds = new Set(recorded.map(({ id }) => id));
  const rootsOf = new Map(
    applications.map((application) => [application.applicationId, new Set(rootIds(application, byId))]),
  );
  const ofRecorded = [...rootsOf].flatMap(([id, roots]) => (roots.isDisjointFrom(recordedIds) ? [] : [id]));
  const counted = read(ofRecorded);
  const countedIds = new Set(counted.map(({ id }) => id));
  const asCounted = blocksOf(counted);
  if (withoutStart(asCounted) > withoutStart(asRecorded)) return asRecorded;
  const replaced = recorded.filter(({ id }) => !countedIds.has(id));
  const standsFor = (fact: TimeEntry, { id, entryType }: TimeEntry) =>
    fact.entryType === entryType && rootsOf.get(fact.correctionApplicationId ?? '')?.has(id);
  const blocks = asCounted.map((block) => [
    ...block.filter(({ id }) => recordedIds.has(id)),
    ...replaced.filter((entry) => block.some((fact) => standsFor(fact, entry))),
  ]);
  const placed = new Set(blocks.flat());
  return [
    ...blocks.filter((block) => block.length > 0),
    ...blocksOf(replaced.filter((entry) => !placed.has(entry))),
  ];
}

/** One piece of work: a recorded block or the stamped time, with the ids of the corrections that count in it. */
type Piece = { recorded: readonly TimeEntry[]; corrections: readonly string[] };
/** The times a piece counts with. */
type ReadPiece = (piece: Piece) => TimeEntry[];

/** The recorded entries and segments a correction goes back to, through the corrections before it. */
function rootIds(
  correction: Correction,
  byId: ReadonlyMap<string, Correction>,
  seen = new Set<string>(),
): string[] {
  if (seen.has(correction.applicationId)) return [];
  seen.add(correction.applicationId);
  return correction.sources.flatMap((source) => {
    const earlier = source.kind === 'correction_application' ? byId.get(source.id) : undefined;
    return earlier ? rootIds(earlier, byId, seen) : [source.id];
  });
}

const isWholeBlock = (block: readonly TimeEntry[]) =>
  block[0]?.entryType === 'clock_in' && block.at(-1)?.entryType === 'clock_out';

/**
 * The piece an added time completes, if any: a missed start the one that follows it on its day, any
 * other missed time the one before it. Added whole blocks complete none.
 */
function completedPiece(facts: TimeEntry[], pieces: readonly Piece[], read: ReadPiece): Piece | undefined {
  const [first, last] = [facts[0], facts.at(-1)];
  if (!first || !last || blocksOf(facts).every(isWholeBlock)) return undefined;
  const timeline = sortTimeEntries(pieces.flatMap(read));
  const neighbour =
    first.entryType === 'clock_in'
      ? timeline.find((entry) => sortTimeEntries([entry, last])[0] === last)
      : timeline.findLast((entry) => sortTimeEntries([first, entry])[0] === entry);
  if (!neighbour || entryBusinessDate(neighbour) !== entryBusinessDate(first)) return undefined;
  return pieces.find((piece) => read(piece).some(({ id }) => id === neighbour.id));
}

/**
 * Each group of recorded entries with the corrections that count in it, then every correction that
 * belongs to none: added time, or time moved here from another day. A correction counts in one piece.
 */
function piecesOf(
  groups: readonly (readonly TimeEntry[])[],
  applications: readonly Correction[],
  read: ReadPiece,
): Piece[] {
  const byId = new Map(applications.map((application) => [application.applicationId, application]));
  const pieces: Piece[] = groups.map((recorded) => ({ recorded, corrections: [] }));
  const add = (piece: Piece | undefined, id: string) => {
    const corrected = { recorded: piece?.recorded ?? [], corrections: [...(piece?.corrections ?? []), id] };
    if (piece) pieces[pieces.indexOf(piece)] = corrected;
    else pieces.push(corrected);
  };
  const superseded = new Set(applications.flatMap(({ sources }) => sources.map(({ id }) => id)));
  const added: Correction[] = [];
  for (const application of applications) {
    if (superseded.has(application.applicationId)) continue;
    const roots = new Set(rootIds(application, byId));
    const own = pieces.find(({ recorded }) =>
      recorded.some(({ id, canonicalSegmentId }) => roots.has(id) || roots.has(canonicalSegmentId ?? '')),
    );
    if (own) add(own, application.applicationId);
    else added.push(application);
  }
  for (const { applicationId } of added)
    add(completedPiece(read({ recorded: [], corrections: [applicationId] }), pieces, read), applicationId);
  return pieces;
}

/**
 * Which of the pieces are the edited block: every one that holds a removed, re-timed or re-typed
 * entry, and the one a new entry lies in. Time without a clock-in belongs to the block it lies in.
 */
function editedPieces(pieces: readonly Piece[], after: readonly TimeEntry[], read: ReadPiece): Piece[] {
  const startOf = (piece: Piece) => Date.parse(read(piece)[0]?.timestamp ?? '');
  const placeOf = (entry: TimeEntry) => `${entry.entryType} ${Date.parse(entry.timestamp)}`;
  const placesAfter = new Map(after.map((entry) => [entry.id, placeOf(entry)]));
  const others = pieces.filter(
    (piece) =>
      (read(piece)[0]?.entryType ?? 'clock_in') === 'clock_in' &&
      piece.recorded.every((entry) => placesAfter.get(entry.id) === placeOf(entry)),
  );
  for (;;) {
    const otherIds = new Set(others.flatMap(({ recorded }) => recorded.map((entry) => entry.id)));
    const edited = blocksOf(after.filter((entry) => !otherIds.has(entry.id)));
    // The block that starts last, since one block may lie inside another's break.
    const [joined] = others
      .filter((piece) => edited.some(([first]) => holds(read(piece), first)))
      .toSorted((left, right) => startOf(right) - startOf(left));
    if (!joined) return pieces.filter((piece) => !others.includes(piece));
    others.splice(others.indexOf(joined), 1);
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
  const read: ReadPiece = ({ recorded, corrections }) =>
    sortTimeEntries(
      applyApprovedTimeCorrections(recorded, day.applications, day.organizationId).filter(
        ({ userId, correctionApplicationId: id }) =>
          userId === day.userId && (!id || corrections.includes(id)),
      ),
    );
  const work = (piece: Piece) =>
    workSpans(
      read(piece).filter((entry) => isInEntryWindow(entry, day.window)),
      day.now,
    );
  const entered = enteredBlocks(day.before, day.applications, (corrections) =>
    read({ recorded: day.before, corrections }),
  );
  const pieces = piecesOf([...entered, day.stamped], day.applications, read);
  const isEntered = ({ recorded }: Piece) => recorded.length > 0 && recorded !== day.stamped;
  const edited = editedPieces(pieces.filter(isEntered), day.after, read);
  const others = pieces.filter((piece) => !edited.includes(piece));

  const otherIds = new Set(others.flatMap(({ recorded }) => recorded.map((entry) => entry.id)));
  const corrections = edited.flatMap((piece) => piece.corrections);
  const editedWork = (entries: readonly TimeEntry[]) =>
    work({
      recorded: entries.filter((entry) => !otherIds.has(entry.id)),
      corrections,
    });
  const taken = others.flatMap(work);
  return spansOutside(editedWork(day.after), editedWork(day.before)).some((added) =>
    taken.some((span) => added.start < span.end && span.start < added.end),
  );
}
