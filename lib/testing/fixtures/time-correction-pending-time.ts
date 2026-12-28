// „Vorgemerkte Zeit“ while corrections and entries by hand wait (werk-flow/werkflow-planning#1351, #1367),
// over the real submission, approval and week. Prints as JSON for each case what the overview says and
// what the approval of everything that waits then changes.
import assert from 'node:assert/strict';
import type { TimeTravelRoute } from '@werkflow/contracts/time-activity';
import { ORGANIZATION_A } from './action-boundary-world';
import {
  adminId,
  approveTogether,
  as,
  at,
  boundary,
  clock,
  correct,
  goTo,
  minutes,
  newId,
  onTheWeb,
  readClock,
  recordEntry,
  rowsOf,
  startCase,
  text,
  workerId,
  workerRecordId,
  type Submission,
} from './running-time-correction-world';

const { getProvisionalTimeSummary } = await import('@/lib/time-corrections/read-actions');

type Part = [time: string, kind: Parameters<typeof clock>[2]];

const trip = (travelRoute: TimeTravelRoute): Part[1] => ({
  kind: 'travel',
  allocationKind: 'unallocated',
  jobId: null,
  travelRoute,
  travelRole: 'driver',
});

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
  // The week and the clock keep the seconds of an entry; only the Zeitkonto stores whole minutes.
  return {
    preview: waiting.proposedMinutes - waiting.beforeMinutes,
    count: waiting.count,
    week: Math.round(after.week.work - before.week.work),
    zeitkonto: after.zeitkonto.work - before.zeitkonto.work,
    clock: Math.round((await readClock()).shows.presence - shown),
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
  // The Zeitkonto rounds each day on its own: 60 minutes on both, not 121 together.
  'one of two shifts with odd seconds is deleted': await filed(
    async () => {
      await shift('09:00:20', ['08:00', 'work']);
      await shift('33:00:20', ['32:00', 'work']);
    },
    () => [change(0, 'delete')],
    '40:00',
  ),
  // It also rounds each kind of trip on its own: 30 minutes on both, not 61 together.
  'one of two trips with odd seconds is deleted': await filed(
    () =>
      shift(
        '15:30:20',
        ['08:00', trip('company_to_site')],
        ['08:30:20', 'work'],
        ['15:00', trip('site_to_company')],
      ),
    () => [change(2, 'delete')],
  ),
};

/** What the overview says of entries by hand that wait beside accepted time, and what the Zeitkonto counts. */
async function byHand(play: () => Promise<void> | void, nightWork?: number) {
  startCase();
  await play();
  goTo('68:00');
  const { beforeMinutes, proposedMinutes, submissionCount, days } = await summary();
  const before = await minutes('72:00');
  for (const entry of rowsOf('time_entries')) entry.status = 'approved';
  const after = await minutes('72:00');
  assert.deepEqual([beforeMinutes, proposedMinutes], [before.zeitkonto.work, after.zeitkonto.work]);
  assert.equal(after.week.work, proposedMinutes);
  if (nightWork !== undefined) {
    assert.deepEqual([before.week.work, beforeMinutes, proposedMinutes], [nightWork, nightWork, nightWork]);
    assert.ok(after.blockedBy.includes('missing_clock'));
  }
  return { preview: proposedMinutes - beforeMinutes, submissionCount, days };
}

/** An approved correction of a start, filed on this employee record of the person. */
function correctedStart(from: string, of: Submission['source'], employeeRecordId: string) {
  const requestId = newId();
  const common = { organization_id: ORGANIZATION_A, request_id: requestId, revision: 1 };
  const snapshot = {
    schemaVersion: 1,
    facts: [
      {
        ...boundary('clock_in', from),
        userId: workerId,
        employeeRecordId,
        jobId: null,
        isManual: true,
      },
    ],
  };
  rowsOf('time_correction_applications').push({
    ...common,
    id: newId(),
    applied_by: adminId,
    applied_at: at('10:00'),
    source_fingerprint: 'fingerprint',
    before_snapshot: snapshot,
    applied_snapshot: snapshot,
  });
  rowsOf('time_correction_request_sources').push({
    ...common,
    ordinal: 0,
    source_kind: of?.kind,
    source_version: 'version',
    time_segment_id: null,
    time_entry_id: of?.id,
    correction_application_id: null,
  });
}

const firstEntry = () => ({ kind: 'legacy_entry' as const, id: text(rowsOf('time_entries')[0]?.id) });

function handOver(time: string) {
  recordEntry(time, { type: 'clock_out', status: 'approved' });
  const end = rowsOf('time_entries').at(-1);
  assert.ok(end);
  end.operation_id = newId();
}

