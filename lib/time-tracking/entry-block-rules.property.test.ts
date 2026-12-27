import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { MINUTE_MS, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { brokenDayRule, keptEntries, removesOnlyWholeBreaks } from './entry-block-rules';
import type { TimeEntry, TimeEntryType } from './types';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Calendar edits": a save that only removes entries takes whole breaks and nothing else, and leaves
// every day in order that was in order before. The oracle reads a day as a word of one letter
// per entry: i clock-in, s break start, e break end, o clock-out.

const DAY_MINUTES = 24 * 60;
const FIRST_DAY = Date.parse('2026-07-14T22:00:00.000Z');
const TYPES = { i: 'clock_in', s: 'break_start', e: 'break_end', o: 'clock_out' } as const satisfies Record<
  string,
  TimeEntryType
>;
type Letter = keyof typeof TYPES;
type Drawn = { letter: Letter; day: number; minute: number; isRemoved: boolean };

/** Clock-ins that open work, breaks inside it, and ends, of which any may be missing. */
const IN_ORDER_BUT_ENDS = /^(?:i(?:se)*s?o?)*$/;
/** The times that a later clock-in follows without their end: no two entries here share a minute. */
const missingEnds = (word: string) => word.match(/[ise](?=i)/g)?.length ?? 0;
/** In order, with no more ends missing than were recorded so. */
const isInOrder = (word: string, before = '') =>
  IN_ORDER_BUT_ENDS.test(word) && missingEnds(word) <= missingEnds(before);

/** Entries of two days in any order of types, at different minutes; an end may lie on the day's last midnight. */
const recordedArbitrary: fc.Arbitrary<Omit<Drawn, 'isRemoved'>[]> = fc
  .uniqueArray(
    fc.record({
      letter: fc.constantFrom<Letter>('i', 's', 'e', 'o'),
      day: fc.constantFrom(0, 1),
      minute: fc.oneof(fc.integer({ min: 1, max: DAY_MINUTES }), fc.constant(DAY_MINUTES)),
    }),
    { maxLength: 10, selector: ({ day, minute }) => day * DAY_MINUTES + minute },
  )
  .map((drawn) =>
    drawn
      .map((entry) =>
        entry.minute === DAY_MINUTES && 'is'.includes(entry.letter) ? { ...entry, minute: 1 } : entry,
      )
      .filter(
        ({ day, minute }, index, all) =>
          all.findIndex((other) => other.day === day && other.minute === minute) === index,
      )
      .toSorted((left, right) => left.day - right.day || left.minute - right.minute),
  );

/** The save removes every break start with or without the end right after it, on whatever day, or any entries. */
const drawnArbitrary: fc.Arbitrary<Drawn[]> = fc
  .tuple(
    recordedArbitrary,
    fc.constantFrom('breaks', 'starts', 'any'),
    fc.array(fc.boolean(), { minLength: 10, maxLength: 10 }),
  )
  .map(([recorded, removal, draws]) =>
    recorded.map((entry, index) => {
      const isBreak =
        (entry.letter === 's' && recorded[index + 1]?.letter === 'e') ||
        (entry.letter === 'e' && recorded[index - 1]?.letter === 's');
      return {
        ...entry,
        isRemoved:
          removal === 'any'
            ? (draws[index] ?? false)
            : isBreak && (removal === 'breaks' || entry.letter === 's'),
      };
    }),
  );

/** Work whose start was recorded twice, on two jobs. */
const TWO_STARTS_IN_ONE_MINUTE: { letter: Letter; halfHour: number; jobId: string | null }[] = [
  { letter: 'i', halfHour: 16, jobId: 'job-a' },
  { letter: 'i', halfHour: 16, jobId: 'job-b' },
  { letter: 'o', halfHour: 24, jobId: 'job-b' },
];

/** A shift of the older clock from 20:00 to 04:00. */
const SHIFT_OVER_MIDNIGHT: typeof TWO_STARTS_IN_ONE_MINUTE = [
  { letter: 'i', halfHour: 40, jobId: 'job-a' },
  { letter: 'o', halfHour: 56, jobId: null },
];

const instantOf = ({ day, minute }: Drawn) => FIRST_DAY + (day * DAY_MINUTES + minute) * MINUTE_MS;
const idOf = (entry: Drawn) => `${entry.day}-${entry.minute}`;
const entryOf = (entry: Drawn): TimeEntry =>
  recordedEntry(idOf(entry), TYPES[entry.letter], instantOf(entry));

/** The words of the two days; an end at the last midnight closes the day it was drawn on. */
const calendarWords = (entries: readonly Drawn[]) =>
  [0, 1].map((day) =>
    entries
      .filter((entry) => entry.day === day)
      .map(({ letter }) => letter)
      .join(''),
  );

/** The end at midnight closes the work that the removed start leaves: it belongs to that day, not to the next. */
const THREE_STARTS_UNTIL_MIDNIGHT: Drawn[] = [
  { letter: 'i', day: 0, minute: 1, isRemoved: false },
  { letter: 'i', day: 0, minute: 2, isRemoved: false },
  { letter: 'i', day: 0, minute: 3, isRemoved: true },
  { letter: 'o', day: 0, minute: DAY_MINUTES, isRemoved: false },
];

/** A break start right before a whole break belongs to no break of its own. */
const TWO_BREAK_STARTS: Drawn[] = [
  { letter: 'i', day: 0, minute: 1, isRemoved: false },
  { letter: 's', day: 0, minute: 2, isRemoved: true },
  { letter: 's', day: 0, minute: 3, isRemoved: true },
  { letter: 'e', day: 0, minute: 4, isRemoved: true },
  { letter: 'o', day: 0, minute: 5, isRemoved: false },
];

/** Whether nothing but whole breaks goes, each on one day: a start with the end right after it, or up to a clock-out. */
const removesBreaks = (entries: readonly Drawn[]) =>
  [0, 1].every((day) => {
    const word = entries
      .filter((entry) => entry.day === day)
      .map(({ letter, isRemoved }) => (isRemoved ? letter.toUpperCase() : letter))
      .join('');
    return !/[A-Z]/.test(word.replace(/SE|S(?=o)/g, ''));
  });

describe('A save that only removes entries', () => {
  test('takes whole breaks and nothing else, also from a day out of order before', () => {
    fc.assert(
      fc.property(drawnArbitrary, (drawn) => {
        const recorded = drawn.map(entryOf);
        const edit = {
          organizationId: 'org',
          userId: 'person',
          entries: [],
          changes: [],
          addedBreaks: [],
          removedIds: drawn.filter(({ isRemoved }) => isRemoved).map(idOf),
        };
        const days = new Set(['2026-07-15', '2026-07-16', '2026-07-17']);
        const kept = keptEntries(recorded, edit);
        const isSaved =
          removesOnlyWholeBreaks(recorded, edit) &&
          brokenDayRule(edit, days, { recorded, kept, stored: kept, newBreaks: [] }, false) === null;

        const before = calendarWords(drawn);
        const after = calendarWords(drawn.filter(({ isRemoved }) => !isRemoved));
        const isAllowed =
          removesBreaks(drawn) &&
          after.every((word, day) => isInOrder(word, before[day]) || !isInOrder(before[day] ?? ''));
        expect(isSaved).toBe(isAllowed);
      }),
      { examples: [[THREE_STARTS_UNTIL_MIDNIGHT], [TWO_BREAK_STARTS]] },
    );
  });
});

describe('A new break on days without a correction', () => {
  test('is never refused for a correction, in whatever order the days are and whatever jobs they name', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            letter: fc.constantFrom<Letter>('i', 's', 'e', 'o'),
            halfHour: fc.integer({ min: 0, max: 96 }),
            jobId: fc.constantFrom(null, 'job-a', 'job-b'),
          }),
          { minLength: 1, maxLength: 7 },
        ),
        fc.integer({ min: 0, max: 2 * DAY_MINUTES }),
        fc.integer({ min: 1, max: 90 }),
        (drawn, from, length) => {
          const recorded = drawn.map(({ letter, halfHour, jobId }, index) =>
            recordedEntry(`entry-${index}`, TYPES[letter], FIRST_DAY + halfHour * 30 * MINUTE_MS, { jobId }),
          );
          const newBreak = [
            recordedEntry('new-start', 'break_start', FIRST_DAY + from * MINUTE_MS),
            recordedEntry('new-end', 'break_end', FIRST_DAY + (from + length) * MINUTE_MS),
          ];
          const rule = brokenDayRule(
            { changes: [], removedIds: [] },
            new Set(['2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17']),
            { recorded, kept: recorded, stored: recorded, newBreaks: [newBreak] },
            true,
          );
          expect(rule?.error).not.toBe('break_in_corrected_time');
        },
      ),
      {
        examples: [
          [TWO_STARTS_IN_ONE_MINUTE, 9 * 60, 30],
          [SHIFT_OVER_MIDNIGHT, 25 * 60, 30],
        ],
      },
    );
  });
});

