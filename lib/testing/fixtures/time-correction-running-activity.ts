// A Zeitkorrektur of an activity that still runs, approved before the clock-out
// (werk-flow/werkflow-planning#1178), in the world of `running-time-correction-world.ts`. Prints the
// minutes of every case, the running clock just before each clock-out
// (werk-flow/werkflow-planning#1189) and the answer to every refused correction as JSON.
import assert from 'node:assert/strict';
import {
  adminRecordId,
  approveLatest,
  approveRequest,
  as,
  boundary,
  clock,
  clockOuts,
  correct,
  correctListed,
  correctRunning,
  factsOf,
  fileRequest,
  goTo,
  jobId,
  minutes,
  onThePhone,
  onTheWeb,
  openRow,
  rowsOf,
  runningSource,
  startCase,
  startEarlier,
  text,
  weekEntries,
  workerId,
  workerRecordId,
  type Row,
  type Submission,
} from './running-time-correction-world';

/** The request for a deletion of the running activity, as it was stored before this rule. */
function fileDeletionOfRunning(facts?: Row[]): Row {
  const running = openRow('time_segments');
  const start = { entryType: 'clock_in', timestamp: running?.started_at, factId: 'start' };
  const person = { employeeRecordId: workerRecordId, userId: workerId };
  return fileRequest({
    p_subject_employee_record_id: workerRecordId,
    p_kind: 'delete',
    p_before_snapshot: {
      schemaVersion: 1,
      facts: facts ?? [{ ...start, ...person, jobId: null, activityKind: 'work', isManual: false }],
    },
    p_proposed_snapshot: { schemaVersion: 1, facts: [] },
    p_source_fingerprint: 'stored',
    p_sources: [{ kind: 'canonical_segment', id: running?.id, version: running?.updated_at }],
  });
}

/** A split of work into two parts that adjoin. */
const splitAt = (from: string, middle: string, until: string, second: { jobId?: string } = {}) => ({
  kind: 'split' as const,
  proposedFacts: [
    boundary('clock_in', from, { activityKind: 'work' }),
    boundary('clock_out', middle, { activityKind: 'work' }),
    boundary('clock_in', middle, { activityKind: 'work', ...second }),
    boundary('clock_out', until, { activityKind: 'work', ...second }),
  ],
});
const removal = { kind: 'delete' as const, proposedFacts: [] };
const startAt = (time: string) => ({ kind: 'edit' as const, proposedFacts: [boundary('clock_in', time)] });
const endAt = (time: string) => ({ kind: 'edit' as const, proposedFacts: [boundary('clock_out', time)] });

