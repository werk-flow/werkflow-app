import fc from 'fast-check';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import { DAY_MINUTES, MINUTE_MS, correctionFact, recordedEntry } from './time-correction-arbitraries';

/**
 * Days for property tests of a direct change of recorded time (docs/features/time-tracking.md,
 * "Calendar edits"). A day is drawn as separate pieces of work, so the times each piece counts with
 * are known from the drawing and never read back from a module.
 */

const FIRST_DAY = Date.parse('2026-07-14T22:00:00.000Z');
/** The instant of a minute, counted from the first day's Berlin midnight. */
export const scenarioInstant = (minute: number) => FIRST_DAY + minute * MINUTE_MS;

/** At one minute an end comes before the start that follows it. */
export const TYPE_ORDER: readonly TimeEntryType[] = ['break_end', 'clock_out', 'clock_in', 'break_start'];
/** Clock-ins that open work, breaks inside it, a resuming clock-in after a break, and a day that may end open. */
export const IN_ORDER = /^(?:i(?:sei?)*s?o)*(?:i(?:sei?)*s?)?$/;
/** One letter per entry type, to read a day as a word. */
export const LETTERS = { clock_in: 'i', break_start: 's', break_end: 'e', clock_out: 'o' } as const;

/** The minute the drawn today has reached. */
export const TODAY_NOW = DAY_MINUTES + 23 * 60;
/** Pieces of work start and end on these steps, so that they often meet and overlap. */
const STEP = 90;

/** One time a piece of work counts with, in minutes from the first day's midnight. */
type Mark = { entryType: TimeEntryType; minute: number };
/** A recorded time: where it is stored, and where it counts; null once a correction took it away. */
type Stored = Mark & { id: string; segmentId?: string; countsAt: number | null; isCorrected?: true };
/** What a piece of work counts as. Stamped work has no job here: the new break of a block never takes its job. */
type Allocation = { job: string | null; kind: 'work' | 'travel' };
export const JOBS = ['job-a', 'job-b'];
const WITHOUT_JOB: Allocation = { job: null, kind: 'work' };
const STAMPED = { recordedJob: null, countsAs: WITHOUT_JOB };
/** A piece of work: what the database holds of it, and the times and the job it counts with. */
export type WorkPiece = {
  isStamped: boolean;
  recordedJob: string | null;
  countsAs: Allocation;
  marks: Mark[];
  stored: Stored[];
  entries: TimeEntry[];
  corrections: TimeCorrectionApplicationProjection[];
};

const FORMS = [
  'plain',
  'break',
  'resumed break',
  'clock-out in a break',
  'open',
  'open break',
  'open after a break',
] as const;
type Form = (typeof FORMS)[number];
const CORRECTIONS = [
  'none',
  'start',
  'start twice',
  'end',
  'both',
  'deletion',
  'missed end',
  'whole block',
] as const;
type Correction = (typeof CORRECTIONS)[number];
/** No entry of such a block counts any more; a save against it is werk-flow/werkflow-planning#1182. */
const REPLACES_BLOCK: readonly Correction[] = ['deletion', 'whole block'];
const EDITS = [
  'move',
  'move and new break',
  'move without break',
  'new break',
  'removed break',
  'moved end',
  'job',
] as const;

/** Every shape the draws must have reached by the end. */
export const SHAPES = [
  ...FORMS.flatMap((form) => [`edited: ${form}`, `other: ${form}`]),
  ...CORRECTIONS.flatMap((correction) => [
    ...(REPLACES_BLOCK.includes(correction) ? [] : [`edited: correction ${correction}`]),
    `other: correction ${correction}`,
  ]),
  ...EDITS.map((edit) => `edit: ${edit}`),
  ...['stamped: corrected start', 'stamped: corrected both', 'stamped: deletion', 'added by a correction'],
  ...['today', 'past', 'starts at midnight', 'ends at midnight', 'two entered blocks', 'to another day'],
  ...['refused', 'allowed', 'an overlap from before', "inside another block's corrected break"],
  ...['new break: saved', 'new break: refused', "new break: refused, after another block's recorded start"],
  'recorded where the edited block lies',
];

