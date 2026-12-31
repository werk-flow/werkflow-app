// The real Wochenzahlen page and its reader over the in-memory database: Büro
// and a field worker are sent to the dashboard before any database read and
// find no entry in the navigation, and the reader refuses them on its own;
// Admin reads the numbers of the organization of its own membership, also
// when the cookie names another organization. A failed read keeps the heading
// and offers the retry in the numbers' place, never an empty week; a caller
// the reader refuses gets no page at all. The background read of Admin's
// start page answers through the same reader: it refuses the same callers and
// an input that names a foreign organization.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { isValidElement } from 'react';
import { ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from './page-render';

const WEEK = {
  weekStart: '2026-11-09',
  lastDay: '2026-11-15',
  overdue: {
    followUps: 1,
    requestCallbacks: 0,
    maintenance: 2,
    staleRequests: 0,
    waitingHandovers: 1,
    blockerReviews: 0,
  },
  handover: { released: 2, medianWorkdays: 1.5, withinTwoWorkdays: 1 },
  workReports: { finished: 3, withReport: 2 },
  timeCapture: { entries: 40, byEmployee: 36 },
};

const world = await installPageWorld({});
let readFails = false;
world.rpc = ({ name }) =>
  name === 'read_weekly_outcome_numbers'
    ? readFails
      ? { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }
      : { data: [WEEK], error: null }
    : { data: null, error: null };

const { default: KennzahlenPage } = await import('@/app/(app)/kennzahlen/page');
const { readWeeklyOutcomeNumbers } = await import('@/lib/weekly-numbers/reads');
const { ListPage, ListPageContent } = await import('@/components/shared/list-page');
const { WeeklyNumbersPage } = await import('@/components/kennzahlen/weekly-numbers-page');
const { WeeklyNumbersView } = await import('@/components/kennzahlen/weekly-numbers-view');
const { navItemsFor } = await import('@/components/sidebar/sidebar-nav-items');
const { GET } = await import('@/app/api/background-read/route');
const page = () => KennzahlenPage();

/** The start page's read as the browser sends it, with the database calls it made. */
async function backgroundRead(organizationId: string) {
  world.rpcCalls.length = 0;
  const query = new URLSearchParams({
    kind: 'weekly-outcome-numbers',
    input: JSON.stringify({ organizationId }),
  });
  const response = await GET(new Request(`http://localhost/api/background-read?${query}`));
  const body: unknown = await response.json();
  return {
    status: response.status,
    body,
    organizations: world.rpcCalls
      .filter((call) => call.name === 'read_weekly_outcome_numbers')
      .map((call) => call.args.p_organization_id),
  };
}
const refused = (status: number, error: string) => ({
  status,
  body: { success: false, error },
  organizations: [],
});

for (const role of ['buero', 'employee'] as const) {
  signInAs(world, role);
  world.adminClientRequests = 0;
  assert.equal(await refusal(page), 'redirect:/dashboard', `the page opened for ${role}`);
  assert.deepEqual(await readWeeklyOutcomeNumbers(), { success: false, error: 'not_authorized' });
  assert.equal(world.adminClientRequests, 0, `a refused ${role} reached the database`);
  assert.deepEqual(await backgroundRead(ORGANIZATION_A), refused(403, 'not_authorized'), role);
  assert.deepEqual(await backgroundRead(ORGANIZATION_B), refused(403, 'organization_changed'), role);
  assert.ok(
    !navItemsFor(role).some((item) => item.href === '/kennzahlen'),
    `the ${role} navigation shows Wochenzahlen`,
  );
}

signInAs(world, null);
world.callerId = null;
assert.deepEqual(await readWeeklyOutcomeNumbers(), { success: false, error: 'not_authenticated' });
assert.deepEqual(await backgroundRead(ORGANIZATION_A), refused(401, 'not_authenticated'));

signInAs(world, 'admin');
world.activeOrganizationCookie = ORGANIZATION_B;
world.rpcCalls.length = 0;
/** What the page shows: its title, the sentence below it and the region of the numbers. */
async function shownPage() {
  const elements = await renderTree(page, new Set([WeeklyNumbersPage]));
  const find = (type: unknown) => elements.find((element) => element.type === type);
  return {
    title: field(find(ListPage), 'props', 'title'),
    summary: field(find(ListPage), 'props', 'summary'),
    results: field(find(ListPageContent), 'props', 'results'),
  };
}
const loaded = await shownPage();
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_week_count]),
  [['read_weekly_outcome_numbers', ORGANIZATION_A, 12]],
  'the reader read another organization than the admin’s own membership',
);
const view = field(loaded.results, 'content');
assert.ok(isValidElement(view) && view.type === WeeklyNumbersView, 'the numbers are not in the results');
assert.deepEqual(field(view, 'props', 'weeks'), [WEEK]);
assert.equal(loaded.summary, 'Die ganze Firma, KW 46 bis KW 46 · nie für einzelne Personen');
assert.ok(navItemsFor('admin').some((item) => item.href === '/kennzahlen'));

assert.deepEqual(await backgroundRead(ORGANIZATION_B), refused(403, 'organization_changed'));
assert.deepEqual(await backgroundRead(ORGANIZATION_A), {
  status: 200,
  body: { success: true, weeks: [WEEK] },
  organizations: [ORGANIZATION_A],
});

readFails = true;
assert.deepEqual(await backgroundRead(ORGANIZATION_A), {
  status: 500,
  body: { success: false, error: 'load_failed' },
  organizations: [ORGANIZATION_A],
});
assert.deepEqual(
  await shownPage(),
  {
    title: 'Wochenzahlen',
    summary: 'Die Zahlen der ganzen Firma aus den letzten 12 Wochen, nie für einzelne Personen.',
    results: { kind: 'failed', message: 'Die Wochenzahlen konnten nicht geladen werden' },
  },
  'a failed read lost the heading or its retry',
);

// The caller can lose the session or the role between the page's check and the reader's own.
for (const error of ['not_authenticated', 'no_active_org', 'not_authorized']) {
  mock.module('@/lib/weekly-numbers/reads', () => ({
    readWeeklyOutcomeNumbers: async () => ({ success: false, error }),
  }));
  await assert.rejects(
    renderTree(page),
    new RegExp(`^Error: Failed to load weekly numbers: ${error}$`),
    `the page rendered for a caller the reader refused: ${error}`,
  );
}