const cases: Record<string, () => Promise<void>> = {
  'an earlier start': async () => {
    await startEarlier('08:00', '10:00', '07:30');
    await clock('15:21', 'end');
  },
  'an earlier start, filed on the phone': async () => {
    await startEarlier('08:00', '10:00', '07:30', onThePhone);
    await clock('15:21', 'end');
  },
  'an earlier end of the break before': async () => {
    await clock('08:00', 'start', 'work');
    await clock('12:00', 'switch', 'break');
    await clock('12:30', 'switch', 'work');
    await correctRunning('13:00', { entryType: 'break_end', to: '12:15' });
    await clock('15:21', 'end');
  },
  'an earlier start, corrected twice': async () => {
    await startEarlier('08:00', '10:00', '07:30');
    assert.equal(
      await correctListed('11:00', { entryType: 'clock_in', at: '07:30' }, startAt('07:15')),
      'approved',
    );
    await clock('15:21', 'end');
  },
  'an earlier start, and then no such work at all': async () => {
    await startEarlier('08:00', '10:00', '07:30');
    await clock('15:21', 'end');
    assert.equal(await correctListed('16:00', { entryType: 'clock_out', at: '15:21' }, removal), 'approved');
  },
  'an earlier start, and then the end': async () => {
    await startEarlier('08:00', '10:00', '07:30');
    await clock('15:21', 'end');
    assert.equal(
      await correctListed('16:00', { entryType: 'clock_out', at: '15:21' }, endAt('15:51')),
      'approved',
    );
  },
  'a second correction filed before the clock-out and approved after it': async () => {
    await startEarlier('08:00', '10:00', '07:30');
    const applied = rowsOf('time_correction_applications').at(-1);
    as('employee');
    const factId = text(factsOf(applied?.applied_snapshot)[0]?.factId);
    const source = { kind: 'correction_application' as const, id: text(applied?.id), factId };
    assert.equal(await onTheWeb({ ...startAt('07:15'), source }), 'accepted');
    await clock('15:21', 'end');
    assert.equal(await approveLatest(), 'approved');
  },
  'an earlier start, then breaks and work again': async () => {
    await startEarlier('08:00', '10:00', '07:30');
    await clock('12:00', 'switch', 'break');
    await clock('12:30', 'switch', 'work');
    await clock('15:21', 'end');
  },
  'a running break that ends the shift': async () => {
    await clock('08:00', 'start', 'work');
    await clock('12:00', 'switch', 'break');
    await correctRunning('12:20', { entryType: 'break_start', to: '11:50' });
    await clock('12:30', 'end');
  },
  'an earlier start before midnight': async () => {
    await startEarlier('20:00', '22:00', '19:30');
    await clock('28:00', 'end');
  },
  'an earlier start, corrected after midnight': async () => {
    await startEarlier('20:00', '26:00', '19:30');
    await clock('28:00', 'end');
  },
  'an earlier start before midnight, and then no work that evening': async () => {
    await startEarlier('20:00', '22:00', '19:30');
    assert.equal(await correctListed('25:00', { entryType: 'clock_in', at: '19:30' }, removal), 'approved');
    await clock('28:00', 'end');
  },
  'an earlier start before midnight, and then an earlier end that evening': async () => {
    await startEarlier('20:00', '22:00', '19:30');
    assert.equal(
      await correctListed('25:00', { entryType: 'clock_out', at: '24:00' }, endAt('23:00')),
      'approved',
    );
    await clock('28:00', 'end');
  },
  'an earlier start before midnight, and then the end': async () => {
    await startEarlier('20:00', '22:00', '19:30');
    await clock('28:00', 'end');
    assert.equal(
      await correctListed('29:00', { entryType: 'clock_out', at: '28:00' }, endAt('28:30')),
      'approved',
    );
  },
  'an earlier start before midnight, and then that evening split between two jobs': async () => {
    await startEarlier('20:00', '22:00', '19:30');
    const split = splitAt('19:30', '21:00', '24:00', { jobId });
    assert.equal(await correctListed('25:00', { entryType: 'clock_in', at: '19:30' }, split), 'approved');
    await clock('28:00', 'end');
  },
  'an earlier start, and then no work before the last job': async () => {
    await startEarlier('08:00', '08:30', '07:30');
    await clock('09:00', 'switch', 'work on the job');
    await clock('10:00', 'switch', 'work');
    assert.equal(await correctListed('11:00', { entryType: 'clock_out', at: '10:00' }, removal), 'approved');
    await clock('12:00', 'end');
  },
  'work that was a break': async () => {
    await clock('08:00', 'start', 'work');
    await clock('12:00', 'switch', 'work on the job');
    await correct('12:10', {
      kind: 'reclassify',
      source: runningSource(),
      proposedFacts: [boundary('clock_in', '12:00', { activityKind: 'break' })],
    });
    await clock('12:30', 'switch', 'work');
    await clock('15:21', 'end');
  },
  'work before midnight that was a break': async () => {
    await clock('20:00', 'start', 'work');
    await clock('23:30', 'switch', 'work on the job');
    await correct('23:40', {
      kind: 'reclassify',
      source: runningSource(),
      proposedFacts: [boundary('clock_in', '23:30', { activityKind: 'break' })],
    });
    await clock('25:00', 'end');
  },
  'a corrected start on both days': async () => {
    await startEarlier('08:00', '10:00', '07:30');
    await clock('15:21', 'end');
    await startEarlier('32:00', '34:00', '31:30');
    await clock('36:00', 'end');
  },
  'work deleted while it ran, before this rule, and a corrected start on the next day': async () => {
    await clock('07:00', 'start', 'work');
    await clock('07:30', 'switch', 'break');
    await clock('08:00', 'switch', 'work');
    approveRequest({ p_request_id: fileDeletionOfRunning().requestId });
    await clock('15:21', 'end');
    await startEarlier('32:00', '34:00', '31:30');
    await clock('36:00', 'end');
  },
  'a start alone, added, and a corrected start on the next day': async () => {
    await clock('08:00', 'start', 'work');
    await clock('10:00', 'end');
    await correct('11:00', {
      kind: 'missed_clock',
      source: null,
      proposedFacts: [boundary('clock_in', '10:30', { activityKind: 'work' })],
    });
    await startEarlier('32:00', '34:00', '31:30');
    await clock('36:00', 'end');
  },
};

