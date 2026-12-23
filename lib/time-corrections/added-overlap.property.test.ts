import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import { MINUTE_MS, correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import { isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import { addsWorkOnStampedTime } from './added-overlap';
import type { TimeCorrectionApplicationProjection } from './types';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Calendar edits": a direct change never makes time count twice that did not count twice before,
// and it never traps a block that already lies on stamped time. The oracle counts minutes of the
// day one by one.

const DAY = Date.parse('2026-07-14T22:00:00.000Z');
const DAY_MINUTES = 24 * 60;
const WINDOW = { fromMs: DAY, toMs: DAY + DAY_MINUTES * MINUTE_MS - 1 };

type Block = { start: number; end: number };
const at = (minute: number) => DAY + minute * MINUTE_MS;

/** Up to three blocks of a day that neither meet nor overlap, in time order. */
const blocksArbitrary: fc.Arbitrary<Block[]> = fc
  .uniqueArray(fc.integer({ min: 0, max: DAY_MINUTES - 1 }), { minLength: 0, maxLength: 6 })
  .map((drawn) => {
    const minutes = drawn.toSorted((left, right) => left - right);
    return Array.from({ length: Math.floor(minutes.length / 2) }, (_, index) => ({
      start: minutes[index * 2] ?? 0,
      end: minutes[index * 2 + 1] ?? 0,
    }));
  });

const entriesOf = (blocks: readonly Block[], prefix: string, stamped = false): TimeEntry[] =>
  blocks.flatMap(({ start, end }, index) =>
    (['clock_in', 'clock_out'] as const).map((entryType) =>
      recordedEntry(
        `${prefix}-${index}-${entryType}`,
        entryType,
        at(entryType === 'clock_in' ? start : end),
        {
          ...(stamped
            ? { canonicalSegmentId: `segment-${index}`, sourceKind: 'canonical_segment' as const }
            : {}),
        },
      ),
    ),
  );

/** Each stamped block corrected to the one of `corrected` at its place; without one the correction removes it. */
const correctionsOf = (
  stamped: readonly Block[],
  corrected: readonly Block[],
): TimeCorrectionApplicationProjection[] =>
  stamped.map((_, index) => {
    const block = corrected[index];
    return {
      applicationId: `correction-${index}`,
      requestId: `correction-${index}`,
      appliedAt: '2026-07-16T10:00:00Z',
      appliedBy: 'reviewer',
      sourceFingerprint: '',
      sources: [{ kind: 'canonical_segment', id: `segment-${index}`, version: 'v1' }],
      snapshot: {
        schemaVersion: 1,
        facts: block
          ? [
              correctionFact(`fact-${index}-in`, 'clock_in', at(block.start)),
              correctionFact(`fact-${index}-out`, 'clock_out', at(block.end)),
            ]
          : [],
      },
    };
  });

const adds = (
  before: readonly Block[],
  after: readonly Block[],
  stamped: readonly Block[],
  applications: TimeCorrectionApplicationProjection[] = [],
) =>
  addsWorkOnStampedTime({
    userId: 'person',
    organizationId: 'org',
    window: WINDOW,
    before: entriesOf(before, 'entered'),
    after: entriesOf(after, 'entered'),
    stamped: entriesOf(stamped, 'stamped', true),
    applications,
    now: at(DAY_MINUTES * 2),
  });

/** The minutes of the day that lie in one of `first` and in one of `second`. */
const sharedMinutes = (first: readonly Block[], second: readonly Block[]): number[] =>
  Array.from({ length: DAY_MINUTES }, (_, minute) => minute).filter((minute) =>
    [first, second].every((blocks) => blocks.some(({ start, end }) => start <= minute && minute < end)),
  );

/** One recorded entry of two days; an end may lie on its day's last midnight. */
type Letter = { id: string; entryType: TimeEntryType; day: number; minute: number };
const placeOf = ({ day, minute }: Letter) => day * DAY_MINUTES + minute;
/** At one minute an end comes before the start that follows it. */
const TYPE_ORDER: readonly TimeEntryType[] = ['break_end', 'clock_out', 'clock_in', 'break_start'];
const byPlace = (left: Letter, right: Letter) =>
  placeOf(left) - placeOf(right) || TYPE_ORDER.indexOf(left.entryType) - TYPE_ORDER.indexOf(right.entryType);
const letterEntry = (entry: Letter) => recordedEntry(entry.id, entry.entryType, at(placeOf(entry)));

/** Clock-ins that open work, breaks inside it, a resuming clock-in after a break, and a day that may end open. */
const IN_ORDER = /^(?:i(?:sei?)*s?o)*(?:i(?:sei?)*s?)?$/;

/**
 * Entries of two days in any order of types: missing starts and ends included, and the pair of a
 * break end and a clock-in at one minute that resumes work the old way.
 */
const lettersArbitrary: fc.Arbitrary<Letter[]> = fc
  .uniqueArray(
    fc.record({
      day: fc.constantFrom(0, 1),
      minute: fc.integer({ min: 1, max: 48 }).map((slot) => slot * 30),
      type: fc.constantFrom('clock_in', 'break_start', 'break_end', 'clock_out', 'resume'),
    }),
    { maxLength: 12, selector: ({ day, minute }) => day * DAY_MINUTES + minute },
  )
  .map((drawn) =>
    drawn
      .flatMap(({ day, minute, type }): Letter[] => {
        const id = `${day}-${minute}`;
        if (minute === DAY_MINUTES)
          return [{ id, day, minute, entryType: type === 'clock_in' ? 'clock_out' : 'break_end' }];
        if (type !== 'resume') return [{ id, day, minute, entryType: type }];
        return [
          { id, day, minute, entryType: 'break_end' },
          { id: `${id}-resumed`, day, minute, entryType: 'clock_in' },
        ];
      })
      .toSorted(byPlace),
  );

const LETTERS = { clock_in: 'i', break_start: 's', break_end: 'e', clock_out: 'o' } as const;
const wordOf = (entries: readonly Letter[], day: number) =>
  entries
    .filter((entry) => entry.day === day)
    .map(({ entryType }) => LETTERS[entryType])
    .join('');

/**
 * Two days before and after a save the day rules allow. Either the days are in order after it and
 * each entry stayed, came from another place or is new, beside entries the save removed. Or the
 * save took whole breaks from days in any order.
 */
const savedDaysArbitrary: fc.Arbitrary<{ before: Letter[]; after: Letter[] }> = fc
  .tuple(lettersArbitrary, lettersArbitrary, fc.array(fc.nat({ max: 5 }), { minLength: 24, maxLength: 24 }))
  .map(([drawn, others, fates]) => {
    if (fates[0] === 0) {
      const after = drawn.filter(
        ({ entryType, day }, index) =>
          !(
            entryType === 'break_start' &&
            drawn[index + 1]?.entryType === 'break_end' &&
            drawn[index + 1]?.day === day
          ) &&
          !(
            entryType === 'break_end' &&
            drawn[index - 1]?.entryType === 'break_start' &&
            drawn[index - 1]?.day === day
          ),
      );
      return { before: drawn, after };
    }
    // An entry that would break the order of its day is left out.
    const after = drawn.reduce<Letter[]>((kept, entry) => {
      const next = [...kept, entry];
      return IN_ORDER.test(wordOf(next, entry.day)) ? next : kept;
    }, []);
    const spare = [...others];
    const before = after.flatMap((entry, index) => {
      const fate = fates[index] ?? 5;
      if (fate > 2) return [entry];
      const elsewhere = fate > 0 ? spare.pop() : undefined;
      return elsewhere ? [{ ...elsewhere, id: entry.id }] : [];
    });
    const taken = new Set<string>();
    const keyOf = (entry: Letter) => `${placeOf(entry)} ${entry.entryType}`;
    return {
      after,
      before: [...before, ...spare.map((entry) => ({ ...entry, id: `removed-${entry.id}` }))]
        .filter((entry) => !taken.has(keyOf(entry)) && taken.add(keyOf(entry)))
        .toSorted(byPlace),
    };
  });

/**
 * The minutes of the day that lie between a start and the pause or end right after it. A start of
 * today that none follows counts until `openUntil`, as the week shows it.
 */
function workedMinutes(entries: readonly Letter[], day: number, openUntil: number): Set<number> {
  const ofDay = entries.filter((entry) => entry.day === day);
  const worked = new Set<number>();
  ofDay.forEach(({ entryType, minute: start }, index) => {
    const next = ofDay[index + 1];
    const isResumed = entryType === 'break_end' && next?.entryType === 'clock_in';
    if (isResumed || (entryType !== 'clock_in' && entryType !== 'break_end')) return;
    const isClosed = next?.entryType === 'break_start' || next?.entryType === 'clock_out';
    const end = isClosed ? next.minute : openUntil;
    for (let minute = start; minute < end; minute += 1) worked.add(minute);
  });
  return worked;
}

/** Whether a pause or an end follows every start of the day but the last entry. */
const hasOneOpenStart = (entries: readonly Letter[], day: number) =>
  entries
    .filter((entry) => entry.day === day)
    .every(({ entryType }, index, ofDay) => {
      const next = ofDay[index + 1];
      if (!next || entryType === 'break_start' || entryType === 'clock_out') return true;
      return next.entryType === 'break_start' || next.entryType === 'clock_out';
    });

/** The minute the drawn today has reached. */
const TODAY_NOW = DAY_MINUTES + 23 * 60;
/** Pieces of work start and end on these steps, so that they often meet and overlap. */
const STEP = 90;

/** One time a piece of work counts with, in minutes from the first day's midnight. */
type Mark = { entryType: TimeEntryType; minute: number };
/** A recorded time: where it is stored, and where it counts; null once a correction took it away. */
type Stored = Mark & { id: string; segmentId?: string; countsAt: number | null; isCorrected?: true };
type Piece = {
  isStamped: boolean;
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
const CORRECTIONS = ['none', 'start', 'start twice', 'end', 'both', 'deletion', 'missed end'] as const;
type Correction = (typeof CORRECTIONS)[number];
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
const SHAPES = [
  ...FORMS.flatMap((form) => [`edited: ${form}`, `other: ${form}`]),
  ...CORRECTIONS.flatMap((correction) => [
    ...(correction === 'deletion' ? [] : [`edited: correction ${correction}`]),
    `other: correction ${correction}`,
  ]),
  ...EDITS.map((edit) => `edit: ${edit}`),
  ...['stamped: corrected start', 'stamped: corrected both', 'stamped: deletion', 'added by a correction'],
  ...['today', 'past', 'starts at midnight', 'ends at midnight', 'two entered blocks', 'to another day'],
  ...['refused', 'allowed', 'an overlap from before'],
];

const markOrder = (left: Mark, right: Mark) =>
  left.minute - right.minute || TYPE_ORDER.indexOf(left.entryType) - TYPE_ORDER.indexOf(right.entryType);
/** The day a mark counts on: an end at midnight closes the day before. */
const dayOf = ({ entryType, minute }: Mark) =>
  Math.floor((minute - (entryType === 'clock_out' || entryType === 'break_end' ? 1 : 0)) / DAY_MINUTES);

/** The minutes one piece of work covers by its own times: from a start to the next pause or end of its day. */
function coveredMinutes(marks: readonly Mark[], openUntil: number): Set<number> {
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

const applicationOf = (
  applicationId: string,
  sources: TimeCorrectionApplicationProjection['sources'],
  facts: readonly Mark[],
): TimeCorrectionApplicationProjection => ({
  applicationId,
  requestId: applicationId,
  appliedAt: '2026-07-18T10:00:00Z',
  appliedBy: 'reviewer',
  sourceFingerprint: '',
  sources,
  snapshot: {
    schemaVersion: 1,
    facts: facts.map(({ entryType, minute }) =>
      correctionFact(`${applicationId}-${entryType}`, entryType, at(minute)),
    ),
  },
});

/** The piece as the database holds it: its stored entries, and the times it counts with. */
function pieceOf(
  stored: readonly Stored[],
  added: readonly Mark[],
  corrections: TimeCorrectionApplicationProjection[],
  isStamped = false,
): Piece {
  return {
    isStamped,
    stored: [...stored],
    marks: [
      ...stored.flatMap(({ entryType, countsAt }) =>
        countsAt === null ? [] : [{ entryType, minute: countsAt }],
      ),
      ...added,
    ],
    entries: stored.map(({ id, entryType, minute, segmentId }) =>
      recordedEntry(id, entryType, at(minute), {
        ...(segmentId ? { canonicalSegmentId: segmentId, sourceKind: 'canonical_segment' as const } : {}),
      }),
    ),
    corrections,
  };
}

/** Entered work whose approved correction gives it the drawn times. */
function enteredPiece(
  draw: fc.GeneratorValue,
  name: string,
  marks: readonly Mark[],
  correction: Correction,
): Piece {
  const stored: Stored[] = marks.map((mark, index) => ({
    ...mark,
    id: `${name}-${index}`,
    countsAt: mark.minute,
  }));
  const [first, last] = [stored[0], stored.at(-1)];
  if (!first || !last) return pieceOf(stored, [], []);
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
      return pieceOf(stored, [], []);
    case 'start':
      return pieceOf(stored, [], [applicationOf(id, [correct(first, true)], [factOf(first)])]);
    case 'start twice': {
      const earlier = applicationOf(
        `${id}-1`,
        [correct(first, true)],
        [{ entryType: 'clock_in', minute: first.minute + 5 }],
      );
      const source = { kind: 'correction_application' as const, id: earlier.applicationId, version: 'v1' };
      return pieceOf(stored, [], [earlier, applicationOf(`${id}-2`, [source], [factOf(first)])]);
    }
    case 'end':
      return pieceOf(stored, [], [applicationOf(id, [correct(last, false)], [factOf(last)])]);
    case 'both': {
      const sources = [correct(first, true), correct(last, false)];
      return pieceOf(stored, [], [applicationOf(id, sources, [factOf(first), factOf(last)])]);
    }
    case 'deletion': {
      const sources = stored.map((mark) => ({ kind: 'legacy_entry' as const, id: mark.id, version: 'v1' }));
      return pieceOf(
        stored.map((mark) => ({ ...mark, countsAt: null })),
        [],
        [applicationOf(id, sources, [])],
      );
    }
    case 'missed end':
      return pieceOf(stored.slice(0, -1), [factOf(last)], [applicationOf(id, [], [factOf(last)])]);
  }
}

/** Stamped work, as its segments are read: each start and the end before it belong to one segment. */
function stampedPiece(name: string, form: Form, marks: readonly Mark[], correction: Correction): Piece {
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
      true,
    );
  if (correction === 'start' && first && hasBreak) {
    first.minute -= 15;
    return pieceOf(
      stored,
      [],
      [applicationOf(id, [source], [{ ...first, minute: first.minute + 15 }])],
      true,
    );
  }
  if (correction === 'both' && stored.length === 2) {
    const facts = read.map((mark) => ({ ...mark }));
    for (const mark of stored) mark.minute += mark.entryType === 'clock_in' ? 15 : -15;
    return pieceOf(stored, [], [applicationOf(id, [source], facts)], true);
  }
  return pieceOf(stored, [], [], true);
}

/**
 * The edited block after the save: moved, with a new break, without its break, or as it was. A move
 * aims at the times of other work, recorded and corrected ones, so that the two often just meet.
 */
function editPiece(
  draw: fc.GeneratorValue,
  piece: Piece,
  edit: (typeof EDITS)[number],
  others: readonly Piece[],
): Piece {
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
      { id: 'new-start', entryType: 'break_start', minute: from, countsAt: from },
      { id: 'new-end', entryType: 'break_end', minute: from + 10, countsAt: from + 10 },
    );
  }
  return pieceOf(stored, added, piece.corrections);
}