test('a new break after a start that a correction added is refused when the last recorded start is of another day', () => {
  const at = (day: number, hour: number) => FIRST_DAY + (day * 24 + hour) * 60 * MINUTE_MS;
  const stored = [
    recordedEntry('first-start', 'clock_in', at(0, 8), { jobId: 'job-a' }),
    recordedEntry('first-end', 'clock_out', at(0, 12)),
    recordedEntry('end', 'clock_out', at(2, 12)),
  ];
  const added = recordedEntry('added', 'clock_in', at(2, 8), {
    jobId: 'job-a',
    correctionApplicationId: 'correction',
  });
  const newBreak = [
    recordedEntry('new-start', 'break_start', at(2, 9)),
    recordedEntry('new-end', 'break_end', at(2, 10)),
  ];
  // The database takes the job of the last start of all days, and the day between was not read.
  const rule = brokenDayRule({ changes: [], removedIds: [] }, new Set(['2026-07-15', '2026-07-17']), {
    recorded: [...stored, added],
    kept: [...stored, added],
    stored,
    newBreaks: [newBreak],
  });
  expect(rule?.error).toBe('break_in_corrected_time');
});

test('moving one block preserves every other start and its minutes in the week and Zeitkonto', async () => {
  const child = Bun.spawn([process.execPath, 'lib/testing/fixtures/block-save-other-time.ts'], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, stdout + stderr).toBe(0);
});
