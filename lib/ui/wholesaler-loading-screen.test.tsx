// Rule test: the „Großhändler“ settings load as many wholesalers as the page then shows. Which
// wholesalers a deployment offers depends on it: production offers none and shows the empty
// state, the test world offers its made-up ones, so the rendered comparison never sees
// production's shape. The build inlines the count only (next.config.ts).
import { afterEach, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WholesalerSettingsSkeleton } from '@/components/loading-states/settings-section-skeletons';
import { listKnownWholesalers } from '@/lib/wholesaler-access/known-wholesalers';
import { buildDeploymentFacts } from '../../next.config';

const EMPTY = 'Noch keine Großhändler verfügbar';
const before = process.env.WERKFLOW_WHOLESALER_COUNT;

afterEach(() => {
  if (before === undefined) delete process.env.WERKFLOW_WHOLESALER_COUNT;
  else process.env.WERKFLOW_WHOLESALER_COUNT = before;
});

/** The loading screen as a build for this deployment carries it. */
function loadingScreen(deployment: 'production' | 'preview', canEdit: boolean): string {
  process.env.WERKFLOW_WHOLESALER_COUNT = buildDeploymentFacts({
    VERCEL_ENV: deployment,
  }).WERKFLOW_WHOLESALER_COUNT;
  return renderToStaticMarkup(<WholesalerSettingsSkeleton canEdit={canEdit} />);
}

function count(markup: string, part: string): number {
  return markup.split(part).length - 1;
}

for (const deployment of ['production', 'preview'] as const) {
  const offered = listKnownWholesalers({ VERCEL_ENV: deployment }).length;
  test(`${deployment}: the „Großhändler“ settings load the ${offered} wholesalers the page shows`, () => {
    const admin = loadingScreen(deployment, true);
    const buero = loadingScreen(deployment, false);
    for (const markup of [admin, buero]) expect(markup.includes(EMPTY)).toBe(offered === 0);
    expect(count(admin, 'data-slot="card"')).toBe(offered);
    expect(count(buero, '<li')).toBe(offered);
  });
}
