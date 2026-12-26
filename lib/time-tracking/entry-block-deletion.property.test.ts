import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { approvedTimeOfJob } from '@/lib/orders/billing-time';
import {
  DAY_MINUTES,
  MINUTE_MS,
  correctionFact,
  recordedEntry,
} from '@/lib/testing/time-correction-arbitraries';
import { enteredTimeThatCounts } from '@/lib/time-corrections/entered-time';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import { getEffectiveTimeEntries } from '@werkflow/domain/time-entries';
import { splitIntoBlocks } from './calendar-blocks';
import { blockDeletion, brokenClock, keepsOtherWork, keptEntries } from './entry-block-rules';
import type { TimeEntry, TimeEntryType } from './types';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Calendar edits": deleting one block takes the minutes of that block and leaves every other minute
// of work on its job. On a day that still goes on, it is refused where an earlier block would run again.
// The oracle reads the times as they were drawn, and shares no code with the rule.

const FIRST_DAY = Date.parse('2026-07-14T22:00:00.000Z');
const NOW = new Date('2026-07-20T12:00:00.000Z');
const JOBS = ['job-a', 'job-b'] as const;
const instantOf = (minute: number) => FIRST_DAY + minute * MINUTE_MS;
const minuteOf = ({ timestamp }: TimeEntry) => (Date.parse(timestamp) - FIRST_DAY) / MINUTE_MS;

/** A time that counts, in minutes from the first day's midnight. */
type Mark = { entryType: TimeEntryType; minute: number; jobId: string | null };

/** The day in the order people record it: ends, breaks and their ends may be missing before a next start. */
const NEXT: Record<TimeEntryType, readonly TimeEntryType[]> = {
  clock_in: ['break_start', 'break_start', 'clock_out', 'clock_out', 'clock_in'],
  break_start: ['break_end', 'break_end', 'break_end', 'break_end', 'clock_out', 'clock_in'],
  break_end: ['break_start', 'break_start', 'clock_out', 'clock_out', 'clock_in', 'clock_in'],
  clock_out: ['clock_in'],
};

function drawDay(draw: fc.GeneratorValue, day: number): Mark[] {
  const marks: Mark[] = [];
  let minute = day * DAY_MINUTES + draw(fc.integer, { min: 0, max: 32 }) * 15;
  let entryType: TimeEntryType = 'clock_in';
  const length = draw(fc.integer, { min: 0, max: 12 });
  while (marks.length < length && minute < (day + 1) * DAY_MINUTES) {
    const isStart = entryType === 'clock_in' || entryType === 'break_end';
    marks.push({ entryType, minute, jobId: isStart ? draw(fc.constantFrom<string[]>, ...JOBS) : null });
    const next: TimeEntryType = draw(fc.constantFrom<TimeEntryType[]>, ...NEXT[entryType]);
    // Work often goes on in the very minute a break or other work ends.
    const canMeet = next === 'clock_in' && (entryType === 'break_end' || entryType === 'clock_out');
    minute += canMeet && draw(fc.nat, 3) > 0 ? 0 : draw(fc.integer, { min: 1, max: 8 }) * 15;
    entryType = next;
  }
  const last = marks.at(-1);
  // The day's last end lies at midnight now and then.
  if (last?.entryType === 'clock_out' && draw(fc.boolean)) last.minute = (day + 1) * DAY_MINUTES;
  return marks;
}

const correctionOf = (
  id: string,
  sources: readonly string[],
  facts: readonly Mark[],
): TimeCorrectionApplicationProjection => ({
  applicationId: id,
  requestId: id,
  appliedAt: '2026-07-18T10:00:00Z',
  appliedBy: 'reviewer',
  sourceFingerprint: '',
  sources: sources.map((source) => ({ kind: 'legacy_entry' as const, id: source, version: 'v1' })),
  snapshot: {
    schemaVersion: 1,
    facts: facts.map(({ entryType, minute, jobId }) =>
      correctionFact(`${id}-fact`, entryType, instantOf(minute), { jobId, activityKind: 'work' }),
    ),
  },
});