/** Whether an entry starts work, and so holds its job. */
const isStart = ({ entryType }: Pick<Mark, 'entryType'>) =>
  entryType === 'clock_in' || entryType === 'break_end';
const markOrder = (left: Mark, right: Mark) =>
  left.minute - right.minute || TYPE_ORDER.indexOf(left.entryType) - TYPE_ORDER.indexOf(right.entryType);
/** The day a mark counts on: an end at midnight closes the day before. */
const dayOf = ({ entryType, minute }: Mark) =>
  Math.floor((minute - (entryType === 'clock_out' || entryType === 'break_end' ? 1 : 0)) / DAY_MINUTES);

/** The minutes one piece of work covers by its own times: from a start to the next pause or end of its day. */
export function coveredMinutes(marks: readonly Mark[], openUntil: number): Set<number> {
  const covered = new Set<number>();
  const inOrder = marks.toSorted(markOrder);
  inOrder.forEach((mark, index) => {
    if (mark.entryType !== 'clock_in' && mark.entryType !== 'break_end') return;
    const next = inOrder[index + 1];
    const isLast = !next || dayOf(next) !== dayOf(mark);
    // Without an end the work is still running today, and forgotten on an earlier day.
    const isRunning = isLast && openUntil > 0 && dayOf(mark) === Math.floor(openUntil / DAY_MINUTES);
    const end = isRunning ? openUntil : isLast ? mark.minute : next.minute;
    for (let minute = mark.minute; minute < end; minute += 1) covered.add(minute);
  });
  return covered;
}

const isInOrder = (marks: readonly Mark[]) =>
  [0, 1].every((day) =>
    IN_ORDER.test(
      marks
        .filter((mark) => dayOf(mark) === day)
        .toSorted(markOrder)
        .map(({ entryType }) => LETTERS[entryType])
        .join(''),
    ),
  );

/** The times of a piece of work in the form, from its start to its end. */
function formMarks(form: Form, start: number, end: number): Mark[] {
  const pause: Mark[] = [
    { entryType: 'break_start', minute: start + 30 },
    { entryType: 'break_end', minute: start + 60 },
  ];
  const [first, last]: Mark[] = [
    { entryType: 'clock_in', minute: start },
    { entryType: 'clock_out', minute: end },
  ];
  if (!first || !last) return [];
  switch (form) {
    case 'plain':
      return [first, last];
    case 'break':
      return [first, ...pause, last];
    case 'resumed break':
      return [first, ...pause, { entryType: 'clock_in', minute: start + 60 }, last];
    case 'clock-out in a break':
      return [first, { entryType: 'break_start', minute: end - 30 }, last];
    case 'open':
      return [first];
    case 'open break':
      return [first, { entryType: 'break_start', minute: start + 30 }];
    case 'open after a break':
      return [first, ...pause];
  }
}

/** The activity of a corrected time, with the details that a correction stores. */
function activityOf({ job, kind }: Allocation): TimeActivitySelection {
  if (job === null) return { kind: 'work', allocationKind: 'unallocated', jobId: null };
  return kind === 'work'
    ? { kind, allocationKind: 'job', jobId: job }
    : { kind, allocationKind: 'job', jobId: job, travelRoute: 'company_to_site', travelRole: 'driver' };
}

const applicationOf = (
  applicationId: string,
  sources: TimeCorrectionApplicationProjection['sources'],
  facts: readonly Mark[],
  allocation: Allocation = WITHOUT_JOB,
  activity = activityOf(allocation),
): TimeCorrectionApplicationProjection => ({
  applicationId,
  requestId: applicationId,
  appliedAt: '2026-07-18T10:00:00Z',
  appliedBy: 'reviewer',
  sourceFingerprint: '',
  sources,
  snapshot: {
    schemaVersion: 1,
    facts: facts.map(({ entryType, minute }, index) =>
      correctionFact(
        `${applicationId}-${index}`,
        entryType,
        scenarioInstant(minute),
        entryType === 'break_start' ? {} : { jobId: allocation.job, activityKind: activity.kind, activity },
      ),
    ),
  },
});

