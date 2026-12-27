import assert from 'node:assert/strict';
import { entryCorrectionSource } from '@/lib/time-corrections/entry-source';
import { calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { ORGANIZATION_A } from './action-boundary-world';
import {
  as,
  at,
  boundary,
  clock,
  correct,
  correctRunning,
  endAt,
  fileRequest,
  goTo,
  newId,
  onTheWeb,
  recordEntry,
  rowsOf,
  runningSource,
  startAt,
  text,
  weekEntries,
  world,
} from './running-time-correction-world';

const { getTimeCorrectionRequests } = await import('@/lib/time-corrections/read-actions');
const list = () => {
  as('admin');
  return getTimeCorrectionRequests(ORGANIZATION_A, 'approvals');
};

const scenario = process.argv[2];
const work = { activityKind: 'work', jobId: null } as const;

if (scenario === 'overnight') {
  await clock('20:00', 'start', 'work');
  await correctRunning('21:00', { entryType: 'clock_in', to: '19:30' });
  await clock('26:00', 'switch', 'break');
  goTo('26:15');
  const [start] = await weekEntries();
  assert.ok(start);
  assert.equal(start.timestamp, at('19:30'));
  const source = entryCorrectionSource(start);
  assert.ok(source);
  assert.equal(await onTheWeb({ source, ...startAt('19:45') }), 'accepted');
} else {
  await clock('08:00', 'start', 'work');
  const source = runningSource();
  if (scenario !== 'running') {
    await clock('12:00', 'switch', 'break');
    const pause = runningSource();
    await clock('12:30', 'switch', 'work');
    const afternoon = runningSource();
    await clock('16:00', 'end');
    if (scenario === 'moved') {
      await correct('17:00', {
        kind: 'edit',
        source: pause,
        proposedFacts: [boundary('break_start', '12:15')],
      });
    }
    const [morning] = calculateWorkSessions(await weekEntries());
    assert.equal(morning?.clockOut?.timestamp, at(scenario === 'moved' ? '12:15' : '12:00'));
    if (scenario === 'refresh') {
      goTo('17:00');
      assert.equal(await onTheWeb({ source: afternoon, ...endAt('16:15') }), 'accepted');
      world.failingTables.add('time_correction_request_sources');
      assert.ok((await list()).success, 'complete activities need no source lookup');
      world.failingTables.clear();
    }
  }
  goTo('17:00');
  as('employee');
  const split = [
    boundary('clock_in', '08:00', work),
    boundary('clock_out', '10:00', work),
    boundary('clock_in', '10:00', work),
    boundary('clock_out', '12:00', work),
  ];
  assert.equal(
    await onTheWeb(
      scenario === 'split'
        ? { kind: 'split', source, proposedFacts: split }
        : { source, ...startAt('08:30') },
    ),
    'accepted',
  );
}

if (scenario === 'running') {
  // A second person's earlier break is in the very same read.
  const userId = newId();
  const employeeRecordId = newId();
  rowsOf('employee_records').push({
    ...rowsOf('employee_records')[0],
    id: employeeRecordId,
    user_id: userId,
  });
  rowsOf('organization_members').push({ ...rowsOf('organization_members')[0], id: newId(), user_id: userId });
  recordEntry('07:00', { type: 'clock_in', status: 'approved' });
  recordEntry('11:00', { type: 'break_start', status: 'approved' });
  for (const entry of rowsOf('time_entries')) entry.user_id = userId;
  const snapshot = (time: string) => ({
    schemaVersion: 1,
    facts: [{ ...boundary('clock_in', time, { employeeRecordId }), userId, ...work, isManual: false }],
  });
  fileRequest({
    p_subject_employee_record_id: employeeRecordId,
    p_kind: 'edit',
    p_before_snapshot: snapshot('07:00'),
    p_proposed_snapshot: snapshot('07:15'),
    p_sources: [{ kind: 'legacy_entry', id: text(rowsOf('time_entries')[0]?.id) }],
  });
  const colleague = rowsOf('time_correction_requests').at(-1);
  assert.ok(colleague);
  colleague.subject_user_id = userId;
}

if (scenario === 'refresh') {
  const result = await list();
  assert.ok(result.success);
  const { checkApprovalRefresh } = await import('./correction-card-refresh');
  await checkApprovalRefresh(result.requests);
} else if (scenario === 'failure') {
  for (const table of ['time_correction_request_sources', 'time_segments']) {
    world.failingTables.add(table);
    as('employee');
    assert.ok((await getTimeCorrectionRequests(ORGANIZATION_A)).success, 'no lookup for an unreviewable row');
    assert.deepEqual(await list(), { success: false, error: 'fetch_failed' }, table);
    world.failingTables.clear();
  }
} else {
  world.rpcCalls.length = 0;
  const result = await list();
  assert.ok(result.success);
  const times = result.requests.map(({ activities }) => [
    activities.before.map(({ times }) => times),
    activities.proposed.map(({ times }) => times),
  ]);
  const end = scenario === 'running' ? 'offen' : scenario === 'moved' ? '12:15' : '12:00';
  assert.deepEqual(times.sort(), [
    ...(scenario === 'running' ? [[['07:00–11:00'], ['07:15–11:00']]] : []),
    scenario === 'overnight'
      ? [['19:30–02:00'], ['19:45–02:00']]
      : [[`08:00–${end}`], scenario === 'split' ? ['08:00–10:00', '10:00–12:00'] : [`08:30–${end}`]],
  ]);
  assert.equal(world.rpcCalls.filter(({ name }) => name === 'read_time_correction_applications').length, 1);
}
