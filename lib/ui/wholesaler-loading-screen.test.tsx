// Rule test: the „Großhändler“ settings load as many wholesalers as the page then shows, and the
// Admin's forms ask for a password where the page's do. Which wholesalers a deployment offers
// depends on it: production offers none and shows the empty state, the test world offers its
// made-up ones, so the rendered comparison never sees production's shape. The build inlines one
// flag per wholesaler, never which (next.config.ts). The file spawns itself: the replaced
// settings header, which needs the signed-in shell, stays in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import { NO_WHOLESALERS } from '@/components/settings/no-wholesalers';
import { WHOLESALER_CONNECTION_FIELDS } from '@/components/settings/wholesaler-connection-parts';
import { listKnownWholesalers, wholesalerNeedsPassword } from '@/lib/wholesaler-access/known-wholesalers';
import { buildDeploymentFacts } from '../../next.config';

const FIXTURE_FLAG = 'WHOLESALER_LOADING_SCREEN_FIXTURE';

function count(markup: string, part: string): number {
  return markup.split(part).length - 1;
}

async function runFixture(): Promise<void> {
  mock.module('@/components/settings/use-settings-header', () => ({
    useSettingsHeader: () => ({ title: 'Großhändler', nav: null }),
  }));
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { WholesalerSettingsSkeleton } = await import(
    '@/components/loading-states/wholesaler-settings-skeleton'
  );
  for (const deployment of ['production', 'preview'] as const) {
    const facts = buildDeploymentFacts({ VERCEL_ENV: deployment });
    process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS = facts.WERKFLOW_WHOLESALER_PASSWORD_FIELDS;
    const wholesalers = listKnownWholesalers({ VERCEL_ENV: deployment });
    const offered = wholesalers.length;
    const admin = renderToStaticMarkup(<WholesalerSettingsSkeleton canEdit />);
    const buero = renderToStaticMarkup(<WholesalerSettingsSkeleton canEdit={false} />);
    for (const markup of [admin, buero])
      assert.equal(markup.includes(NO_WHOLESALERS.title), offered === 0, `${deployment}: the empty state`);
    assert.equal(count(admin, 'data-slot="form-group"'), offered, `${deployment}: the Admin's forms`);
    assert.equal(count(buero, '<li'), offered, `${deployment}: Büro's rows`);
    assert.equal(
      count(admin, WHOLESALER_CONNECTION_FIELDS.password.description),
      wholesalers.filter(wholesalerNeedsPassword).length,
      `${deployment}: the password fields`,
    );
  }
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test('the „Großhändler“ settings load the wholesalers the page then shows', async () => {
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