/** The piece as the database holds it: its stored entries, and the times it counts with. */
function pieceOf(
  stored: readonly Stored[],
  added: readonly Mark[],
  corrections: TimeCorrectionApplicationProjection[],
  jobs: Pick<WorkPiece, 'recordedJob' | 'countsAs'>,
  isStamped = false,
): WorkPiece {
  return {
    isStamped,
    recordedJob: jobs.recordedJob,
    countsAs: jobs.countsAs,
    stored: [...stored],
    marks: [
      ...stored.flatMap(({ entryType, countsAt }) =>
        countsAt === null ? [] : [{ entryType, minute: countsAt }],
      ),
      ...added,
    ],
    entries: stored.map(({ id, entryType, minute, segmentId }) =>
      recordedEntry(id, entryType, scenarioInstant(minute), {
        jobId: isStart({ entryType }) ? jobs.recordedJob : null,
        ...(segmentId ? { canonicalSegmentId: segmentId, sourceKind: 'canonical_segment' as const } : {}),
      }),
    ),
    corrections,
  };
}

/** The job a piece was recorded on, and what it counts as: a correction of all its starts may change both. */
function drawJobs(
  draw: fc.GeneratorValue,
  marks: readonly Mark[],
  correction: Correction,
): Pick<WorkPiece, 'recordedJob' | 'countsAs'> {
  const drawJob = () => draw(fc.constantFrom<(string | null)[]>, null, ...JOBS);
  const recordedJob = drawJob();
  const correctsEveryStart =
    correction === 'whole block' ||
    (['start', 'start twice', 'both'].includes(correction) && marks.filter(isStart).length === 1);
  const kept: Allocation = { job: recordedJob, kind: 'work' };
  if (!correctsEveryStart || draw(fc.boolean)) return { recordedJob, countsAs: kept };
  const kind = draw(fc.constantFrom<Allocation['kind'][]>, 'work', 'travel');
  return {
    recordedJob,
    countsAs: { job: kind === 'work' ? drawJob() : draw(fc.constantFrom<string[]>, ...JOBS), kind },
  };
}