/** The ends of the three places of a day. */
const cutsArbitrary = (max: number) =>
  fc.uniqueArray(fc.integer({ min: 0, max }), { minLength: 4, maxLength: 4 });

/** Two days as separate pieces of work, one of them the edited block, whose times the drawing knows. */
function drawDays(draw: fc.GeneratorValue) {
  const shapes = new Set<string>();
  const isToday = draw(fc.boolean);
  shapes.add(isToday ? 'today' : 'past');
  const editedPlace = draw(fc.integer, { min: 0, max: 5 });
  const lastSteps = [16, isToday ? 15 : 16];
  // Three places a day that meet at their ends; some stay empty.
  const places = lastSteps.flatMap((lastStep, day) => {
    const cuts = draw(cutsArbitrary, lastStep).toSorted((left, right) => left - right);
    return [0, 1, 2].map((index) => ({
      start: day * DAY_MINUTES + (cuts[index] ?? 0) * STEP,
      end: day * DAY_MINUTES + (cuts[index + 1] ?? 0) * STEP,
    }));
  });
  const pieces = places.map(({ start, end }, place): Piece | null => {
    const isEdited = place === editedPlace;
    const kind = isEdited
      ? 'entered'
      : draw(fc.constantFrom<string[]>, 'none', 'entered', 'stamped', 'added');
    if (kind === 'none') return null;
    if (start % DAY_MINUTES === 0) shapes.add('starts at midnight');
    if (end % DAY_MINUTES === 0) shapes.add('ends at midnight');
    if (kind === 'added') {
      shapes.add('added by a correction');
      const facts = formMarks('plain', start, end);
      return pieceOf([], facts, [applicationOf(`added-${place}`, [], facts)], true);
    }
    const form = draw(fc.constantFrom<Form[]>, ...FORMS);
    const correction = draw(fc.constantFrom<Correction[]>, ...CORRECTIONS);
    const marks = formMarks(form, start, end);
    if (kind === 'stamped') {
      const piece = stampedPiece(`piece-${place}`, form, marks, correction);
      if (piece.corrections.length > 0)
        shapes.add(correction === 'deletion' ? 'stamped: deletion' : `stamped: corrected ${correction}`);
      return piece;
    }
    const isOpen = form.startsWith('open');
    fc.pre(!isOpen || !['end', 'both', 'missed end'].includes(correction));
    fc.pre(!isEdited || correction !== 'deletion');
    const side = isEdited ? 'edited' : 'other';
    shapes.add(`${side}: ${form}`).add(`${side}: correction ${correction}`);
    return enteredPiece(draw, `piece-${place}`, marks, correction);
  });
  const edited = pieces[editedPlace];
  const others = pieces.filter((piece): piece is Piece => piece !== null && piece !== edited);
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
  return { edited, others, entered, isToday, shapes };
}