const counts: Record<string, unknown> = {};
const running: Record<string, typeof clockOuts> = {};
for (const [name, play] of Object.entries(cases)) {
  startCase();
  await play();
  running[name] = clockOuts;
  counts[name] = await minutes();
}

// Work made a break before midnight stays one after it, in a view that starts on the next day.
startCase();
await clock('20:00', 'start', 'work');
await clock('23:00', 'switch', 'work on the job');
await correct('23:10', {
  kind: 'reclassify',
  source: runningSource(),
  proposedFacts: [boundary('clock_in', '23:00', { activityKind: 'break' })],
});
await clock('25:00', 'end');
const nextDay = (await weekEntries('24:00')).map(({ entryType, activityKind }) => [entryType, activityKind]);

/** Corrections of work that runs since 08:00, after a break from 07:30. */
const stopping: Record<string, () => Submission> = {
  'a deletion': () => ({ ...removal, source: runningSource() }),
  'a split': () => ({ ...splitAt('08:00', '09:00', '09:50'), source: runningSource() }),
  'another person': () => ({
    kind: 'reassign',
    source: runningSource(),
    proposedFacts: [boundary('clock_in', '08:00', { employeeRecordId: adminRecordId })],
  }),
  'a start before the work before it': () => ({
    kind: 'edit',
    source: runningSource(),
    proposedFacts: [boundary('break_end', '06:50')],
  }),
};
async function workAfterBreak(): Promise<void> {
  startCase();
  await clock('07:00', 'start', 'work');
  await clock('07:30', 'switch', 'break');
  await clock('08:00', 'switch', 'work');
  goTo('10:00');
}
const refusals: Record<string, unknown> = {};
for (const [name, submission] of Object.entries(stopping)) {
  await workAfterBreak();
  // Only the office moves time to another person.
  as(name === 'another person' ? 'admin' : 'employee');
  const web = await onTheWeb(submission());
  const phone = name === 'another person' ? undefined : await onThePhone(submission());
  assert.equal(rowsOf('time_correction_requests').length, 0, `${name} stores no request`);
  refusals[name] = { web, ...(phone === undefined ? {} : { phone }) };
}

// A deletion in the same millisecond as the start, or by a server whose clock is behind the database's.
startCase();
await clock('08:00', 'start', 'work');
as('employee');
const removalNow: Submission = { ...removal, source: runningSource() };
refusals['a deletion of work that starts now'] = {
  web: await onTheWeb(removalNow),
  phone: await onThePhone(removalNow),
};

// A start moved over midnight is refused at any time: in that same millisecond too, and of work that
// starts at midnight itself, whose start looks like a continuation.
for (const [name, start, filedAt] of [
  ['a start over midnight of work that starts now', '24:05', '24:05'],
  ['a start before the midnight it was recorded at', '24:00', '24:15'],
] as const) {
  startCase();
  await clock(start, 'start', 'work');
  if (filedAt !== start) goTo(filedAt);
  as('employee');
  const overMidnight: Submission = { ...startAt('23:55'), source: runningSource() };
  refusals[name] = { web: await onTheWeb(overMidnight), phone: await onThePhone(overMidnight) };
}

// A deletion stored without any time, as that instant once allowed.
startCase();
await clock('08:00', 'start', 'work');
fileDeletionOfRunning([]);
goTo('09:00');
refusals['a stored deletion without a time'] = { approval: await approveLatest() };

// A deletion filed before this rule: the office cannot approve it while the work runs.
await workAfterBreak();
fileDeletionOfRunning();
refusals['a stored deletion'] = { approval: await approveLatest() };

process.stdout.write(JSON.stringify({ counts, running, nextDay, refusals }));
