import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree, shownElement } from './page-render';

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
const world = await installPageWorld({ projects: [project] });
let membersFail = false;
world.rpc = ({ name }) => {
  if (name === 'read_work_lead_scope') return { data: { projectIds: [], jobIds: [] }, error: null };
  if (name === 'get_org_members_for_user' && membersFail)
    return { data: null, error: { message: 'unavailable' } };
  return { data: null, error: null };
};

// Capture the real retry button. Its route refresh renders the server page again.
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
const { ProjectDetailContent } = await import('@/components/auftraege/project-detail/project-detail-content');
const { RegionLoadError } = await import('@/components/shared/region-load-error');
const page = () => Page({ params: Promise.resolve({ projectNumber: project.project_number }) });

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  for (const table of ['projects', 'jobs']) {
    world.failingTables.add(table);
    const root = await shownElement(page);
    click = undefined;
    const html = renderToStaticMarkup(root);
    assert.match(html, /data-pattern="record-page"/, 'the project read failure lost its record frame');
    assert.match(html, /href="\/auftraege"/);
    assert.match(html, /role="alert"/);
    assert.match(html, /Das Projekt konnte nicht geladen werden/);
    assert.match(html, /<h1[^>]*>.*data-slot="skeleton".*<\/h1>/);
    assert.equal(field(root.props, 'fallback'), '', 'a navigation preview must not supply the title');
    for (const value of [project.project_number, project.name, project.description, project.id])
      assert.ok(!html.includes(value), 'the failed read exposed project data');
    assert.match(html, /<button[^>]*>.*Erneut versuchen<\/button>/);
    assert.equal(html.match(/<button\b/g)?.length, 1, 'only retry is available');

    world.failingTables.clear();
    assert.ok(typeof click === 'function', 'the retry button needs a handler');
    click();
    assert.equal(refreshes.length, 1, 'retry must refresh the route once');
    const recovered = (await refreshes.pop())?.find((element) => element.type === ProjectDetailContent);
    assert.ok(recovered, 'retry must restore the project');
    assert.equal(field(recovered.props, 'project', 'name'), project.name);
  }

  membersFail = true;
  const partial = (await renderTree(page)).find((element) => element.type === ProjectDetailContent);
  assert.ok(partial, 'a failed member read must keep the project open');
  assert.equal(field(partial.props, 'members'), null);
  membersFail = false;
  signInAs(world, role, ORGANIZATION_B);
  assert.equal(await refusal(page), 'route-redirect:/auftraege');
}

signInAs(world, 'employee');
world.failingTables.add('projects');
assert.equal((await shownElement(page)).type, RegionLoadError);
world.failingTables.clear();
assert.equal(await refusal(page), 'route-redirect:/auftraege', 'unassigned employee');