/**
 * Whether the edited block can stand so: the recorded entries are in order, none lies ahead, and its
 * own times are in order. A save against a corrected time of the same block is
 * werk-flow/werkflow-planning#1182.
 */
function followsDayRules(piece: Piece, entered: readonly Piece[], isToday: boolean): boolean {
  const recorded = [piece, ...entered].flatMap(({ stored }) => stored);
  const [start = 0, end = 0] = [piece.stored[0]?.minute, piece.stored.at(-1)?.minute];
  return (
    recorded.every(({ minute }) => minute >= 0 && (!isToday || minute <= TODAY_NOW)) &&
    isInOrder(recorded) &&
    isInOrder(piece.marks) &&
    // A block ends before the next one starts: a break after that start would belong to the next one.
    entered.every(({ stored }) => stored.every(({ minute }) => minute <= start || minute >= end))
  );
}

/** The possible ones of some drawn saves of the edited block, each with its shapes. */
function drawSaves(
  draw: fc.GeneratorValue,
  { edited, others, entered, isToday }: ReturnType<typeof drawDays>,
) {
  const firstDay = ({ stored }: Piece) => Math.floor((stored[0]?.minute ?? 0) / DAY_MINUTES);
  return Array.from({ length: 8 }, () => {
    const edit = draw(fc.constantFrom<(typeof EDITS)[number][]>, ...EDITS);
    const after = editPiece(draw, edited, edit, others);
    const shapes = [`edit: ${edit}`, ...(firstDay(after) === firstDay(edited) ? [] : ['to another day'])];
    return { edit, after, shapes };
  }).filter(({ edit, after }) => {
    const hasNothingToRemove = /removed|without/.test(edit) && after.stored.length === edited.stored.length;
    return !hasNothingToRemove && followsDayRules(after, entered, isToday);
  });
}