/** Entered work whose approved correction gives it the drawn times. */
function enteredPiece(
  draw: fc.GeneratorValue,
  name: string,
  marks: readonly Mark[],
  correction: Correction,
  /** Where a corrected whole block was recorded; anywhere when null. */
  recordedFrom: number | null = null,
): WorkPiece {
  const jobs = drawJobs(draw, marks, correction);
  const build = (...of: [readonly Stored[], readonly Mark[], TimeCorrectionApplicationProjection[]]) =>
    pieceOf(...of, jobs);
  const apply = (...of: [string, TimeCorrectionApplicationProjection['sources'], readonly Mark[]]) =>
    applicationOf(...of, jobs.countsAs);
  const stored: Stored[] = marks.map((mark, index) => ({
    ...mark,
    id: `${name}-${index}`,
    countsAt: mark.minute,
  }));
  const [first, last] = [stored[0], stored.at(-1)];
  if (!first || !last) return build(stored, [], []);
  // The recorded time lies anywhere up to the next time of the block, or before it.
  const recordedAt = (mark: Stored, isStart: boolean) => {
    const neighbour = isStart ? (stored[1]?.minute ?? mark.minute + 6 * 60) : (stored.at(-2)?.minute ?? 0);
    const room = Math.max(1, Math.floor(Math.abs(neighbour - mark.minute) / 15) - 1);
    const inward = draw(fc.integer, { min: -4, max: room }) * 15;
    return mark.minute + (isStart ? inward : -inward);
  };
  const correct = (mark: Stored, isStart: boolean) => {
    mark.minute = recordedAt(mark, isStart);
    mark.isCorrected = true;
    return { kind: 'legacy_entry' as const, id: mark.id, version: 'v1' };
  };
  const factOf = ({ entryType, countsAt }: Stored): Mark => ({ entryType, minute: countsAt ?? 0 });
  const id = `correction-${name}`;
  switch (correction) {
    case 'none':
      return build(stored, [], []);
    case 'start':
      return build(stored, [], [apply(id, [correct(first, true)], [factOf(first)])]);
    case 'start twice': {
      const earlier = apply(
        `${id}-1`,
        [correct(first, true)],
        [{ entryType: 'clock_in', minute: first.minute + 5 }],
      );
      const source = { kind: 'correction_application' as const, id: earlier.applicationId, version: 'v1' };
      return build(stored, [], [earlier, apply(`${id}-2`, [source], [factOf(first)])]);
    }
    case 'end':
      return build(stored, [], [apply(id, [correct(last, false)], [factOf(last)])]);
    case 'both': {
      const sources = [correct(first, true), correct(last, false)];
      return build(stored, [], [apply(id, sources, [factOf(first), factOf(last)])]);
    }
    case 'deletion': {
      const sources = stored.map((mark) => ({ kind: 'legacy_entry' as const, id: mark.id, version: 'v1' }));
      return build(
        stored.map((mark) => ({ ...mark, countsAt: null })),
        [],
        [apply(id, sources, [])],
      );
    }
    case 'whole block': {
      const facts = stored.map(factOf);
      const shift =
        recordedFrom === null
          ? draw(fc.constantFrom<number[]>, -4, -3, -2, -1, 1, 2, 3, 4) * STEP
          : recordedFrom - first.minute;
      for (const mark of stored) {
        mark.minute += shift;
        mark.isCorrected = true;
      }
      const sources = stored.map((mark) => ({ kind: 'legacy_entry' as const, id: mark.id, version: 'v1' }));
      return build(stored, [], [apply(id, sources, facts)]);
    }
    case 'missed end':
      return build(stored.slice(0, -1), [factOf(last)], [apply(id, [], [factOf(last)])]);
  }
}

/** Stamped work, as its segments are read: each start and the end before it belong to one segment. */
function stampedPiece(name: string, form: Form, marks: readonly Mark[], correction: Correction): WorkPiece {
  // Stamped work that ends in a break is read with the break's end at the clock-out.
  const read =
    form === 'clock-out in a break'
      ? marks.flatMap((mark): Mark[] =>
          mark.entryType === 'clock_out' ? [{ ...mark, entryType: 'break_end' }, mark] : [mark],
        )
      : marks;
  const hasBreak = read.length > 2;
  const stored: Stored[] = read.map((mark, index) => ({
    ...mark,
    id: `${name}-${index}`,
    segmentId: `${name}-${hasBreak ? index : 0}`,
    countsAt: mark.minute,
  }));
  const source = { kind: 'canonical_segment' as const, id: `${name}-0`, version: 'v1' };
  const [first] = stored;
  const id = `correction-${name}`;
  if (correction === 'deletion' && !hasBreak)
    return pieceOf(
      stored.map((mark) => ({ ...mark, countsAt: null })),
      [],
      [applicationOf(id, [source], [])],
      STAMPED,
      true,
    );
  if (correction === 'start' && first && hasBreak) {
    first.minute -= 15;
    return pieceOf(
      stored,
      [],
      [applicationOf(id, [source], [{ ...first, minute: first.minute + 15 }])],
      STAMPED,
      true,
    );
  }
  if (correction === 'both' && stored.length === 2) {
    const facts = read.map((mark) => ({ ...mark }));
    for (const mark of stored) mark.minute += mark.entryType === 'clock_in' ? 15 : -15;
    return pieceOf(stored, [], [applicationOf(id, [source], facts)], STAMPED, true);
  }
  return pieceOf(stored, [], [], STAMPED, true);
}

