// The sign-out ends an open session the way the clock would: a session open
// longer than UNUSUALLY_LONG_SESSION_MS, or one the database already marked
// recovery_required, ends through recover_end so the office reviews it; a
// shorter one ends through a plain end. A day that only an entry holds open gets
// one end, at the revision the sign-out read, and none once somebody else ended
// it. The file spawns itself: module mocks stay in the child.
import assert from 'node:assert/strict';
import { expect, mock, setSystemTime, test } from 'bun:test';
import { createInMemoryAdmin, type InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';

const FIXTURE_FLAG = 'SIGN_OUT_SESSION_END_FIXTURE';
const HOUR_MS = 60 * 60 * 1000;

const user = '20000000-0000-4000-8000-000000000001';
const sessions = {
  thirtyHours: { id: '30000000-0000-4000-8000-000000000001', org: '10000000-0000-4000-8000-000000000001' },
  twoHours: { id: '30000000-0000-4000-8000-000000000002', org: '10000000-0000-4000-8000-000000000002' },
  flagged: { id: '30000000-0000-4000-8000-000000000003', org: '10000000-0000-4000-8000-000000000003' },
};

async function runFixture(): Promise<void> {
  const now = Date.parse('2026-03-04T08:00:00.000Z');
  setSystemTime(now);
  const openSession = (
    session: { id: string; org: string },
    openForMs: number,
    status: 'open' | 'recovery_required',
  ) => ({
    id: session.id,
    organization_id: session.org,
    user_id: user,
    status,
    version: 3,
    started_at: new Date(now - openForMs).toISOString(),
    ended_at: null,
  });
  const tables: InMemoryTables = {
    time_entries: [
      {
        user_id: user,
        organization_id: '10000000-0000-4000-8000-000000000004',
        entry_type: 'break_end',
        timestamp: '2026-03-03T23:00:00.000Z',
        status: 'approved',
      },
    ],
    time_sessions: [
      openSession(sessions.thirtyHours, 30 * HOUR_MS, 'open'),
      openSession(sessions.twoHours, 2 * HOUR_MS, 'open'),
      openSession(sessions.flagged, 2 * HOUR_MS, 'recovery_required'),
    ],
  };
  // Each transition the sign-out sends, answered as the database ends it.
  const transitions: Record<string, unknown>[] = [];
  const endOrder: string[] = [];
  let sessionRefused = false;
  // An empty HTTP 404 on the open sessions: neither rows nor an error.
  let sessionsMissing = false;
  // The end of a day that an entry holds open, saved as the database does. `beforeEnd` runs after the day was read.
  const entryOrg = '10000000-0000-4000-8000-000000000005';
  const timeline = { organization_id: entryOrg, revision: 7 };
  let corrections: Record<string, unknown>[] = [];
  // An empty HTTP 404 on the end itself.
  let endMissing = false;
  const endCalls: Record<string, unknown>[] = [];
  let beforeEnd = (): { code: string; message: string } | void => {};
  const saveEnd = (args: Record<string, unknown>) => {
    endCalls.push(args);
    if (endMissing) return { data: null, error: null };
    const error =
      beforeEnd() ??
      (args.p_timeline_revision === timeline.revision
        ? null
        : { code: 'P0001', message: 'timeline_changed' });
    if (!error) {
      timeline.revision += 1;
      // A list keeps the table's order, and the day is read newest first.
      tables.time_entries?.unshift({
        id: 'end',
        user_id: args.p_actor_id,
        organization_id: args.p_organization_id,
        entry_type: 'clock_out',
        timestamp: args.p_timestamp,
        status: 'approved',
      });
    }
    return { data: error ? null : 'end', error };
  };
  const createAdmin = () => ({
    ...createInMemoryAdmin(tables),
    from: (table: string) => {
      const query = createInMemoryAdmin(tables).from(table);
      if (table === 'time_sessions' && sessionsMissing)
        query.then = (onFulfilled, onRejected) =>
          Promise.resolve({ data: null, error: null, count: null }).then(onFulfilled, onRejected);
      return query;
    },
    // Not async: a set-returning function's answer chains `order` and `range`.
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      if (name === 'read_time_correction_applications')
        return createInMemoryAdmin({ applications: corrections }).from('applications').select('*');
      endOrder.push(name);
      if (name === 'insert_sign_out_clock_out') return Promise.resolve({ ...saveEnd(args), count: null });
      assert.equal(name, 'transition_time_activity');
      transitions.push(args);
      if (sessionRefused)
        return Promise.resolve({
          data: null,
          error: { code: 'P0001', message: 'time_transition_working_other_org' },
          count: null,
        });
      return Promise.resolve({ data: { outcome: 'ended', version: 4 }, error: null, count: null });
    },
  });

  mock.module('server-only', () => ({}));
  mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: createAdmin }));
  const cached = await import('@/lib/data/cached');
  mock.module('@/lib/data/cached', () => ({ ...cached, getAuthenticatedUser: async () => ({ id: user }) }));
  const { clockOutBeforeSignOut } = await import('@/lib/time-tracking/clock-state-actions');

  sessionsMissing = true;
  assert.deepEqual(
    await clockOutBeforeSignOut(),
    { success: false, error: 'fetch_failed' },
    'sessions that did not arrive are never reported as ended',
  );
  assert.equal(transitions.length, 0);
  sessionsMissing = false;

  const result = await clockOutBeforeSignOut();
  assert.ok(result.success, JSON.stringify(result));
  const expected = Object.values(sessions).map(({ org }) => org);
  assert.deepEqual(result.clockedOutOrgIds.sort(), expected.sort());
  assert.equal(transitions.length, expected.length, 'each live session ends exactly once');

  assert.equal(
    tables.time_entries?.length,
    1,
    'sign-out adds no clock-out for live sessions or a break ended at Berlin midnight',
  );

  const sent = (session: { id: string }) =>
    transitions
      .filter((args) => args.p_expected_session_id === session.id)
      .map((args) => ({ action: args.p_action, acknowledgeLong: args.p_acknowledge_long }));
  assert.deepEqual(
    sent(sessions.thirtyHours),
    [{ action: 'recover_end', acknowledgeLong: true }],
    "a session open 30 hours ends with the recovery marker, not as the person's own end",
  );
  assert.deepEqual(
    sent(sessions.twoHours),
    [{ action: 'end', acknowledgeLong: false }],
    "a session open 2 hours ends as the person's own end",
  );
  assert.deepEqual(
    sent(sessions.flagged),
    [{ action: 'recover_end', acknowledgeLong: true }],
    'a session the database marked recovery_required ends through recover_end',
  );

  tables.time_sessions = [];
  tables.time_timeline_revisions = [timeline];
  tables.employee_records = [{ id: 'record', organization_id: entryOrg, user_id: user }];
  const entryAt = (entryType: string, timestamp: string, id = entryType) => ({
    id,
    user_id: user,
    organization_id: entryOrg,
    entry_type: entryType,
    timestamp,
    status: 'approved',
    created_at: timestamp,
  });
  const signOutOfOpenDay = async (
    meanwhile: typeof beforeEnd,
    alsoRecorded: ReturnType<typeof entryAt>[] = [],
  ) => {
    tables.time_entries = [...alsoRecorded, entryAt('clock_in', '2026-03-04T06:00:00.000Z')];
    corrections = [];
    endCalls.length = 0;
    endOrder.length = 0;
    beforeEnd = meanwhile;
    const answer = await clockOutBeforeSignOut();
    const ends = (tables.time_entries ?? []).filter((row) => row.entry_type === 'clock_out');
    return { answer, ends: ends.length, calls: endCalls.length };
  };
  const ended = { success: true, clockedOutOrgIds: [entryOrg] };
  const incomplete = { success: false, error: 'clock_out_incomplete', failedOrgIds: [entryOrg] };

  assert.deepEqual(await signOutOfOpenDay(() => {}), { answer: ended, ends: 1, calls: 1 });
  assert.deepEqual(endCalls[0], {
    p_actor_id: user,
    p_organization_id: entryOrg,
    p_timeline_revision: 7,
    p_timestamp: new Date(now).toISOString(),
  });

  let colleagueSaves = 1;
  assert.deepEqual(
    await signOutOfOpenDay(() => {
      if (colleagueSaves > 0) timeline.revision += 1;
      colleagueSaves -= 1;
    }),
    { answer: ended, ends: 1, calls: 2 },
    "a colleague's save in between costs a second try, not a second end",
  );
  assert.deepEqual(
    await signOutOfOpenDay(() => {
      timeline.revision += 1;
      tables.time_entries?.unshift(entryAt('clock_out', '2026-03-04T07:59:00.000Z'));
    }),
    { answer: { success: true, clockedOutOrgIds: [] }, ends: 1, calls: 1 },
    'a day somebody else ended in between gets no second end, and the sign-out goes on',
  );
  // The office approves the missing end as a correction: the entries themselves stay without one.
  const correctedAt = (entryType: string, timestamp: string) => ({
    factId: entryType,
    employeeRecordId: 'record',
    userId: user,
    entryType,
    timestamp,
    jobId: null,
    activityKind: null,
    isManual: true,
  });
  tables.time_correction_request_sources = [
    {
      organization_id: entryOrg,
      request_id: 'request',
      revision: 1,
      ordinal: 0,
      source_kind: 'legacy_entry',
      time_entry_id: 'clock_in',
      source_version: 1,
    },
  ];
  assert.deepEqual(
    await signOutOfOpenDay(() => {
      timeline.revision += 1;
      corrections = [
        {
          id: 'application',
          request_id: 'request',
          revision: 1,
          applied_at: '2026-03-04T07:59:00.000Z',
          applied_by: user,
          source_fingerprint: 'fingerprint',
          before_snapshot: null,
          applied_snapshot: {
            schemaVersion: 1,
            facts: [
              correctedAt('clock_in', '2026-03-04T06:00:00.000Z'),
              correctedAt('clock_out', '2026-03-04T07:30:00.000Z'),
            ],
          },
        },
      ];
    }),
    { answer: { success: true, clockedOutOrgIds: [] }, ends: 0, calls: 1 },
    'a day that an approved correction ended in between gets no second end',
  );
  // Whatever the ids, a break that ends with the day does not hold it open, and a start at that minute does.
  const sameMinute = '2026-03-04T07:00:00.000Z';
  for (const [first, second] of [
    ['a', 'b'],
    ['b', 'a'],
  ]) {
    const bothAt = (one: string, other: string) => [
      entryAt(one, sameMinute, first),
      entryAt(other, sameMinute, second),
    ];
    assert.deepEqual(
      await signOutOfOpenDay(() => {}, bothAt('break_end', 'clock_out')),
      { answer: { success: true, clockedOutOrgIds: [] }, ends: 1, calls: 0 },
      'a break and the day that ended in one minute stay ended',
    );
    assert.deepEqual(
      await signOutOfOpenDay(() => {}, bothAt('clock_out', 'clock_in')),
      { answer: ended, ends: 2, calls: 1 },
      'a start at the minute of an end is ended',
    );
  }
  endMissing = true;
  assert.deepEqual(
    await signOutOfOpenDay(() => {}),
    { answer: incomplete, ends: 0, calls: 1 },
    'an answer without the new entry is never reported as an end',
  );
  endMissing = false;
  assert.deepEqual(
    await signOutOfOpenDay(() => {
      timeline.revision += 1;
    }),
    { answer: incomplete, ends: 0, calls: 4 },
    'an end that no try could save is never reported as saved',
  );
  assert.deepEqual(
    await signOutOfOpenDay(() => ({ code: 'WFP01', message: 'period_closed' })),
    { answer: incomplete, ends: 0, calls: 1 },
    'another refusal is not tried again',
  );

  const session = openSession(sessions.twoHours, 2 * HOUR_MS, 'open');
  tables.time_sessions = [session];
  const both = await signOutOfOpenDay(() => {});
  assert.deepEqual(
    endOrder,
    ['insert_sign_out_clock_out', 'transition_time_activity'],
    'the other organization must close its day before the session can end',
  );
  assert.ok(both.answer.success);
  assert.deepEqual(both.answer.clockedOutOrgIds.sort(), [session.organization_id, entryOrg].sort());

  const refuseEntry = () => ({ code: 'WFP01', message: 'period_closed' });
  assert.deepEqual((await signOutOfOpenDay(refuseEntry)).answer, incomplete);
  assert.deepEqual(
    endOrder,
    ['insert_sign_out_clock_out', 'transition_time_activity'],
    'sign-out still tries to end the session when the other organization refuses the entry',
  );
  sessionRefused = true;
  assert.deepEqual(
    (await signOutOfOpenDay(refuseEntry)).answer,
    { ...incomplete, failedOrgIds: [entryOrg, session.organization_id] },
    'sign-out names both organizations when neither end succeeds',
  );

  sessionRefused = false;
  tables.time_sessions = [{ ...session, organization_id: entryOrg }];
  assert.deepEqual((await signOutOfOpenDay(() => {})).answer, ended);
  assert.deepEqual(
    endOrder,
    ['transition_time_activity', 'insert_sign_out_clock_out'],
    'the session must see its own open entry to mark the overlap for review',
  );
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test("sign-out ends other organizations' entries before the session and its own entry after it", async () => {
    const child = Bun.spawn([process.execPath, import.meta.path], {
      cwd: `${import.meta.dir}/../..`,
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
