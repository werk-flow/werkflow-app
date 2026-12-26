// „Vorgemerkte Zeit“ while corrections and entries by hand wait (werk-flow/werkflow-planning#1351, #1367),
// over the real submission, approval and week. Prints as JSON for each case what the overview says and
// what the approval of everything that waits then changes.
import assert from 'node:assert/strict';
import { ORGANIZATION_A } from './action-boundary-world';
import {
  approveTogether,
  as,
  boundary,
  clock,
  correct,
  goTo,
  minutes,
  onTheWeb,
  readClock,
  recordEntry,
  rowsOf,
  startCase,
  text,
  workerId,
  type Submission,
} from './running-time-correction-world';

const { getProvisionalTimeSummary } = await import('@/lib/time-corrections/read-actions');

type Part = [time: string, kind: Parameters<typeof clock>[2]];

async function shift(end: string | null, ...parts: Part[]): Promise<void> {
  for (const [index, [time, kind]] of parts.entries()) await clock(time, index ? 'switch' : 'start', kind);
  if (end) await clock(end, 'end');
}

/** Work 08:00 to 09:00, a break until 09:15, and work until 10:00. */
const morning = () => shift('10:00', ['08:00', 'work'], ['09:00', 'break'], ['09:15', 'work']);

/** A correction of the shift's activity at this place. */
const change = (
  index: number,
  kind: Submission['kind'],
  ...proposedFacts: Submission['proposedFacts']
): Submission => ({
  kind,
  source: { kind: 'canonical_segment', id: text(rowsOf('time_segments')[index]?.id) },
  proposedFacts,
});
const start = (index: number, time: string, type: 'clock_in' | 'break_start' | 'break_end' = 'clock_in') =>
  change(index, 'edit', boundary(type, time));
const toWork = () => change(1, 'reclassify', boundary('break_start', '09:00', { activityKind: 'work' }));

async function summary() {
  as('employee');
  const result = await getProvisionalTimeSummary({ organizationId: ORGANIZATION_A, userId: workerId });
  assert.ok(result.success, JSON.stringify(result));
  return result;
}

/** What the overview says of the corrections, and what their approval changes in every reader. */
async function filed(play: () => Promise<void>, corrections: () => Submission[], readAt = '17:00') {
  startCase();
  await play();
  goTo(readAt);
  for (const correction of corrections()) {
    as('employee');
    assert.equal(await onTheWeb(correction), 'accepted');
  }
  const [before, shown] = [await minutes(), (await readClock()).shows.presence];
  const waiting = await summary();
  assert.equal(await approveTogether(), 'approved');
  const after = await minutes();
  assert.equal((await summary()).count, 0);
  return {
    preview: waiting.proposedMinutes - waiting.beforeMinutes,
    count: waiting.count,
    week: after.week.work - before.week.work,
    zeitkonto: after.zeitkonto.work - before.zeitkonto.work,
    clock: (await readClock()).shows.presence - shown,
  };
}

const corrections = {
  'the first work starts later': await filed(morning, () => [start(0, '08:30')]),
  'the first work becomes a break': await filed(morning, () => [
    change(0, 'reclassify', boundary('clock_in', '08:00', { activityKind: 'break' })),
  ]),
  'the break starts earlier': await filed(morning, () => [start(1, '08:45', 'break_start')]),
  'the last work starts later': await filed(morning, () => [start(2, '09:30', 'break_end')]),
  'the first of two jobs starts later': await filed(
    () => shift('10:00', ['08:00', 'work on the job'], ['09:00', 'work']),
    () => [start(0, '08:30')],
  ),
  'the work after a break that became work starts later': await filed(
    async () => {
      await morning();
      await correct('10:30', toWork());
    },
    () => [start(2, '09:30', 'break_end')],
  ),
  'two corrections of one shift wait together': await filed(morning, () => [
    start(0, '08:30'),
    start(1, '08:45', 'break_start'),
  ]),
  'the work that still runs starts earlier': await filed(
    () => shift(null, ['08:00', 'work']),
    () => [start(0, '07:30')],
    '10:00',
  ),
  'the work that still runs becomes a break': await filed(
    () => shift(null, ['08:00', 'work']),
    () => [change(0, 'reclassify', boundary('clock_in', '08:00', { activityKind: 'break' }))],
    '10:00',
  ),
};

/** What the overview says of entries by hand that wait beside accepted time. */
async function byHand(play: () => Promise<void> | void) {
  startCase();
  await play();
  goTo('60:00');
  const { beforeMinutes, proposedMinutes, submissionCount, days } = await summary();
  return { preview: proposedMinutes - beforeMinutes, submissionCount, days };
}

const entries = {
  'starts without an end on both sides of an accepted night': await byHand(async () => {
    await shift('50:00', ['46:00', 'work']);
    recordEntry('08:00', { type: 'clock_in', status: 'pending' });
    recordEntry('56:00', { type: 'clock_in', status: 'pending' });
  }),
  'the start of a night whose end is accepted': await byHand(() => {
    recordEntry('22:00', { type: 'clock_in', status: 'pending' });
    recordEntry('26:00', { type: 'clock_out', status: 'approved' });
  }),
  'the end of a night whose start is accepted': await byHand(() => {
    recordEntry('22:00', { type: 'clock_in', status: 'approved' });
    recordEntry('26:00', { type: 'clock_out', status: 'pending' });
  }),
};

process.stdout.write(JSON.stringify({ corrections, entries }));
