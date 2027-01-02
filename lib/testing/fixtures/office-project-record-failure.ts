import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from './page-render';

const project = {
  id: '6b000000-0000-4000-8000-000000000022',
  organization_id: ORGANIZATION_A,
  project_number: 'P-2026-029',
  name: 'Heizzentrale Nord',
  description: 'Vor Ort klingeln',
  client_id: null,
  site_id: null,
  contact_id: null,
  created_by: CALLER_ID,
};
const job = {
  id: '6b000000-0000-4000-8000-000000000025',
  organization_id: ORGANIZATION_A,
  project_id: project.id,
  job_number: 'A-2026-030',
  title: 'Pumpe tauschen',
  execution_state: 'not_started',
  status: 'nicht_bearbeitet',
  priority: 'mittel',
};
const world = await installPageWorld({ projects: [project] });
let membersFail = false;
world.rpc = ({ name }) => {
  if (name === 'read_work_lead_scope') return { data: { projectIds: [], jobIds: [] }, error: null };
  if (name === 'get_org_members_for_user' && membersFail)
    return { data: null, error: { message: 'unavailable' } };
  return { data: null, error: null };
};

// Capture the rendered button's handler. A router refresh runs the actual page again.
let click: unknown;
const refreshes: ReturnType<typeof renderTree>[] = [];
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
    refresh: () => refreshes.push(renderTree(page)),
  }),
}));
const { default: Page } = await import('@/app/(app)/auftraege/projekt/[projectNumber]/(page)/page');
const { OfficeProjectPage } = await import('@/components/auftraege/project-detail/office-project-loader');
const { ProjectDetailContent } = await import('@/components/auftraege/project-detail/project-detail-content');
const { RegionLoadError } = await import('@/components/shared/region-load-error');
const page = () => Page({ params: Promise.resolve({ projectNumber: project.project_number }) });
const officePage = async () => (await renderTree(page)).find((element) => element.type === OfficeProjectPage);

async function failedRecord() {
  const root = await officePage();
  assert.ok(root, 'only this page can keep the last read of the project');
  click = undefined;
  const html = renderToStaticMarkup(root);
  assert.match(html, /data-pattern="record-page"/, 'the failure lost the project frame');
  assert.match(html, /href="\/auftraege"/, 'no path back to the list');
  assert.match(html, /role="alert"/);
  assert.match(html, /Das Projekt konnte nicht geladen werden/);
  assert.match(html, /<h1[^>]*>.*data-slot="skeleton".*<\/h1>/);
  for (const value of [project.project_number, project.name, project.description, project.id])
    assert.ok(!html.includes(value), 'the failed read exposed project data');
  assert.match(html, /<button[^>]*>.*Erneut versuchen<\/button>/);
  assert.equal(html.match(/<button\b/g)?.length, 1, 'only retry is available');
}

async function retryRecord() {
  assert.ok(typeof click === 'function', 'the retry button needs a handler');
  click();
  assert.equal(refreshes.length, 1, 'retry must refresh the route once');
  const recovered = (await refreshes.pop())?.find((element) => element.type === OfficeProjectPage);
  assert.ok(recovered, 'retry must restore the project');
  assert.equal(field(recovered.props, 'content', 'project', 'name'), project.name);
}

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  for (const table of ['projects', 'jobs']) {
    world.failingTables.add(table);
    await failedRecord();
    world.failingTables.clear();
    await retryRecord();
  }
  membersFail = true;
  const partial = await officePage();
  assert.ok(partial, 'a failed member read must keep the project open');
  assert.equal(field(partial.props, 'content', 'members'), null, 'the picker must learn of the failure');
  membersFail = false;
  signInAs(world, role, ORGANIZATION_B);
  assert.equal(await refusal(page), 'route-redirect:/auftraege');
}

signInAs(world, 'employee');
world.failingTables.add('projects');
const refused = await renderTree(page);
assert.ok(
  refused.some((element) => element.type === RegionLoadError),
  'an employee must see the failure',
);
assert.ok(!refused.some((element) => element.type === OfficeProjectPage), 'an employee gets no office frame');
world.failingTables.clear();
assert.equal(await refusal(page), 'route-redirect:/auftraege', 'unassigned employee');

// An assigned employee gets the employee's page, without what only the office may read.
world.tables.jobs = [job];
world.tables.job_assignments = [
  {
    id: '6b000000-0000-4000-8000-000000000026',
    organization_id: ORGANIZATION_A,
    job_id: job.id,
    user_id: CALLER_ID,
    // The in-memory database has no joins, so the filter column of the access check stands here.
    'jobs.project_id': project.id,
  },
];
world.rpcCalls.length = 0;
const shown = await renderTree(page);
assert.ok(
  !shown.some((element) => element.type === OfficeProjectPage),
  'the office page reached an employee',
);
const own = shown.find((element) => element.type === ProjectDetailContent);
assert.ok(own, 'an assigned employee must see the project');
const content = field(own.props, 'content');
assert.equal(field(content, 'project', 'id'), project.id);
for (const props of [own.props, content]) {
  assert.ok(props && typeof props === 'object');
  for (const office of ['officeFacts', 'originRequest', 'workLeadPanel'])
    assert.ok(!Object.hasOwn(props, office), `${office} is for the office`);
}
assert.ok(!world.rpcCalls.some(({ name }) => name === 'get_org_members_for_user'));
