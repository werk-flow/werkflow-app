// Rule test: Inventar's loading screen follows the caller's role. The office
// waits for its button, its figures and its tabs, a field worker for stock rows
// and for none of the office's controls. The file spawns itself: the replaced
// organization stays in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { OrgRole } from '@/lib/roles';

const FIXTURE_FLAG = 'INVENTAR_LOADING_SCREEN_FIXTURE';
const OFFICE_ONLY = ['Artikel anlegen', 'Geplante Artikel', 'Unterdeckt', 'Bestellungen', 'Typ:'];

async function runFixture(): Promise<void> {
  let role: OrgRole = 'buero';
  // The organization context names its server actions; nothing here calls them.
  mock.module('server-only', () => ({}));
  const organization = await import('@/components/organization/organization-context');
  mock.module('@/components/organization/organization-context', () => ({
    ...organization,
    useOrganization: () => ({ activeOrg: { orgId: 'org-1', role } }),
  }));
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { InventarPageSkeleton } = await import('@/components/loading-states/inventar-page-skeleton');
  const waiting = (search = '') =>
    renderToStaticMarkup(
      <SearchParamsContext.Provider value={new URLSearchParams(search)}>
        <InventarPageSkeleton />
      </SearchParamsContext.Provider>,
    );

  for (const office of ['admin', 'buero'] as const) {
    role = office;
    const screen = waiting();
    for (const words of OFFICE_ONLY) assert.ok(screen.includes(words), `${office} waits for „${words}“`);
    assert.ok(screen.includes('Umlagern'), `${office} waits for transfers beside the stock`);
  }
  // These two bring their own filters, so the articles' row would jump away.
  for (const tab of ['movements', 'orders'])
    assert.ok(!waiting(`tab=${tab}`).includes('Typ:'), `${tab} waits for no article filters`);
  for (const column of ['Zeitpunkt', 'Vorher', 'Danach', 'Grund'])
    assert.ok(waiting('tab=movements').includes(column), `the movements wait for the column „${column}“`);
  for (const label of ['Bewegung:', 'Person:', 'Zeitraum:'])
    assert.ok(waiting('tab=movements').includes(label), 'missing movement control ' + label);
  const orders = waiting('tab=orders');
  for (const label of ['Bestellung anlegen', 'Im Shop bestellen', 'Status:', 'Großhändler:', 'Kommission'])
    assert.ok(orders.includes(label), 'missing order part ' + label);
  assert.ok(!orders.includes('Empfangene Warenkörbe'), 'orders reserve no space for optional baskets');
  assert.ok(waiting('tab=planned').includes('Offen geplant'), 'the planned articles wait for their table');
  assert.ok(waiting('tab=locations').includes('Lager anlegen'), 'the places wait for their button');
  role = 'employee';
  const fieldWorker = waiting('tab=orders');
  assert.match(fieldWorker, /<section[^>]*aria-label="Lager"/, 'loading announces no invented place');
  assert.ok(fieldWorker.includes('Umlagern'), 'a field worker waits for stock rows');
  for (const words of OFFICE_ONLY)
    assert.ok(!fieldWorker.includes(words), `a field worker never gets „${words}“`);
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test("Inventar's loading screen holds what its page shows this role", async () => {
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