/**
 * The edited block after the save: moved, with a new break, without its break, or as it was. A move
 * aims at the times of other work, recorded and corrected ones, so that the two often just meet.
 */
function editPiece(
  draw: fc.GeneratorValue,
  piece: WorkPiece,
  edit: (typeof EDITS)[number],
  others: readonly WorkPiece[],
): WorkPiece {
  const isMove = edit.startsWith('move ') || edit === 'move';
  const base = draw(fc.constantFrom<number[]>, 0, DAY_MINUTES);
  const aims = others
    .flatMap(({ marks, stored }) => [...marks, ...stored].map(({ minute }) => minute))
    .filter((minute) => minute >= base && minute <= base + DAY_MINUTES);
  const newStart = draw(
    fc.constantFrom<number[]>,
    base + draw(fc.integer, { min: 0, max: 14 }) * STEP,
    ...aims,
  );
  const ends = aims.filter((minute) => minute >= newStart + STEP);
  const newEnd = draw(
    fc.constantFrom<number[]>,
    newStart + draw(fc.integer, { min: 1, max: 4 }) * STEP,
    ...ends,
  );
  const pauseAt = piece.stored.find(({ entryType }) => entryType === 'break_start');
  const isInBreakAtEnd =
    pauseAt &&
    piece.stored.at(-1)?.entryType === 'clock_out' &&
    !piece.stored.some(({ entryType }) => entryType === 'break_end');
  const movedTo = (mark: Stored, index: number): number => {
    if (mark.entryType === 'clock_out') return newEnd;
    if (index === 0) return newStart;
    if (isInBreakAtEnd) return newEnd - 30;
    return newStart + (mark.entryType === 'break_start' ? 30 : 60);
  };
  const removes = edit === 'removed break' || edit === 'move without break';
  const isBreak = ({ entryType }: Mark) => entryType === 'break_start' || entryType === 'break_end';
  const stored = piece.stored
    .map((mark, index) => {
      const isMovedEnd = edit === 'moved end' && index === piece.stored.length - 1;
      if (!isMove && !isMovedEnd) return mark;
      const minute = isMovedEnd
        ? mark.minute + draw(fc.integer, { min: -1, max: 6 }) * 15
        : movedTo(mark, index);
      // A corrected time stays where the correction put it.
      return { ...mark, minute, countsAt: mark.isCorrected ? mark.countsAt : minute };
    })
    .filter((mark) => !(removes && isBreak(mark)));
  const added = piece.marks.slice(piece.stored.length);
  if (edit === 'new break' || edit === 'move and new break') {
    const from = (stored[0]?.minute ?? 0) + draw(fc.integer, { min: 1, max: 12 }) * 15;
    stored.push(
      { id: NEW_BREAK_START, entryType: 'break_start', minute: from, countsAt: from },
      { id: 'new-end', entryType: 'break_end', minute: from + 10, countsAt: from + 10 },
    );
  }
  return pieceOf(stored, added, piece.corrections, piece);
}

const NEW_BREAK_START = 'new-start';

/** The ends of the three places of a day. */
const cutsArbitrary = (max: number) =>
  fc.uniqueArray(fc.integer({ min: 0, max }), { minLength: 4, maxLength: 4 });

/** Three places a day that meet at their ends; some stay empty. */
const drawPlaces = (draw: fc.GeneratorValue, isToday: boolean) =>
  [16, isToday ? 15 : 16].flatMap((lastStep, day) => {
    const cuts = draw(cutsArbitrary, lastStep).toSorted((left, right) => left - right);
    return [0, 1, 2].map((index) => ({
      start: day * DAY_MINUTES + (cuts[index] ?? 0) * STEP,
      end: day * DAY_MINUTES + (cuts[index + 1] ?? 0) * STEP,
    }));
  });

