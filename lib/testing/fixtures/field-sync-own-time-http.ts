// The phone's own time read (GET /api/field-sync/v1/time) answers the
// caller's own entries and Zeitkonto as the employee's Verlauf and Zeitkonto
// pages read them, through the same readers, for every role; a range over its
// bound is invalid, a closed period's day reads as closed, a pending
// Zeitkorrektur keeps its marker on a bearer request, which carries no cookie,
// and says whether the office's question about it waits for the caller,
// and each entry's correction source keeps its version until the office edits it.
// The answer names the caller's employee record and the jobs of its entries, each
// job only where the employee's Verlauf names it, so the phone can file a Zeitkorrektur.
import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import { TIME_CORRECTION_REQUEST_KIND } from '@werkflow/contracts/operations';
import { ownTimeSchema } from '@werkflow/contracts/own-time';
import { addLocalDays, getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

const OTHER_ID = '83000000-0000-4000-8000-000000000001';
const callerRecord = '83000000-0000-4000-8000-000000000011';
const otherRecord = '83000000-0000-4000-8000-000000000012';
const closedEntryIn = '83000000-0000-4000-8000-000000000021';
const closedEntryOut = '83000000-0000-4000-8000-000000000022';
const correctedEntry = '83000000-0000-4000-8000-000000000023';
const pendingEntry = '83000000-0000-4000-8000-000000000024';
const otherEntry = '83000000-0000-4000-8000-000000000025';
const foreignEntry = '83000000-0000-4000-8000-000000000026';
const earlierEntry = '83000000-0000-4000-8000-000000000027';
const correctionRequest = '83000000-0000-4000-8000-000000000031';
const openJob = '83000000-0000-4000-8000-000000000081';
const finishedOwnJob = '83000000-0000-4000-8000-000000000082';
const finishedCorrectedJob = '83000000-0000-4000-8000-0000000000ab';
const foreignJob = '83000000-0000-4000-8000-000000000084';
const unnamedJob = '83000000-0000-4000-8000-000000000085';
const untitledJob = '83000000-0000-4000-8000-000000000086';
const novemberCalculation = '83000000-0000-4000-8000-000000000041';
const now = '2026-12-04T10:00:00.000Z';
const FROM = '2026-11-20';
const TO = '2026-12-04';
setSystemTime(new Date(now));

function entry(
  id: string,
  timestamp: string,
  fields: { entry_type?: string; user_id?: string; organization_id?: string; status?: string } = {},
) {
  return {
    id,
    organization_id: ORGANIZATION_A,
    user_id: CALLER_ID,
    entry_type: 'clock_in',
    timestamp,
    is_manual: false,
    job_id: null,
    status: 'approved',
    reviewed_by: null,
    reviewed_at: null,
    created_at: timestamp,
    updated_at: timestamp,
    ...fields,
  };
}
/** More calculated months than the Zeitkonto lists, newest first, each with a result of one person. */
function calculatedMonths(prefix: string, employeeRecordId: string, newest: { year: number; month: number }) {
  const day = (monthsBack: number, date: number) =>
    new Date(Date.UTC(newest.year, newest.month - 1 - monthsBack, date)).toISOString().slice(0, 10);
  return Array.from({ length: 25 }, (_, index) => ({
    id: `${prefix}-${index}`,
    organization_id: ORGANIZATION_A,
    period_start_date: day(index, 1),
    period_end_date: day(index - 1, 0),
    state: 'closed',
    current_calculation_id: `${prefix}-calculation-${index}`,
    'calculation.results.employee_record_id': employeeRecordId,
  }));
}
const record = (id: string, userId: string) => ({
  id,
  organization_id: ORGANIZATION_A,
  user_id: userId,
  exit_date: null,
  personnel_access_lifecycles: [],
  personnel_onboarding_requirements: [],
});

const job = (
  id: string,
  fields: { job_number: string | null; title: string; status?: string; organization_id?: string },
) => ({
  id,
  organization_id: ORGANIZATION_A,
  description: 'HIDDEN-DESCRIPTION',
  client_id: null,
  project_id: null,
  status: 'nicht_bearbeitet',
  // Nobody is assigned: a person's own time names its job without an assignment.
  job_assignments: [],
  ...fields,
});

const world = installActionWorld({
  jobs: [
    job(openJob, { job_number: 'AUF-2026-81', title: 'Heizung warten' }),
    job(finishedOwnJob, { job_number: 'AUF-2026-82', title: 'Bad sanieren', status: 'fertig' }),
    job(finishedCorrectedJob, { job_number: 'AUF-2026-83', title: 'CORRECTED-ONLY', status: 'fertig' }),
    job(foreignJob, { job_number: 'AUF-2026-84', title: 'FOREIGN-JOB', organization_id: ORGANIZATION_B }),
    job(unnamedJob, { job_number: 'AUF-2026-85', title: 'UNNAMED-JOB' }),
    job(untitledJob, { job_number: null, title: '  ' }),
  ],
  employee_records: [record(callerRecord, CALLER_ID), record(otherRecord, OTHER_ID)],
  organization_members: [
    { organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'employee' },
    { organization_id: ORGANIZATION_A, user_id: OTHER_ID, role: 'employee' },
  ],
  time_entries: [
    entry(earlierEntry, '2026-10-01T07:00:00.000Z'),
    entry(closedEntryIn, '2026-11-24T07:00:00.000Z'),
    entry(closedEntryOut, '2026-11-24T15:00:00.000Z', { entry_type: 'clock_out' }),
    entry(correctedEntry, '2026-12-03T07:00:00.000Z'),
    entry(pendingEntry, '2026-12-03T15:00:00.000Z', { entry_type: 'clock_out', status: 'pending' }),
    entry(otherEntry, '2026-12-03T08:00:00.000Z', { user_id: OTHER_ID }),
    entry(foreignEntry, '2026-12-03T09:00:00.000Z', { organization_id: ORGANIZATION_B }),
  ],
  time_segments: [],
  time_sessions: [],
  // The caller asks to move the start of 3 December to 06:30.
  time_correction_requests: [
    {
      id: correctionRequest,
      organization_id: ORGANIZATION_A,
      subject_employee_record_id: callerRecord,
      subject_user_id: CALLER_ID,
      requested_by: CALLER_ID,
      kind: 'edit',
      status: 'submitted',
      current_revision: 1,
      created_at: '2026-12-03T18:00:00.000Z',
      updated_at: '2026-12-03T18:00:00.000Z',
    },
  ],
  time_correction_request_revisions: [
    {
      organization_id: ORGANIZATION_A,
      request_id: correctionRequest,
      revision: 1,
      proposed_snapshot: {
        schemaVersion: 1,
        facts: [
          {
            factId: 'start',
            employeeRecordId: callerRecord,
            userId: CALLER_ID,
            entryType: 'clock_in',
            timestamp: '2026-12-03T06:30:00.000Z',
            jobId: null,
            activityKind: 'work',
            isManual: true,
          },
        ],
      },
    },
  ],
  time_correction_request_sources: [
    {
      organization_id: ORGANIZATION_A,
      request_id: correctionRequest,
      revision: 1,
      ordinal: 0,
      source_kind: 'legacy_entry',
      source_version: '2026-12-03 07:00:00+00',
      time_entry_id: correctedEntry,
      time_session_id: null,
      time_segment_id: null,
      correction_application_id: null,
    },
  ],
  time_periods: [
    {
      id: '83000000-0000-4000-8000-000000000051',
      organization_id: ORGANIZATION_A,
      period_start_date: '2026-11-01',
      period_end_date: '2026-11-30',
      state: 'closed',
      current_calculation_id: novemberCalculation,
      // The in-memory admin reads a nested embed's filter from its dotted name.
      'calculation.results.employee_record_id': callerRecord,
    },
    // Months from before the caller joined: only a coworker has a result in them.
    ...calculatedMonths('before-joining', otherRecord, { year: 2024, month: 9 }),
  ],
  time_period_employee_results: [
    {
      organization_id: ORGANIZATION_A,
      calculation_id: novemberCalculation,
      employee_record_id: callerRecord,
      target_minutes: 9600,
      credited_minutes: 9720,
      period_delta_minutes: 120,
      closing_balance_minutes: 240,
      authoritative_targets: true,
    },
    {
      organization_id: ORGANIZATION_A,
      calculation_id: novemberCalculation,
      employee_record_id: otherRecord,
      target_minutes: 9600,
      credited_minutes: 1,
      period_delta_minutes: -9599,
      closing_balance_minutes: -9599,
      authoritative_targets: true,
    },
  ],
  time_period_findings: [],
  time_accounts: [
    {
      id: '83000000-0000-4000-8000-000000000061',
      organization_id: ORGANIZATION_A,
      employee_record_id: callerRecord,
      opened_on: '2026-01-01',
      current_balance_minutes: 240,
    },
    {
      id: '83000000-0000-4000-8000-000000000062',
      organization_id: ORGANIZATION_A,
      employee_record_id: otherRecord,
      opened_on: '2026-01-01',
      current_balance_minutes: -9599,
    },
  ],
  time_account_events: [
    {
      id: '83000000-0000-4000-8000-000000000071',
      organization_id: ORGANIZATION_A,
      account_id: '83000000-0000-4000-8000-000000000061',
      event_kind: 'opening_balance',
      effective_date: '2026-01-01',
      minutes: 120,
      reason: 'Übernahme',
    },
    {
      id: '83000000-0000-4000-8000-000000000072',
      organization_id: ORGANIZATION_A,
      account_id: '83000000-0000-4000-8000-000000000062',
      event_kind: 'opening_balance',
      effective_date: '2026-01-01',
      minutes: 5,
      reason: 'COWORKER-REASON',
    },
  ],
});
world.accessTokens.token = CALLER_ID;
world.rpc = () => ({ data: [], error: null });
const { GET, HEAD } = await import('@/app/api/field-sync/v1/time/route');
const { POST } = await import('@/app/api/field-sync/v1/operations/route');
const { getTimeEntries } = await import('@/lib/time-tracking/entry-read-actions');
const { getTimeAccountOverview } = await import('@/lib/time-accounts/overview-queries');
const { readEntityOptions } = await import('@/lib/jobs/option-server');

function read(query = `from=${FROM}&to=${TO}`, headers: Record<string, string> = {}) {
  return GET(
    new Request(`http://localhost/api/field-sync/v1/time?${query}`, {
      headers: { authorization: 'Bearer token', ...headers },
    }),
  );
}
async function readOwnTime(query?: string, headers?: Record<string, string>) {
  const response = await read(query, headers);
  assert.equal(response.status, 200, await response.clone().text());
  return ownTimeSchema.parse(await response.json());
}
/** Only the bearer token establishes identity on the route. */
function asBearer(role: 'admin' | 'buero' | 'employee' | null): void {
  signInAs(world, role);
  world.callerId = null;
}
/** The page's own read: the Verlauf asks for the chosen Berlin days of the caller's organization. */
async function pageEntries() {
  world.callerId = CALLER_ID;
  const result = await getTimeEntries({
    organizationId: ORGANIZATION_A,
    from: getLocalDayStart(new Date(`${FROM}T12:00:00.000Z`)).toISOString(),
    to: getLocalDayEnd(new Date(`${TO}T12:00:00.000Z`)).toISOString(),
  });
  assert.ok(result.success, JSON.stringify(result));
  return result.entries;
}

// An employee reads their own entries and Zeitkonto; nobody else's, no other organization's.
asBearer('employee');
const response = await read();
assert.equal(response.status, 200, await response.clone().text());
const rawTime = await response.clone().text();
const time = ownTimeSchema.parse(await response.json());
assert.equal(response.headers.get('cache-control'), 'private, no-store');
assert.equal(time.userId, CALLER_ID);
assert.equal(time.organizationId, ORGANIZATION_A);
assert.equal(time.confirmedAt, now);
assert.deepEqual(
  time.entries.map((item) => item.id),
  [closedEntryIn, closedEntryOut, correctedEntry, pendingEntry],
  'only the caller own entries of the range and organization',
);
for (const leaked of [otherEntry, foreignEntry, earlierEntry, 'COWORKER-REASON', '-9599'])
  assert.ok(!rawTime.includes(leaked), `own time withholds ${leaked}`);

// A closed period's day reads as closed; the open month does not.
const byId = new Map(time.entries.map((item) => [item.id, item]));
assert.equal(byId.get(closedEntryIn)?.inClosedPeriod, true, 'a closed period reads as closed');
assert.equal(byId.get(closedEntryOut)?.inClosedPeriod, true);
assert.equal(byId.get(correctedEntry)?.inClosedPeriod, false);
assert.equal(time.timeAccount.periods[0]?.state, 'closed');

// Approval and correction states as the employee sees them, on a bearer request without a cookie.
assert.deepEqual(
  byId.get(correctedEntry)?.pendingCorrection,
  { requestId: correctionRequest, kind: 'edit', awaitsAnswer: false },
  'a pending Zeitkorrektur keeps its marker on a bearer request',
);
assert.equal(byId.get(pendingEntry)?.status, 'pending');
assert.equal(byId.get(pendingEntry)?.pendingCorrection, null);

// The office sends a request back with a question. It waits only for the person who filed it: the office
// answers about one it filed for the caller. The answer names no requester and no status.
const [ownRequest] = tableRows(world, 'time_correction_requests');
assert.ok(ownRequest);
const pendingOf = async (entryId: string) =>
  (await readOwnTime()).entries.find((item) => item.id === entryId)?.pendingCorrection;
for (const [status, requestedBy, awaitsAnswer] of [
  ['clarification_required', CALLER_ID, true],
  ['clarification_required', OTHER_ID, false],
  ['submitted', OTHER_ID, false],
] as const) {
  Object.assign(ownRequest, { status, requested_by: requestedBy });
  assert.deepEqual(
    await pendingOf(correctedEntry),
    { requestId: correctionRequest, kind: 'edit', awaitsAnswer },
    `a request ${status}, filed by ${requestedBy === CALLER_ID ? 'the caller' : 'the office'}`,
  );
}
Object.assign(ownRequest, { status: 'submitted', requested_by: CALLER_ID });
/** Runs `check` beside a second request, which copies the first but for `request` and names `entryId`. */
async function withSecondRequest(request: object, entryId: string, check: () => Promise<void>) {
  const tables = [
    'time_correction_requests',
    'time_correction_request_revisions',
    'time_correction_request_sources',
  ] as const;
  const added = tables.map((table) => {
    const rows = tableRows(world, table);
    const [row] = rows;
    assert.ok(row);
    rows.push({
      ...row,
      ...(table === 'time_correction_requests'
        ? { id: secondRequest, ...request }
        : { request_id: secondRequest }),
      ...(table === 'time_correction_request_sources' && { time_entry_id: entryId }),
    });
    return rows;
  });
  await check();
  for (const rows of added) rows.pop();
}
const secondRequest = '83000000-0000-4000-8000-000000000032';
// A question about another person's time never shows, not even where it names an entry of the caller.
await withSecondRequest(
  {
    subject_employee_record_id: otherRecord,
    subject_user_id: OTHER_ID,
    requested_by: OTHER_ID,
    status: 'clarification_required',
  },
  pendingEntry,
  async () => assert.equal(await pendingOf(pendingEntry), null, 'a request about another person never shows'),
);
// Of two requests that name one entry, the one with the question shows, in either order.
for (const [first, second, requestId] of [
  ['clarification_required', 'submitted', correctionRequest],
  ['submitted', 'clarification_required', secondRequest],
] as const) {
  ownRequest.status = first;
  await withSecondRequest({ status: second }, correctedEntry, async () =>
    assert.deepEqual(
      await pendingOf(correctedEntry),
      { requestId, kind: 'edit', awaitsAnswer: true },
      `a request ${first} beside one ${second}`,
    ),
  );
}
ownRequest.status = 'submitted';

// The Zeitkonto as its page reads it.
assert.deepEqual(time.timeAccount.account, { currentBalanceMinutes: 240, openedOn: '2026-01-01' });
assert.deepEqual(time.timeAccount.periods[0]?.outcome, {
  computed: true,
  targetMinutes: 9600,
  creditedMinutes: 9720,
  periodDeltaMinutes: 120,
  closingBalanceMinutes: 240,
});
assert.deepEqual(
  time.timeAccount.events.map((event) => event.reason),
  ['Übernahme'],
);

// The page and the endpoint answer the same entries for the same range: one core.
const page = await pageEntries();
assert.deepEqual(
  page.map((item) => [item.id, item.status, item.pendingCorrectionRequestId ?? null]),
  time.entries.map((item) => [item.id, item.status, item.pendingCorrection?.requestId ?? null]),
  'the Verlauf and the phone read the same entries',
);
const pageAccount = await getTimeAccountOverview();
assert.ok(pageAccount.success);
assert.deepEqual(
  pageAccount.data.periods,
  time.timeAccount.periods,
  'the Zeitkonto page and the phone agree',
);
assert.deepEqual(pageAccount.data.events, time.timeAccount.events);

// „Ältere Monate“ counts the caller's own months, never the organization's months before they joined.
assert.deepEqual(
  [pageAccount.data.hasMorePeriods, time.timeAccount.hasMorePeriods],
  [false, false],
  'months of other people are no older months of the caller',
);
const periodRows = tableRows(world, 'time_periods');
const resultRows = tableRows(world, 'time_period_employee_results');
const ownOlderMonths = calculatedMonths('own-older', callerRecord, { year: 2026, month: 10 });
const ownOlderResults = ownOlderMonths.map((month) => ({
  organization_id: ORGANIZATION_A,
  calculation_id: month.current_calculation_id,
  employee_record_id: callerRecord,
  target_minutes: 9600,
  credited_minutes: 9600,
  period_delta_minutes: 0,
  closing_balance_minutes: 120,
  authoritative_targets: true,
}));
// Newest first in the table: the in-memory admin applies the limit but no order.
periodRows.push(...ownOlderMonths);
resultRows.push(...ownOlderResults);
asBearer('employee');
const longAccount = (await readOwnTime()).timeAccount;
assert.deepEqual(
  longAccount.periods.map((period) => period.startDate),
  ['2026-11-01', ...ownOlderMonths.slice(0, 23).map((month) => month.period_start_date)],
  'the list holds 24 of the caller’s own months',
);
assert.equal(longAccount.hasMorePeriods, true, 'the caller has older months');
periodRows.splice(-ownOlderMonths.length);
resultRows.splice(-ownOlderResults.length);

// The content version is the weak ETag; read time stays outside it.
const etag = response.headers.get('etag');
assert.equal(etag, `W/"${time.version}"`);
for (const condition of [`"${time.version}"`, `"other", ${etag}`, '*']) {
  const conditional = await read(undefined, { 'if-none-match': condition });
  assert.equal(conditional.status, 304);
  assert.equal(await conditional.text(), '');
}
setSystemTime(new Date('2026-12-04T10:01:00.000Z'));
assert.equal((await readOwnTime()).version, time.version, 'read time is outside the version');
setSystemTime(new Date(now));
const head = await HEAD();
assert.equal(head.status, 405);
assert.equal(head.headers.get('allow'), 'GET');

// Admin and Büro read only their own time through this route, although their page reads everyone's.
for (const role of ['admin', 'buero'] as const) {
  asBearer(role);
  const office = await readOwnTime();
  assert.deepEqual(
    office.entries.map((item) => item.id),
    [closedEntryIn, closedEntryOut, correctedEntry, pendingEntry],
    `${role} reads only their own time here`,
  );
  assert.equal(office.timeAccount.account?.currentBalanceMinutes, 240);
  world.callerId = CALLER_ID;
  const organizationWide = await getTimeEntries({
    organizationId: ORGANIZATION_A,
    from: getLocalDayStart(new Date(`${FROM}T12:00:00.000Z`)).toISOString(),
    to: getLocalDayEnd(new Date(`${TO}T12:00:00.000Z`)).toISOString(),
  });
  assert.ok(organizationWide.success && organizationWide.entries.some((item) => item.id === otherEntry));
}

// No request names another person: a userId in the query is ignored.
asBearer('employee');
const named = await readOwnTime(`from=${FROM}&to=${TO}&userId=${OTHER_ID}`);
assert.ok(!named.entries.some((item) => item.id === otherEntry), 'a named person never widens the read');

// A foreign organization's id in the header selects nothing; the caller's own organization stays.
const foreignHeader = await readOwnTime(undefined, { 'x-werkflow-organization': ORGANIZATION_B });
assert.equal(foreignHeader.organizationId, ORGANIZATION_A, 'a foreign organization is never selected');
assert.ok(!foreignHeader.entries.some((item) => item.id === foreignEntry));

// The range is two Berlin dates in order, at most 62 days with both ends (decision 0010).
const longest = addLocalDays(TO, -61);
assert.equal((await read(`from=${longest}&to=${TO}`)).status, 200, 'the longest range reads');
for (const query of [
  `from=${addLocalDays(longest, -1)}&to=${TO}`,
  `from=${TO}&to=${FROM}`,
  `from=${FROM}`,
  `from=2026-02-30&to=${TO}`,
  `from=${FROM}T00:00:00Z&to=${TO}`,
  `from=${FROM}&from=2026-11-01&to=${TO}`,
  `from=9999-12-30&to=9999-12-31`,
  `from=0001-01-01&to=0001-01-02`,
]) {
  const refused = await read(query);
  assert.equal(refused.status, 400, `${query} is invalid`);
  assert.deepEqual(await refused.json(), { outcome: 'rejected', code: 'invalid' });
  assert.equal(refused.headers.get('cache-control'), 'private, no-store');
}

// A source that cannot be read completely fails the read, never an empty list.
for (const table of ['time_entries', 'time_periods', 'time_accounts', 'time_correction_requests']) {
  world.failingTables.add(table);
  const failed = await read();
  assert.equal(failed.status, 503, `${table} failure never reads as empty`);
  assert.deepEqual(await failed.json(), { outcome: 'retry', code: 'unavailable' });
  world.failingTables.delete(table);
}

// A revoked membership is rejected; a token Auth refuses asks for a new one.
asBearer(null);
const revoked = await read();
assert.equal(revoked.status, 403);
assert.deepEqual(await revoked.json(), { outcome: 'rejected', code: 'forbidden' });
asBearer('employee');
const refusedToken = await GET(
  new Request(`http://localhost/api/field-sync/v1/time?from=${FROM}&to=${TO}`, {
    headers: { authorization: 'Bearer revoked' },
  }),
);
assert.equal(refusedToken.status, 401);
assert.deepEqual(await refusedToken.json(), { outcome: 'retry', code: 'unauthenticated' });

// Each entry names the source its Zeitkorrektur takes, with that source's
// version: the same on two reads of an unchanged entry, another once the
// office edited it, so a request built on the earlier read is stale.
const sourceOf = async (entryId: string) =>
  (await readOwnTime()).entries.find((item) => item.id === entryId)?.correctionSource;
const readBefore = await sourceOf(pendingEntry);
assert.ok(readBefore, 'an own entry names its correction source');
assert.deepEqual({ kind: readBefore.kind, id: readBefore.id }, { kind: 'legacy_entry', id: pendingEntry });
assert.deepEqual(await sourceOf(pendingEntry), readBefore, 'an unchanged entry keeps its version');
const editedRow = tableRows(world, 'time_entries').find((row) => row.id === pendingEntry);
assert.ok(editedRow);
editedRow.timestamp = '2026-12-03T15:30:00.000Z';
editedRow.updated_at = '2026-12-04T09:00:00.000Z';
const readAfter = await sourceOf(pendingEntry);
assert.ok(readAfter);
assert.deepEqual({ kind: readAfter.kind, id: readAfter.id }, { kind: readBefore.kind, id: readBefore.id });
assert.notEqual(readAfter.version, readBefore.version, 'an office edit changes the version');
// The answer names the caller's own employee record, never a coworker's.
assert.equal(time.employeeRecordId, callerRecord, 'the caller’s own employee record');
assert.ok(!rawTime.includes(otherRecord), 'own time withholds a coworker’s employee record');

// No entry names a job, so no job is read.
assert.deepEqual(time.jobs, []);
world.failingTables.add('jobs');
assert.equal((await read()).status, 200, 'no job read while no entry names a job');
world.failingTables.delete('jobs');

// The jobs of the range's entries, once each, in the order the entries name them.
const nameJob = (entryId: string, jobId: string | null) => {
  const row = tableRows(world, 'time_entries').find((item) => item.id === entryId);
  assert.ok(row);
  row.job_id = jobId;
};
nameJob(closedEntryIn, finishedOwnJob);
nameJob(closedEntryOut, finishedOwnJob);
nameJob(correctedEntry, openJob);
nameJob(pendingEntry, foreignJob);
nameJob(otherEntry, unnamedJob);
nameJob(earlierEntry, unnamedJob);
// An approved correction gave the caller time on a finished job none of their recorded time names.
world.rpc = ({ name }) =>
  name === 'read_time_correction_applications'
    ? {
        data: [
          {
            id: '83000000-0000-4000-8000-000000000091',
            request_id: '83000000-0000-4000-8000-000000000092',
            revision: 1,
            applied_at: '2026-12-02T18:00:00.000Z',
            applied_by: OTHER_ID,
            source_fingerprint: 'fingerprint',
            before_snapshot: null,
            applied_snapshot: {
              schemaVersion: 1,
              facts: [
                // The snapshot keeps the id as the device spelled it, and the database compares without case.
                ['start', 'clock_in', '2026-12-01T07:00:00.000Z', finishedCorrectedJob.toUpperCase()],
                ['switch', 'clock_in', '2026-12-01T09:00:00.000Z', untitledJob],
                ['end', 'clock_out', '2026-12-01T15:00:00.000Z', untitledJob],
              ].map(([factId, entryType, timestamp, jobId]) => ({
                factId,
                employeeRecordId: callerRecord,
                userId: CALLER_ID,
                entryType,
                timestamp,
                jobId,
                activityKind: 'work',
                isManual: true,
              })),
            },
          },
        ],
        error: null,
      }
    : { data: [], error: null };
const namedResponse = await read();
assert.equal(namedResponse.status, 200, await namedResponse.clone().text());
const rawNamed = await namedResponse.clone().text();
const namedTime = ownTimeSchema.parse(await namedResponse.json());
const entryJobIds = [...new Set(namedTime.entries.flatMap((item) => item.jobId ?? []))];
assert.deepEqual(
  entryJobIds,
  [finishedOwnJob, finishedCorrectedJob, untitledJob, openJob, foreignJob],
  'the entries name every job this case is about',
);
assert.deepEqual(
  namedTime.jobs,
  [
    { id: finishedOwnJob, jobNumber: 'AUF-2026-82', title: 'Bad sanieren' },
    { id: untitledJob, jobNumber: null, title: '' },
    { id: openJob, jobNumber: 'AUF-2026-81', title: 'Heizung warten' },
  ],
  'each job once; none of another organization, none the Verlauf leaves out',
);
for (const leaked of ['FOREIGN-JOB', 'CORRECTED-ONLY', 'UNNAMED-JOB', 'HIDDEN-DESCRIPTION'])
  assert.ok(!rawNamed.includes(leaked), `own time withholds ${leaked}`);
// The employee's Verlauf labels exactly these jobs of the same entries (entry-history-read.ts).
world.callerId = CALLER_ID;
const verlauf = await readEntityOptions({
  organizationId: ORGANIZATION_A,
  kind: 'jobs',
  purpose: 'time-correction',
  selectedIds: entryJobIds,
});
assert.ok(verlauf.success);
assert.deepEqual(
  verlauf.selected.map((option) => option.value).toSorted(),
  namedTime.jobs.map((item) => item.id).toSorted(),
  'the Verlauf and the phone name the same jobs',
);

// A renamed job is new content: the phone's version no longer answers 304.
asBearer('employee');
const renamed = tableRows(world, 'jobs').find((row) => row.id === openJob);
assert.ok(renamed);
renamed.title = 'Heizung tauschen';
const afterRename = await read(undefined, { 'if-none-match': `W/"${namedTime.version}"` });
assert.equal(afterRename.status, 200, 'a new title changes the version');
const renamedTime = ownTimeSchema.parse(await afterRename.json());
assert.notEqual(renamedTime.version, namedTime.version);
assert.equal(renamedTime.jobs.find((item) => item.id === openJob)?.title, 'Heizung tauschen');

// Jobs that cannot be read fail the read, never as entries without names.
world.failingTables.add('jobs');
const withoutJobs = await read();
assert.equal(withoutJobs.status, 503, 'a failed job read never reads as unnamed');
assert.deepEqual(await withoutJobs.json(), { outcome: 'retry', code: 'unavailable' });
world.failingTables.delete('jobs');

// Admin and Büro get their own record and no job of another organization either.
for (const role of ['admin', 'buero'] as const) {
  asBearer(role);
  const office = await readOwnTime();
  assert.equal(office.employeeRecordId, callerRecord);
  assert.ok(!office.jobs.some((item) => item.id === foreignJob || item.id === unnamedJob));
  assert.equal(office.jobs.find((item) => item.id === untitledJob)?.title, '', `${role} gets no description`);
}

// A Zeitkorrektur built only from this answer passes `time.correction_request`.
asBearer('employee');
const applications = world.rpc;
world.rpc = (call) =>
  call.name === 'create_time_correction_request'
    ? {
        data: {
          requestId: '83000000-0000-4000-8000-000000000093',
          status: 'submitted',
          replayed: false,
        },
        error: null,
      }
    : applications(call);
const phoneTime = await readOwnTime();
const forgottenJob = phoneTime.jobs.find((item) => item.id === openJob);
assert.ok(phoneTime.employeeRecordId && forgottenJob);
const operationId = '83000000-0000-4000-8000-000000000094';
const fact = (factId: string, entryType: string, timestamp: string) => ({
  factId,
  employeeRecordId: phoneTime.employeeRecordId,
  entryType,
  timestamp,
  jobId: forgottenJob.id,
  activityKind: 'work',
});
const filed = await POST(
  new Request('http://localhost/api/field-sync/v1/operations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer token' },
    body: JSON.stringify({
      operations: [
        {
          operationId,
          kind: TIME_CORRECTION_REQUEST_KIND,
          capturedAt: now,
          sentAt: now,
          organizationId: phoneTime.organizationId,
          actorUserId: phoneTime.userId,
          payload: {
            subjectEmployeeRecordId: phoneTime.employeeRecordId,
            kind: 'missed_clock',
            reason: 'Einstempeln vergessen',
            source: null,
            proposedFacts: [
              fact('start', 'clock_in', '2026-12-02T07:00:00+01:00'),
              fact('end', 'clock_out', '2026-12-02T15:30:00+01:00'),
            ],
          },
        },
      ],
    }),
  }),
);
assert.deepEqual(
  await filed.json(),
  { results: [{ operationId, outcome: 'accepted', code: 'accepted' }] },
  'a request built from the own-time answer is filed',
);
const filedCall = world.rpcCalls.find((call) => call.name === 'create_time_correction_request');
assert.equal(filedCall?.args.p_subject_employee_record_id, callerRecord);

// A member without an employee record reads their entries and no record.
const employeeRecords = tableRows(world, 'employee_records');
world.tables.employee_records = employeeRecords.filter((row) => row.id !== callerRecord);
world.rpc = () => ({ data: [], error: null });
const withoutRecord = await readOwnTime();
assert.equal(withoutRecord.employeeRecordId, null, 'no employee record reads as null');
assert.equal(withoutRecord.entries.length, 4);
world.tables.employee_records = employeeRecords;
setSystemTime();
console.info('own time invariants passed');
