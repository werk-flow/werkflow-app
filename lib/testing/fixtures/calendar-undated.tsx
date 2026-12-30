import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld } from './page-render';

const customer = {
  id: '60000000-0000-4000-8000-000000000001',
  organization_id: ORGANIZATION_A,
  name: 'Testbau',
};
const job = {
  id: '60000000-0000-4000-8000-000000000002',
  organization_id: ORGANIZATION_A,
  title: 'Bad sanieren',
  status: 'nicht_bearbeitet',
  client: customer,
  client_id: customer.id,
  location:
    'Musterweg 47, Hinterhof am Werkstattgebäude, Eingang Nord über die Außentreppe, Technikraum hinter der zweiten Brandschutztür, 34117 Kassel',
  description: 'Not part of the preview',
};
const other = {
  ...job,
  id: '60000000-0000-4000-8000-000000000003',
  title: 'Ventil prüfen',
  client: null,
  client_id: null,
  location: null,
};
const world = await installPageWorld({ jobs: [job, other] });
const cached = { ...(await import('@/lib/data/cached')) };
const { getDefaultTimeTrackingSettings } = await import('@/lib/time-tracking/settings');
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationSettings: async () => getDefaultTimeTrackingSettings(ORGANIZATION_A),
  getCachedOrganizationCalendar: async () => ({
    holidayRegion: null,
    holidayRegionHistory: [],
    closureDays: [],
  }),
}));

const jobActions = { ...(await import('@/lib/jobs/actions')) };
let parkedFails = false;
mock.module('@/lib/jobs/actions', () => ({
  ...jobActions,
  getParkedJobs: async () =>
    parkedFails ? { success: false, error: 'fetch_failed' } : { success: true, jobs: [] },
}));
const { readCalendarQueues, readUndatedJobs } = await import('@/lib/calendar/calendar-undated-read');
const { readCalendarPage } = await import('@/components/kalender/calendar-page-read');
const calendar = (currentUserRole: 'admin' | 'buero' | 'employee') =>
  readCalendarPage({
    activeOrgId: ORGANIZATION_A,
    userId: CALLER_ID,
    currentUserRole,
    businessDate: '2026-09-08',
  });
const section = (ids: string[], total: number) => ({
  entries: ids.map((id) => ({
    type: 'standalone-job',
    id,
    jobCount: 0,
    completedJobCount: 0,
    inProgressJobCount: 0,
    parkedJobCount: 0,
    cancelledJobCount: 0,
    assignedUserIds: [],
  })),
  total,
  sectionTotal: 23,
  statusCounts: { alle: 23, not_started: 23, in_progress: 0, interrupted: 0 },
});
const pages = { active: section([other.id, job.id], 9), parked: section([], 4), archived: section([], 7) };
world.rpc = ({ name }) => ({ data: name === 'list_job_entries_page' ? pages : [], error: null });

signInAs(world, 'employee');
assert.equal(await readUndatedJobs(ORGANIZATION_A), null);
const employee = await calendar('employee');
assert.equal(employee.kind, 'ready');
assert.equal(field(employee, 'props', 'undatedJobs'), undefined);
signInAs(world, 'admin', ORGANIZATION_B);
assert.equal(await readUndatedJobs(ORGANIZATION_A), null);
assert.ok(
  !world.rpcCalls.some((call) => call.name === 'list_job_entries_page'),
  'employee or foreign organization reached the job list',
);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  const page = await calendar(role);
  assert.equal(page.kind, 'ready');
  assert.deepEqual(field(page, 'props', 'undatedJobs'), {
    total: 9,
    jobs: [
      { id: other.id, title: other.title, customer: null, location: null },
      { id: job.id, title: job.title, customer: customer.name, location: job.location },
    ],
  });
  const call = world.rpcCalls.findLast((call) => call.name === 'list_job_entries_page');
  assert.equal(call?.args.p_organization_id, ORGANIZATION_A);
  assert.equal(call?.args.p_user_id, CALLER_ID);
  assert.equal(call?.args.p_is_manager, true);
  const query = call?.args.p_queries;
  assert.equal(field(query, 'active', 'entryType'), 'jobs');
  assert.equal(field(query, 'active', 'undated'), true);
  assert.equal(field(query, 'active', 'pageSize'), 6);
  assert.equal(field(query, 'parked', 'enabled'), false);
  assert.equal(field(query, 'archived', 'enabled'), false);
}

const preview = await readUndatedJobs(ORGANIZATION_A);
// One request reads both queues. Each keeps its own outcome, and `{}` still reads the Parkplatz alone.
const listReads = () => world.rpcCalls.filter((call) => call.name === 'list_job_entries_page').length;
const readsBefore = listReads();
assert.deepEqual(await readCalendarQueues({}), { success: true, jobs: [], undated: undefined });
assert.deepEqual(await readCalendarQueues({ organizationId: ORGANIZATION_B }), {
  success: true,
  jobs: [],
  undated: null,
});
assert.equal(listReads(), readsBefore, 'an unnamed or foreign organization reached the job list');
const both = { organizationId: ORGANIZATION_A };
assert.deepEqual(await readCalendarQueues(both), { success: true, jobs: [], undated: preview });
parkedFails = true;
assert.deepEqual(await readCalendarQueues(both), {
  success: false,
  error: 'fetch_failed',
  undated: preview,
});
parkedFails = false;
for (const change of [
  { status: 'geparkt' },
  { execution_state: 'handed_over' },
  { planned_date: '2026-09-09' },
  { project_id: other.id },
]) {
  world.tables.jobs = [{ ...job, ...change }, other];
  assert.equal(await readUndatedJobs(ORGANIZATION_A), null, 'a changed job must not be offered for planning');
}
pages.active = section([], 0);
assert.deepEqual(await readUndatedJobs(ORGANIZATION_A), { total: 0, jobs: [] });
world.rpc = ({ name }) =>
  name === 'list_job_entries_page'
    ? { data: null, error: { message: 'unavailable' } }
    : { data: [], error: null };
assert.deepEqual(await readCalendarQueues(both), { success: true, jobs: [], undated: null });
const failed = await calendar('buero');
assert.equal(failed.kind, 'ready');
assert.ok(field(failed, 'props', 'initialData', 'board'));
assert.equal(field(failed, 'props', 'undatedJobs'), null);

const { CalendarUndated } = await import('@/components/kalender/calendar-undated');
const render = (data: Awaited<ReturnType<typeof readUndatedJobs>> | undefined) =>
  renderToStaticMarkup(
    <CalendarUndated
      queue={data === undefined ? undefined : { shown: data, failed: data === null, retry: async () => {} }}
      onPlanned={() => {}}
    >
      Einsätze
    </CalendarUndated>,
  );
const ready = render(preview);
assert.match(ready, /Alle 9 ansehen/);
assert.match(ready, /href="\/auftraege\?active_undated=1&amp;active_type=jobs"/);
const fullLabel = `${job.title}, ${customer.name} · ${job.location}`;
assert.ok(ready.includes(`aria-label="Einplanen: ${fullLabel}"`));
assert.ok(ready.includes(`title="${fullLabel}"`));
assert.ok(ready.includes(`aria-label="Einplanen: ${other.title}"`));
assert.match(ready, />—<\/span>/);
assert.equal(render(undefined), 'Einsätze');
assert.match(render(null), /Erneut versuchen/);
assert.doesNotMatch(render(null), /Einplanen|Alle 0 ansehen/);
assert.match(render({ jobs: [], total: 0 }), /data-slot="empty-state"/);