// The deletion waits when the clock supplies the end. On one day the new end prevents approval.
async function deleteStart(startTime: string) {
  startCase();
  await shift('34:00', ['32:00', 'work']);
  recordEntry(startTime, { type: 'clock_in', status: 'approved' });
  goTo('40:00');
  as('employee');
  const submission = { kind: 'delete' as const, source: firstEntry(), proposedFacts: [] };
  assert.equal(await onTheWeb(submission), 'accepted');
  handOver('32:00');
  const before = await minutes();
  const waiting = await summary();
  const approval = await approveTogether();
  const after = await minutes();
  assert.equal(before.week.work, before.zeitkonto.work);
  assert.equal(after.week.work, after.zeitkonto.work);
  return {
    preview: [waiting.beforeMinutes, waiting.proposedMinutes],
    approval,
    work: [before.week.work, after.week.work],
    blocked: after.blockedBy,
  };
}

const entries = {
  'the end two days later lies outside the preview': await byHand(() => {
    recordEntry('22:00', { type: 'clock_in', status: 'pending' });
    recordEntry('50:00', { type: 'clock_out', status: 'approved' });
  }, 0),
  'the clock ended older time the next day': await byHand(() => {
    recordEntry('22:00', { type: 'clock_in', status: 'pending' });
    handOver('26:00');
  }, 0),
  'a live session lies between an older start and the next day’s end': await byHand(async () => {
    await shift('30:00', ['28:00', 'work']);
    recordEntry('22:00', { type: 'clock_in', status: 'pending' });
    recordEntry('36:00', { type: 'clock_out', status: 'approved' });
  }, 120),
  // The correction still replaces the start of 08:00, and its own start counts for nobody.
  'a start by hand beside a correction of an earlier employee record': await byHand(() => {
    recordEntry('08:00', { type: 'clock_in', status: 'approved' });
    correctedStart('07:00', firstEntry(), newId());
    recordEntry('10:00', { type: 'clock_out', status: 'approved' });
    recordEntry('08:30', { type: 'clock_in', status: 'pending' });
  }),
  // The office still decides the last entries of a person who left.
  'an end by hand of a person whose access ended, after a corrected start': await byHand(() => {
    recordEntry('08:00', { type: 'clock_in', status: 'approved' });
    correctedStart('07:00', firstEntry(), workerRecordId);
    recordEntry('10:00', { type: 'clock_out', status: 'pending' });
    const record = rowsOf('employee_records').find(({ id }) => id === workerRecordId);
    assert.ok(record);
    record.personnel_access_lifecycles = [{ state: 'ended', scheduled_state: null, scheduled_for: null }];
  }),
  'the start of a night whose end is accepted': await byHand(() => {
    recordEntry('22:00', { type: 'clock_in', status: 'pending' });
    recordEntry('26:00', { type: 'clock_out', status: 'approved' });
  }, 0),
  'the end of a night whose start is accepted': await byHand(() => {
    recordEntry('22:00', { type: 'clock_in', status: 'approved' });
    recordEntry('26:00', { type: 'clock_out', status: 'pending' });
  }, 0),
};

/** Friday's start waits for approval. Moving its end must leave Wednesday's start unpaired. */
async function fridayEnd(hour: string) {
  startCase();
  recordEntry('20:00', { type: 'clock_in', status: 'approved' });
  recordEntry('60:00', { type: 'clock_in', status: 'pending' });
  recordEntry(hour, { type: 'clock_out', status: 'approved' });
  goTo('68:00');
  const { beforeMinutes, proposedMinutes } = await summary();
  const throughThursday = await minutes();
  assert.deepEqual([throughThursday.zeitkonto.work, throughThursday.blockedBy], [0, ['missing_clock']]);
  const before = await minutes('72:00');
  return {
    preview: [beforeMinutes, proposedMinutes],
    week: before.week.work,
    zeitkonto: before.zeitkonto.work,
    blocked: before.blockedBy,
  };
}

// Wednesday's submission reads through Thursday. The correction moved Wednesday's work to Friday.
startCase();
await shift('09:00', ['08:00', 'work']);
await correct('65:00', change(0, 'edit', boundary('clock_in', '48:00'), boundary('clock_out', '49:00')));
recordEntry('47:00', { type: 'clock_in', status: 'approved' });
recordEntry('48:00', { type: 'clock_out', status: 'approved' });
recordEntry('10:00', { type: 'clock_in', status: 'pending' });
recordEntry('12:00', { type: 'clock_out', status: 'pending' });
const { beforeMinutes, proposedMinutes } = await summary();
assert.deepEqual(
  [beforeMinutes, proposedMinutes],
  [60, 180],
  'both sums keep the hour ending at midnight and exclude the hour moved outside the window',
);

const friday = [await fridayEnd('64:00'), await fridayEnd('65:00')];
const handOvers = {
  overnight: await deleteStart('23:00'),
  sameDay: await deleteStart('31:00'),
};
process.stdout.write(JSON.stringify({ corrections, entries, handOvers, friday }));