/** The days as the database holds them: some times moved here, added or taken away by a correction. */
function drawRecorded(draw: fc.GeneratorValue, marks: readonly Mark[]) {
  const recorded: TimeEntry[] = [];
  const applications: TimeCorrectionApplicationProjection[] = [];
  const anywhere = () => draw(fc.integer, { min: 1, max: 2 * DAY_MINUTES - 1 });
  marks.forEach((mark, index) => {
    const id = `entry-${index}`;
    // The ends that a neighbouring block needs are corrected more often: at the next start, or at midnight.
    const isBoundary = marks[index + 1]?.minute === mark.minute || mark.minute % DAY_MINUTES === 0;
    const plain = isBoundary ? ['plain'] : ['plain', 'plain', 'plain'];
    const kind = draw(fc.constantFrom<string[]>, ...plain, 'moved', 'added');
    const storedAt = kind === 'moved' ? anywhere() : mark.minute;
    if (kind !== 'added')
      recorded.push(recordedEntry(id, mark.entryType, instantOf(storedAt), { jobId: mark.jobId }));
    if (kind !== 'plain')
      applications.push(correctionOf(`correction-${index}`, kind === 'moved' ? [id] : [], [mark]));
  });
  if (draw(fc.boolean)) {
    const entryType = draw(fc.constantFrom<TimeEntryType[]>, 'clock_in', 'break_end', 'clock_out');
    recorded.push(recordedEntry('deleted', entryType, instantOf(anywhere()), { jobId: null }));
    applications.push(correctionOf('deletion', ['deleted'], []));
  }
  return { recorded, applications };
}

const dayOf = ({ entryType, minute }: Mark) =>
  Math.floor((minute - (entryType === 'clock_out' ? 1 : 0)) / DAY_MINUTES);
const ORDER: readonly TimeEntryType[] = ['break_end', 'clock_out', 'clock_in', 'break_start'];
const inTimeOrder = (marks: readonly Mark[]) =>
  marks.toSorted(
    (left, right) =>
      left.minute - right.minute || ORDER.indexOf(left.entryType) - ORDER.indexOf(right.entryType),
  );

/** The job of every minute of work, and the starts whose work has no end and so counts nothing. */
function readDays(marks: readonly Mark[]) {
  const minutes = new Map<number, string | null>();
  const withoutEnd: number[] = [];
  const inOrder = inTimeOrder(marks);
  inOrder.forEach((mark, index) => {
    if (mark.entryType !== 'clock_in' && mark.entryType !== 'break_end') return;
    const next = inOrder[index + 1];
    const isOnDay = next !== undefined && dayOf(next) === dayOf(mark);
    // The clock-in in the minute of a break's end is the work after that break.
    if (isOnDay && next.entryType === 'clock_in' && next.minute === mark.minute) return;
    if (!isOnDay || next.entryType === 'clock_in') {
      withoutEnd.push(mark.minute);
      return;
    }
    for (let minute = mark.minute; minute < next.minute; minute += 1) minutes.set(minute, mark.jobId);
  });
  return { minutes, withoutEnd };
}

/** Since when work or a break runs at a minute of the day, or null: the last start that nothing ended. */
function runsSince(marks: readonly Mark[], now: number): string | null {
  let since: string | null = null;
  for (const { entryType, minute } of inTimeOrder(marks)) {
    if (minute > now || Math.floor(minute / DAY_MINUTES) !== Math.floor(now / DAY_MINUTES)) continue;
    if (entryType === 'clock_out') since = null;
    // A break starts and ends within work only, and a second start leaves it running.
    else if (
      entryType === 'clock_in' ||
      (since !== null && !(entryType === 'break_start' && since.startsWith('break')))
    )
      since = `${entryType === 'break_start' ? 'break' : 'work'} ${minute}`;
  }
  return since;
}