/** The place of the edited block, and now and then of one other block that a correction moved. */
function drawRoles(draw: fc.GeneratorValue) {
  const editedPlace = draw(fc.integer, { min: 0, max: 5 });
  const drawOther = () => (editedPlace + draw(fc.integer, { min: 1, max: 5 })) % 6;
  // A correction moved the other block here, and the edited one lies inside its break.
  const hostPlace = draw(fc.nat, 3) === 0 ? drawOther() : null;
  // A correction took the other block away from where the edited one lies now.
  const leftPlace = hostPlace === null && draw(fc.boolean) ? drawOther() : null;
  return { editedPlace, hostPlace, leftPlace };
}

/** Two days as separate pieces of work, one of them the edited block, whose times the drawing knows. */
export function drawDays(draw: fc.GeneratorValue) {
  const shapes = new Set<string>();
  const isToday = draw(fc.boolean);
  shapes.add(isToday ? 'today' : 'past');
  const { editedPlace, hostPlace, leftPlace } = drawRoles(draw);
  if (hostPlace !== null) shapes.add("inside another block's corrected break");
  const places = drawPlaces(draw, isToday);
  const pieces = places.map(({ start, end }, place): WorkPiece | null => {
    const isEdited = place === editedPlace;
    const isHost = place === hostPlace;
    const hasLeft = place === leftPlace;
    if (hasLeft) shapes.add('recorded where the edited block lies');
    const kind =
      isEdited || isHost || hasLeft
        ? 'entered'
        : draw(fc.constantFrom<string[]>, 'none', 'entered', 'stamped', 'added');
    if (kind === 'none') return null;
    if (start % DAY_MINUTES === 0) shapes.add('starts at midnight');
    if (end % DAY_MINUTES === 0) shapes.add('ends at midnight');
    if (kind === 'added') {
      shapes.add('added by a correction');
      const facts = formMarks('plain', start, end);
      const countsAs: Allocation = { job: draw(fc.constantFrom<string[]>, ...JOBS), kind: 'work' };
      const added = applicationOf(`added-${place}`, [], facts, countsAs);
      return pieceOf([], facts, [added], { recordedJob: null, countsAs }, true);
    }
    const isInside = isEdited && hostPlace !== null;
    const form = isInside || hasLeft ? 'plain' : isHost ? 'break' : draw(fc.constantFrom<Form[]>, ...FORMS);
    const correction = isInside
      ? 'none'
      : isHost || hasLeft
        ? 'whole block'
        : draw(fc.constantFrom<Correction[]>, ...CORRECTIONS);
    const hostStart = places[hostPlace ?? place]?.start ?? start;
    const marks = isInside ? formMarks('plain', hostStart + 40, hostStart + 50) : formMarks(form, start, end);
    if (kind === 'stamped') {
      const piece = stampedPiece(`piece-${place}`, form, marks, correction);
      if (piece.corrections.length > 0)
        shapes.add(correction === 'deletion' ? 'stamped: deletion' : `stamped: corrected ${correction}`);
      return piece;
    }
    const isOpen = form.startsWith('open');
    fc.pre(!isOpen || !['end', 'both', 'missed end', 'whole block'].includes(correction));
    fc.pre(!isEdited || !REPLACES_BLOCK.includes(correction));
    const side = isEdited ? 'edited' : 'other';
    shapes.add(`${side}: ${form}`).add(`${side}: correction ${correction}`);
    const recordedFrom = hasLeft
      ? (places[editedPlace]?.start ?? 0) + draw(fc.constantFrom<number[]>, 0, 5)
      : null;
    return enteredPiece(draw, `piece-${place}`, marks, correction, recordedFrom);
  });
  const edited = pieces[editedPlace];
  const others = pieces.filter((piece): piece is WorkPiece => piece !== null && piece !== edited);
  if (!edited) throw new Error('the edited block is always drawn');

  // Stamped work may lie on the edited block from before.
  if (
    draw(fc.boolean) &&
    !shapes.has('edited: correction missed end') &&
    !shapes.has('other: correction missed end')
  ) {
    const { start, end } = places[editedPlace] ?? { start: 0, end: 0 };
    others.push(stampedPiece('beneath', 'plain', formMarks('plain', start + 15, end), 'none'));
  }
  // Stamped work that is still open is the person's last.
  const stampedMarks = others.filter((piece) => piece.isStamped).map((piece) => piece.marks);
  const isOpenMark = (mark: Mark | undefined) => mark !== undefined && mark.entryType !== 'clock_out';
  for (const marks of stampedMarks.filter((ofPiece) => isOpenMark(ofPiece.at(-1))))
    fc.pre(
      stampedMarks.every(
        (other) => other === marks || other.every((mark) => mark.minute <= (marks[0]?.minute ?? 0)),
      ),
    );

  const entered = others.filter((piece) => !piece.isStamped);
  if (entered.length > 0) shapes.add('two entered blocks');
  fc.pre(followsDayRules(edited, entered, isToday));
  // A clock-in stored at the minute another block's break ends is that block's resumed work.
  const recorded = [edited, ...entered].map((piece) => piece.stored);
  const breakEnds = recorded.flat().filter(({ entryType }) => entryType === 'break_end');
  fc.pre(!recorded.some(([start]) => breakEnds.some(({ minute }) => minute === start?.minute)));
  return { edited, others, entered, isToday, shapes };
}