/** Whether the check refuses the save on one of the two days. */
function isRefusedByCheck(
  { edited, others }: ReturnType<typeof drawDays>,
  after: Piece,
  now: number,
): boolean {
  const entriesOn = (isStamped: boolean) =>
    others.filter((piece) => piece.isStamped === isStamped).flatMap((piece) => piece.entries);
  return [0, 1].some((day) => {
    const window = { fromMs: at(day * DAY_MINUTES), toMs: at((day + 1) * DAY_MINUTES) - 1 };
    return addsWorkOnStampedTime({
      userId: 'person',
      organizationId: 'org',
      window,
      before: [...edited.entries, ...entriesOn(false)],
      after: [...after.entries, ...entriesOn(false)],
      stamped: entriesOn(true).filter((entry) => isInEntryWindow(entry, window)),
      applications: [edited, ...others].flatMap((piece) => piece.corrections),
      now: at(now),
    });
  });
}

describe('A direct change beside stamped time', () => {
  afterEach(() => {
    setSystemTime();
  });

  test('is refused exactly when it puts work on a stamped minute that carried none before', () => {
    fc.assert(
      fc.property(blocksArbitrary, blocksArbitrary, blocksArbitrary, (before, after, stamped) => {
        const overlapBefore = new Set(sharedMinutes(before, stamped));
        const added = sharedMinutes(after, stamped).some((minute) => !overlapBefore.has(minute));
        expect(adds(before, after, stamped)).toBe(added);
      }),
    );
  });

  test('passes whenever every block stays inside the time it had, whatever is stamped', () => {
    const shrunkArbitrary = blocksArbitrary.chain((before) =>
      fc
        .tuple(...before.map(({ start, end }) => fc.tuple(fc.integer({ min: start, max: end }), fc.nat())))
        .map((draws) => ({
          before,
          after: draws.flatMap(([start, length], index) => {
            const room = (before[index]?.end ?? 0) - start;
            return room > 0 ? [{ start, end: start + 1 + (length % room) }] : [];
          }),
        })),
    );
    fc.assert(
      fc.property(shrunkArbitrary, blocksArbitrary, ({ before, after }, stamped) => {
        expect(adds(before, after, stamped)).toBe(false);
      }),
    );
  });

  test('meets a corrected segment at its corrected times and nowhere else', () => {
    fc.assert(
      fc.property(blocksArbitrary, blocksArbitrary, blocksArbitrary, (after, stamped, corrected) => {
        const effective = corrected.slice(0, stamped.length);
        expect(adds([], after, stamped, correctionsOf(stamped, corrected))).toBe(
          sharedMinutes(after, effective).length > 0,
        );
      }),
    );
  });

  test('reads recorded days as the week does, also today and when the day was out of order before', () => {
    fc.assert(
      fc.property(
        savedDaysArbitrary,
        blocksArbitrary,
        fc.constantFrom(0, 1),
        fc.option(fc.integer({ min: 1, max: 47 }).map((slot) => slot * 30)),
        (saved, drawnStamped, day, nowMinute) => {
          const shift = day * DAY_MINUTES;
          // The day is over, or it is today and nothing lies after now.
          const now = nowMinute === null ? 3 * DAY_MINUTES : shift + nowMinute;
          setSystemTime(at(now));
          const [before, after] = [saved.before, saved.after].map((entries) =>
            entries.filter((entry) => placeOf(entry) <= now),
          );
          if (!before || !after) return;
          // Two open entered blocks of today are the scenarios' case: each counts until now.
          fc.pre(nowMinute === null || [before, after].every((entries) => hasOneOpenStart(entries, day)));
          const stamped = drawnStamped.filter(({ end }) => shift + end <= now);
          const workedBefore = workedMinutes(before, day, nowMinute ?? 0);
          const workedAfter = workedMinutes(after, day, nowMinute ?? 0);
          const isAdded = sharedMinutes(stamped, stamped).some(
            (minute) => workedAfter.has(minute) && !workedBefore.has(minute),
          );
          expect(
            addsWorkOnStampedTime({
              userId: 'person',
              organizationId: 'org',
              window: { fromMs: at(shift), toMs: at(shift + DAY_MINUTES) - 1 },
              before: before.map(letterEntry),
              after: after.map(letterEntry),
              stamped: entriesOf(
                stamped.map(({ start, end }) => ({ start: start + shift, end: end + shift })),
                'stamped',
                true,
              ),
              applications: [],
              now: at(now),
            }),
          ).toBe(isAdded);
        },
      ),
    );
  });

  test('is refused exactly when the edited block covers a minute other work covers, for every shape of a day', () => {
    const drawn = new Map<string, number>();
    fc.assert(
      fc.property(fc.gen(), (draw) => {
        const days = drawDays(draw);
        const now = days.isToday ? TODAY_NOW : 3 * DAY_MINUTES;
        setSystemTime(at(now));
        const covered = (piece: Piece) => coveredMinutes(piece.marks, days.isToday ? now : 0);
        const before = covered(days.edited);
        // For every minute, how many pieces of other work cover it.
        const others = new Map<number, number>();
        for (const minute of days.others.flatMap((piece) => [...covered(piece)]))
          others.set(minute, (others.get(minute) ?? 0) + 1);
        const isTaken = (minute: number) => (others.get(minute) ?? 0) > 0;

        for (const { after, shapes } of drawSaves(draw, days)) {
          const isRefused = [...covered(after)].some((minute) => isTaken(minute) && !before.has(minute));
          const reached = [
            ...days.shapes,
            ...shapes,
            isRefused ? 'refused' : 'allowed',
            ...([...before].some(isTaken) ? ['an overlap from before'] : []),
          ];
          for (const shape of reached) drawn.set(shape, (drawn.get(shape) ?? 0) + 1);
          expect(isRefusedByCheck(days, after, now)).toBe(isRefused);
        }
      }),
    );
    // No shape stays untested, however the draws fall.
    expect(SHAPES.filter((shape) => !drawn.has(shape))).toEqual([]);
  });
});