const marksOf = (entries: readonly TimeEntry[]): Mark[] =>
  entries.map((entry) => ({
    entryType: entry.entryType,
    minute: minuteOf(entry),
    jobId: entry.jobId ?? null,
  }));

const billedMinutes = (entries: readonly TimeEntry[]) =>
  JOBS.map((job) =>
    approvedTimeOfJob(job, [...entries], NOW).reduce(
      (sum, { thousandths }) => sum + Math.round(thousandths * 0.06),
      0,
    ),
  );

describe('Deleting one block', () => {
  test('takes its own minutes and leaves every other minute on its job', () => {
    const reached = new Map<string, number>();
    const reach = (shape: string) => reached.set(shape, (reached.get(shape) ?? 0) + 1);
    fc.assert(
      fc.property(fc.gen(), (draw) => {
        const marks = [...drawDay(draw, 0), ...drawDay(draw, 1)];
        const { recorded, applications } = drawRecorded(draw, marks);
        const time = enteredTimeThatCounts({ organizationId: 'org', userId: 'person' }, [
          { window: { fromMs: 0, toMs: 0 }, stamped: [], applications },
        ]);
        const counted = time.counted(recorded);
        const before = readDays(marks);
        const now = draw(fc.integer, { min: 0, max: 2 * DAY_MINUTES - 1 });
        const recordedIds = new Set(recorded.map(({ id }) => id));

        for (const block of splitIntoBlocks(getEffectiveTimeEntries(counted))) {
          const { startEntry } = block;
          const ownEntries = block.sourceEntries.filter(({ id }) => !id.endsWith('-day-end'));
          // The calendar names every entry of the block, and one that a correction holds is no recorded one.
          if (!ownEntries.every(({ id }) => recordedIds.has(id))) continue;
          const deletion = blockDeletion(startEntry.id, counted);
          if ('error' in deletion) {
            reach(deletion.error);
            // Only a correction keeps a block: at the break end before it.
            expect(deletion.error).toBe('break_in_corrected_time');
            continue;
          }
          for (const { entryType } of deletion.changes) reach(entryType);
          const kept = time.counted(keptEntries(recorded, deletion));
          expect(keepsOtherWork(deletion, startEntry.id, { recorded: counted, kept })).toBe(true);

          // Work that stopped in a break ends where that break starts.
          const [from, until] = [
            minuteOf(startEntry),
            minuteOf(block.endEntry ?? ownEntries.at(-1) ?? startEntry),
          ];
          const isOwn = (minute: number) => minute >= from && minute < until;
          const after = readDays(marksOf(kept));
          expect([...after.minutes]).toEqual([...before.minutes].filter(([minute]) => !isOwn(minute)));
          expect(after.withoutEnd.filter((minute) => !before.withoutEnd.includes(minute))).toEqual([]);

          // The same deletion while the day still goes on starts no clock again.
          const [ranSince, runs] = [runsSince(marks, now), runsSince(marksOf(kept), now)];
          const clock = brokenClock({ recorded: counted, kept }, new Date(instantOf(now)));
          expect(clock !== null).toBe(runs !== null && runs !== ranSince);
          if (clock) reach('clock');
          else if (runs) reach('clock goes on');

          const own = [...before.minutes].filter(([minute]) => isOwn(minute));
          expect(billedMinutes(kept)).toEqual(
            billedMinutes(counted).map(
              (minutes, index) => minutes - own.filter(([, job]) => job === JOBS[index]).length,
            ),
          );
          reach('deleted');
          if (applications.length > 0) reach('deleted beside a correction');
        }
      }),
    );
    // No way to delete a block stays untested, however the draws fall.
    const shapes = [
      'deleted',
      'deleted beside a correction',
      'clock_in',
      'clock_out',
      'break_in_corrected_time',
      'clock',
      'clock goes on',
    ];
    expect(shapes.filter((shape) => !reached.has(shape))).toEqual([]);
  });
});
