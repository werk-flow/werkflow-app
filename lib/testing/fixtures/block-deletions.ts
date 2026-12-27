// One block of the calendar deleted on eleven kinds of days (werk-flow/werkflow-planning#1354), through
// the real action. Every block of a day is deleted once, on a day of its own. Prints for each day what
// counts before, and after each deletion its answer and what counts then, as JSON.
import assert from 'node:assert/strict';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import { isUuid } from '@/lib/validation/uuid';
import { correct, countedNow, enter, move, remove, work } from './entered-day-world';
import {
  boundary,
  clock,
  goTo,
  jobId as jobA,
  minutes,
  otherJobId as jobB,
  startCase,
  weekEntries,
} from './running-time-correction-world';

/** Work on job A, a break from 12:00, and work on job B from its end on: one break end holds both blocks. */
const sharedBreakEnd = (): string => {
  enter('clock_in', '08:00', jobA);
  enter('break_start', '12:00');
  enter('break_end', '12:30', jobB);
  return enter('clock_out', '16:00');
};
/** A break within job A, and work on job B that starts at its own clock-in. */
const breakThenOtherJob = (clockIn: string) => {
  enter('clock_in', '08:00', jobA);
  enter('break_start', '12:00');
  enter('break_end', '12:30', jobA);
  work(clockIn, '16:00', jobB);
};

const days: Record<string, () => unknown> = {
  'a break end that starts the next job': sharedBreakEnd,
  'a start without an end before other work': () => {
    enter('clock_in', '08:00', jobA);
    work('12:00', '16:00', jobB);
  },
  'three blocks that share their break ends': () => {
    enter('clock_in', '08:00', jobA);
    enter('break_start', '12:00');
    enter('break_end', '12:30', jobB);
    enter('break_start', '15:00');
    enter('break_end', '15:30', jobA);
    enter('clock_out', '17:00');
  },
  'work after a break without an end': () => breakThenOtherJob('13:00'),
  "a clock-in in the minute of the break's end": () => breakThenOtherJob('12:30'),
  'a corrected end': () => move(sharedBreakEnd(), 'clock_out', '15:00'),
  'work past midnight': () => work('20:00', '26:00', jobA),
  'clocked work beside the blocks': async () => {
    await clock('17:00', 'start', 'work');
    await clock('18:00', 'end');
    sharedBreakEnd();
  },
  'an end that a correction added': async () => {
    enter('clock_in', '08:00', jobA);
    enter('break_start', '12:00');
    enter('break_end', '12:30', jobB);
    await correct(null, {
      kind: 'missed_clock',
      proposedFacts: [boundary('clock_out', '16:00', { activityKind: 'work', jobId: jobB })],
    });
  },
  'running work': () => {
    goTo('14:00');
    enter('clock_in', '08:00', jobA);
  },
  'a break without an end before other work': () => {
    enter('clock_in', '08:00', jobA);
    enter('break_start', '12:00');
    work('12:30', '16:00', jobB);
  },
};

/** What counts, in short: work and break of the week and of the Zeitkonto, each job's hours, and what blocks the month. */
async function summary(): Promise<unknown[]> {
  const {
    week,
    zeitkonto,
    billed: { [jobA]: ofA, [jobB]: ofB },
  } = await countedNow();
  assert.ok(ofA && ofB);
  const { blockedBy } = await minutes();
  const times = [week, zeitkonto].map((time) => `${time.work}+${time.break}`);
  return [...times, `A ${ofA.work / 1000}`, `B ${ofB.work / 1000}`, ...blockedBy];
}

/** Enters the day anew and answers its blocks, each as the recorded entries the details name. */
async function blocksOf(enterDay: () => unknown): Promise<string[][]> {
  startCase();
  goTo('42:00');
  await enterDay();
  return calculateCalendarWorkBlocks(await weekEntries())
    .filter(({ sourceEntries }) => sourceEntries.every(({ canonicalSegmentId }) => !canonicalSegmentId))
    .map(({ sourceEntries }) => sourceEntries.map(({ id }) => id).filter(isUuid));
}

const results: Record<string, unknown> = {};
for (const [name, enterDay] of Object.entries(days)) {
  const blocks = await blocksOf(enterDay);
  const before = await summary();
  const deleted: unknown[] = [];
  for (const index of blocks.keys()) {
    const ids = (await blocksOf(enterDay))[index];
    assert.ok(ids);
    deleted.push([await remove(ids), ...(await summary())]);
  }
  results[name] = { before, deleted };
}
console.info(JSON.stringify(results));
