import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, shownElement } from './page-render';

const job = {
  id: '6b000000-0000-4000-8000-000000000022',
  organization_id: ORGANIZATION_A,
  job_number: 'A-2026-029',
  title: 'Heizung im Technikraum prüfen',
  description: 'Vertraulicher Hinweis',
  project_id: null,
  client_id: null,
  site_id: null,
  contact_id: null,
  execution_state: 'not_started',
  execution_version: 0,
  status: 'nicht_bearbeitet',
  priority: 'mittel',
  work_leads: [],
};
const world = await installPageWorld({ jobs: [job] });
// Capture the rendered button's handler. A router refresh runs the actual page again.
let click: unknown;
const refreshes: ReturnType<typeof shownElement>[] = [];
const buttons = { ...(await import('@/components/ui/button')) };
mock.module('@/components/ui/button', () => ({
  ...buttons,
  Button(props: ComponentProps<typeof buttons.Button>) {
    click = props.onClick;
    return createElement(buttons.Button, props);
  },
}));
const refreshButton = await import('@/components/ui/refresh-button');
mock.module('@/components/ui/refresh-button', () => ({
  ...refreshButton,
  useRouterRefresh: () => ({
    isPending: false,
    refresh: () => {
      refreshes.push(shownElement(page));
    },
  }),
}));
const { default: Page } = await import('@/app/(app)/auftraege/[jobNumber]/page');
const { OfficeJobPage } = await import('@/components/auftraege/job-detail/job-detail-content-loader');
const { RegionLoadError } = await import('@/components/shared/region-load-error');
const page = () => Page({ params: Promise.resolve({ jobNumber: job.job_number }) });
let membersFail = false;
world.rpc = ({ name }) =>
  name === 'get_org_members_for_user' && membersFail
    ? { data: null, error: { message: 'unavailable' } }
    : { data: null, error: null };

async function failedRecord() {
  const root = await shownElement(page);
  assert.equal(root.type, OfficeJobPage, 'only this page can keep the last read of the job');
  click = undefined;
  const html = renderToStaticMarkup(root);
  assert.match(html, /data-pattern="record-page"/, 'the failure lost the job frame');
  assert.match(html, /href="\/auftraege"/, 'no path back to the list');
  assert.match(html, /role="alert"/);
  assert.match(html, /<button[^>]*>.*Erneut versuchen<\/button>/);
  assert.equal(html.match(/<button\b/g)?.length, 1, 'only retry is available');
  assert.equal(html.includes(job.job_number), false);
  assert.equal(html.includes(job.title), false);
  assert.match(html, /<h1[^>]*>.*data-slot="skeleton".*<\/h1>/);
  assert.ok(!html.includes(job.description));
  assert.ok(!html.includes(job.id));
}

/** Only the people picker needs the members, so their failed read must not take the page. */
async function openWithoutMembers() {
  const root = await shownElement(page);
  assert.equal(root.type, OfficeJobPage);
  assert.equal(field(root.props, 'content', 'job', 'title'), job.title);
  assert.equal(field(root.props, 'content', 'members'), null, 'the picker must learn of the failure');
}

async function retryRecord() {
  assert.ok(typeof click === 'function', 'the retry button needs a handler');
  click();
  assert.equal(refreshes.length, 1, 'retry must refresh the route once');
  const recovered = await refreshes.pop();
  assert.ok(recovered);
  assert.equal(recovered.type, OfficeJobPage, 'retry must restore the job');
  assert.equal(field(recovered.props, 'content', 'job', 'title'), job.title);
}

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.failingTables.add('jobs');
  await failedRecord();
  world.failingTables.clear();
  await retryRecord();
  membersFail = true;
  await openWithoutMembers();
  world.tables.jobs = [];
  assert.equal(await refusal(page), 'route-redirect:/auftraege');
  world.tables.jobs = [job];
  signInAs(world, role, ORGANIZATION_B);
  assert.equal(await refusal(page), 'route-redirect:/auftraege');
  membersFail = false;
}

// A section failure still opens the job. A project without a number stays on this route.
signInAs(world, 'admin');
const project = {
  id: '6b000000-0000-4000-8000-000000000024',
  organization_id: ORGANIZATION_A,
  name: 'Technikraum',
  client_id: null,
};
world.tables.projects = [{ ...project, project_number: null }];
world.failingTables.add('job_instruction_items');
for (const released of [false, true]) {
  process.env.AI_ORGANIZATION_IDS = released ? ORGANIZATION_A : '';
  for (const standalone of [true, false]) {
    world.tables.jobs = [{ ...job, project_id: standalone ? null : project.id }];
    const root = await shownElement(page);
    assert.equal(root.type, OfficeJobPage);
    assert.equal(field(root.props, 'content', 'instructionItems'), null);
    const content = field(root.props, 'content');
    assert.ok(content && typeof content === 'object');
    assert.equal(Object.hasOwn(content, 'kiPanel'), released);
    assert.equal(Object.hasOwn(content, 'workLeadPanel'), standalone);
  }
}
world.tables.projects = [{ ...project, project_number: 'P-2026-029' }];
assert.equal(await refusal(page), `redirect:/auftraege/projekt/P-2026-029/${job.job_number}`);
world.failingTables.clear();
world.tables.jobs = [job];

signInAs(world, 'employee');
world.rpcCalls.length = 0;
world.failingTables.add('jobs');
assert.equal((await shownElement(page)).type, RegionLoadError, 'field failures stay in the work pack');
world.failingTables.clear();
assert.equal(await refusal(page), 'redirect:/auftraege', 'unassigned employee');
world.tables.job_assignments = [
  {
    id: '6b000000-0000-4000-8000-000000000023',
    organization_id: ORGANIZATION_A,
    job_id: job.id,
    user_id: CALLER_ID,
  },
];
assert.equal(field((await shownElement(page)).props, 'data-testid'), 'field-work-pack');
assert.ok(!world.rpcCalls.some(({ name }) => name === 'get_org_members_for_user'));
