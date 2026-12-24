// Rule test: Inventar's loading screen shows the header buttons its page will
// show. „Preise vom Großhandel holen“ depends on the deployment: production
// offers no wholesaler with prices, the test world does, so the rendered
// comparison in the test world never sees the state without the button. A
// field worker's loading screen holds none of the office's buttons. The file
// spawns itself: the replaced organization stays in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import type { OrgRole } from '@/lib/roles';

const FIXTURE_FLAG = 'INVENTAR_LOADING_SCREEN_FIXTURE';
const PRICES = 'Preise vom Großhandel holen';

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
  const { buildDeploymentFacts } = await import('../../next.config');
  const { offersWholesalerPrices } = await import('@/lib/wholesaler-access/known-wholesalers');

  /** The loading screen as a build for this deployment carries it. */
  function loadingScreen(deployment: 'production' | 'preview', as: OrgRole): string {
    Object.assign(process.env, buildDeploymentFacts({ VERCEL_ENV: deployment }));
    role = as;
    return renderToStaticMarkup(<InventarPageSkeleton />);
  }

  for (const deployment of ['production', 'preview'] as const) {
    const office = loadingScreen(deployment, 'buero');
    assert.equal(
      office.includes(PRICES),
      offersWholesalerPrices({ VERCEL_ENV: deployment }),
      `${deployment}: the loading screen holds the prices button exactly when the page does`,
    );
    assert.ok(office.includes('Artikel anlegen'), `${deployment}: the office's other buttons stay`);
    const fieldWorker = loadingScreen(deployment, 'employee');
    assert.ok(
      fieldWorker.includes('Umlagern') && !office.includes('Umlagern'),
      `${deployment}: only a field worker's screen waits for stock rows`,
    );
    for (const words of [PRICES, 'Artikel anlegen', 'Lager anlegen', 'CSV importieren'])
      assert.ok(!fieldWorker.includes(words), `${deployment}: a field worker never gets „${words}“`);
  }
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test("Inventar's loading screen holds the buttons its page shows in this deployment and for this role", async () => {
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
