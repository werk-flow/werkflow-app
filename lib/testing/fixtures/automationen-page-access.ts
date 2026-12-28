// The real pages `/automationen` and `/automationen/[caseId]` over the in-memory database: a field worker is sent to the dashboard before any
// database read; an organization without the release gets the not-found page and no row of the feature is read;
// Admin and Büro of a released organization get its own customers.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from './page-render';
import { photoCaseProgressRow, photoCaseRow } from './photo-case-rows';

const world = await installPageWorld({
  automation_releases: [{ organization_id: ORGANIZATION_B }],
  photo_case_progress: [
    photoCaseProgressRow(photoCaseRow('12761000-0000-4000-8000-000000000001', ORGANIZATION_A)),
    photoCaseProgressRow(photoCaseRow('12761000-0000-4000-8000-000000000009', ORGANIZATION_B)),
  ],
});
const { default: AutomationenPage } = await import('@/app/(app)/automationen/(page)/page');
const { AutomationsContent } = await import('@/components/automationen/automations-content');
const { default: AutomationCasePage } = await import('@/app/(app)/automationen/[caseId]/page');
const { CaseContent } = await import('@/components/automationen/case-content');
const page = () => AutomationenPage({ searchParams: Promise.resolve({}) });
const OWN_CASE = '12761000-0000-4000-8000-000000000001';
const FOREIGN_CASE = '12761000-0000-4000-8000-000000000009';
const casePage = (caseId: string) => () => AutomationCasePage({ params: Promise.resolve({ caseId }) });
const pages = [page, casePage(OWN_CASE)];

signInAs(world, 'employee');
world.adminClientRequests = 0;
for (const refused of pages)
  assert.equal(await refusal(refused), 'redirect:/dashboard', 'the page opened for a field worker');
assert.equal(world.adminClientRequests, 0, 'a refused field worker reached the database');

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  for (const refused of pages) {
    world.adminClientRequests = 0;
    assert.equal(await refusal(refused), 'notFound', `the page opened for ${role} without the release`);
    assert.equal(world.adminClientRequests, 1, `${role} without the release read more than the release`);
  }
}

world.tables.automation_releases = [{ organization_id: ORGANIZATION_A }];
const content = (await renderTree(page)).find((element) => element.type === AutomationsContent);
const entries = field(content, 'props', 'data', 'entries');
assert.ok(Array.isArray(entries));
assert.deepEqual(
  entries.map((entry: unknown) => field(entry, 'customerName')),
  ['Kundin 1'],
  'the page shows another organization’s customers',
);

// One case: the organization's own opens, another organization's and an unknown address do not exist.
const shown = (await renderTree(casePage(OWN_CASE))).find((element) => element.type === CaseContent);
assert.equal(field(shown, 'props', 'data', 'customerName'), 'Kundin 1');
for (const caseId of [FOREIGN_CASE, 'K-1']) assert.equal(await refusal(casePage(caseId)), 'notFound');
