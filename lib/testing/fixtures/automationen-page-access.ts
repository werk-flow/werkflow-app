// The real page `/automationen` over the in-memory database: a field worker is sent to the dashboard before any
// database read; an organization without the release gets the not-found page and no row of the feature is read;
// Admin and Büro of a released organization get its own customers.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from './page-render';
import { photoCaseRow } from './photo-case-rows';

const world = await installPageWorld({
  automation_releases: [{ organization_id: ORGANIZATION_B }],
  photo_cases: [
    photoCaseRow('12761000-0000-4000-8000-000000000001', ORGANIZATION_A),
    photoCaseRow('12761000-0000-4000-8000-000000000009', ORGANIZATION_B),
  ],
});
const { default: AutomationenPage } = await import('@/app/(app)/automationen/page');
const { AutomationsContent } = await import('@/components/automationen/automations-content');
const page = () => AutomationenPage({ searchParams: Promise.resolve({}) });

signInAs(world, 'employee');
world.adminClientRequests = 0;
assert.equal(await refusal(page), 'redirect:/dashboard', 'the page opened for a field worker');
assert.equal(world.adminClientRequests, 0, 'a refused field worker reached the database');

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.adminClientRequests = 0;
  assert.equal(await refusal(page), 'notFound', `the page opened for ${role} without the release`);
  assert.equal(world.adminClientRequests, 1, `${role} without the release read more than the release`);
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