/**
 * Whether the edited block can stand so: none of its times lies ahead, its own times are in order, and
 * so are those of the day, as recorded or as they count. A new break belongs to the work it lies in by
 * the times that count, so with one they decide alone. A save against a corrected time of the same block
 * is werk-flow/werkflow-planning#1182.
 */
function followsDayRules(piece: WorkPiece, entered: readonly WorkPiece[], isToday: boolean): boolean {
  const pieces = [piece, ...entered];
  const standsApart = (timesOf: (of: WorkPiece) => readonly Mark[]) => {
    const rangeOf = (of: WorkPiece) => {
      const minutes = timesOf(of).map(({ minute }) => minute);
      return [Math.min(...minutes), Math.max(...minutes)] as const;
    };
    const [start, end] = rangeOf(piece);
    // A block ends before the next one starts: a break after that start would belong to the next one.
    return (
      isInOrder(pieces.flatMap(timesOf)) &&
      entered.map(rangeOf).every(([from, to]) => to <= start || from >= end)
    );
  };
  return (
    pieces.every(({ stored }) =>
      stored.every(({ minute }) => minute >= 0 && (!isToday || minute <= TODAY_NOW)),
    ) &&
    isInOrder(piece.marks) &&
    (standsApart(({ marks }) => marks) ||
      (!piece.stored.some(({ id }) => id === NEW_BREAK_START) && standsApart(({ stored }) => stored)))
  );
}

/** The possible ones of some drawn saves of the edited block, each with its shapes. */
export function drawSaves(
  draw: fc.GeneratorValue,
  { edited, others, entered, isToday }: ReturnType<typeof drawDays>,
) {
  const firstDay = ({ stored }: WorkPiece) => Math.floor((stored[0]?.minute ?? 0) / DAY_MINUTES);
  return Array.from({ length: 6 }, (_, index) => {
    const edit = index === 0 ? 'new break' : draw(fc.constantFrom<(typeof EDITS)[number][]>, ...EDITS);
    const after = editPiece(draw, edited, edit, others);
    const shapes = [`edit: ${edit}`, ...(firstDay(after) === firstDay(edited) ? [] : ['to another day'])];
    return { edit, after, shapes };
  }).filter(({ edit, after }) => {
    const hasNothingToRemove = /removed|without/.test(edit) && after.stored.length === edited.stored.length;
    // A clock-in that resumes work at the end of a break stays there.
    const [resumed, last] = edited.stored.slice(-2);
    const movesResumedWork =
      edit === 'moved end' && resumed?.entryType === 'break_end' && last?.entryType === 'clock_in';
    return !hasNothingToRemove && !movesResumedWork && followsDayRules(after, entered, isToday);
  });
}
