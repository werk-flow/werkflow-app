// Rule test: the „Großhändler“ settings load as many wholesalers as the page then shows, and the
// Admin's cards ask for a password where the page's do. Which wholesalers a deployment offers
// depends on it: production offers none and shows the empty state, the test world offers its
// made-up ones, so the rendered comparison never sees production's shape. The build inlines one
// flag per wholesaler, never which (next.config.ts).
import { afterEach, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WholesalerSettingsSkeleton } from '@/components/loading-states/settings-section-skeletons';
import { WHOLESALER_CONNECTION_FIELDS } from '@/components/settings/wholesaler-connection-parts';
import { listKnownWholesalers, wholesalerNeedsPassword } from '@/lib/wholesaler-access/known-wholesalers';
import { buildDeploymentFacts } from '../../next.config';

const EMPTY = 'Noch keine Großhändler verfügbar';
const before = process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS;

afterEach(() => {
  if (before === undefined) delete process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS;
  else process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS = before;
});

/** The loading screen as a build for this deployment carries it. */
function loadingScreen(deployment: 'production' | 'preview', canEdit: boolean): string {
  process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS = buildDeploymentFacts({
    VERCEL_ENV: deployment,
  }).WERKFLOW_WHOLESALER_PASSWORD_FIELDS;
  return renderToStaticMarkup(<WholesalerSettingsSkeleton canEdit={canEdit} />);
}

function count(markup: string, part: string): number {
  return markup.split(part).length - 1;
}

for (const deployment of ['production', 'preview'] as const) {
  const wholesalers = listKnownWholesalers({ VERCEL_ENV: deployment });
  const offered = wholesalers.length;
  const withPassword = wholesalers.filter(wholesalerNeedsPassword).length;
  test(`${deployment}: the „Großhändler“ settings load the ${offered} wholesalers the page shows`, () => {
    const admin = loadingScreen(deployment, true);
    const buero = loadingScreen(deployment, false);
    for (const markup of [admin, buero]) expect(markup.includes(EMPTY)).toBe(offered === 0);
    expect(count(admin, 'data-slot="card"')).toBe(offered);
    expect(count(buero, '<li')).toBe(offered);
    expect(count(admin, WHOLESALER_CONNECTION_FIELDS.password.description)).toBe(withPassword);
  });
}
