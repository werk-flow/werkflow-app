import type { Locator } from '@playwright/test';
import { createAdminClient } from '../../../golden/support/db/shared';
import { seedArticleWithTerms } from '../../../golden/support/db/inventory';
import { seedInstallationOfferDraft, seedOfferCustomer } from '../../../golden/support/db/offer-journeys';
import { seedLeistung, seedPackage } from '../../../golden/support/db/price-catalog';
import { packagePicker } from '../../../golden/support/steps/angebote';
import { selectFromSearchable } from '../../../golden/support/steps/shared';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

const PACKAGE_NAME = 'Heizungswartung Gas-Brennwert';

/**
 * Haustechnik Sonnenberg's „Heizungswartung Gas-Brennwert“: half a
 * Monteurstunde, 2,5 m Kupferrohr, an archived seal set and a flat fee.
 * Answers its name in this world.
 */
async function seedMaintenancePackage(world: TestWorld): Promise<string> {
  const name = `${PACKAGE_NAME} ${world.runId}`;
  await surfaceFixture(world, 'acceptance.leistungspaket', async () => {
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    const leistungId = await seedLeistung({
      ...actor,
      leistungNumber: `LP-${world.runId}`,
      name: `Monteurstunde ${world.runId}`,
      prices: [{ validFrom: '2020-01-01', salePriceCents: 7250, costRateCents: 4180 }],
    });
    const pipeId = await seedArticleWithTerms({ ...actor, name: `Kupferrohr 15 mm ${world.runId}` });
    const sealsId = await seedArticleWithTerms({ ...actor, name: `Dichtungssatz Brenner ${world.runId}` });
    const packageId = await seedPackage({
      ...actor,
      name,
      lines: [
        { kind: 'leistung', leistungId, quantity: '0.5' },
        { kind: 'article', articleId: pipeId, quantity: '2.5' },
        { kind: 'article', articleId: sealsId, quantity: '1' },
        {
          kind: 'free',
          name: 'Wartungspauschale',
          description: 'Brenner reinigen, Abgasmessung',
          unit: 'flat_rate',
          quantity: '1',
          unitPriceCents: 8950,
          taxRateBasisPoints: 1900,
        },
      ],
    });
    // The seal set is archived after the Paket was saved: the list says so, and an insert leaves it out.
    await createAdminClient()
      .from('inventory_items')
      .update({ is_active: false })
      .eq('organization_id', world.orgId)
      .eq('id', sealsId)
      .throwOnError();
    return packageId;
  });
  return name;
}

const packageList = async (world: TestWorld): Promise<SurfaceDestination> => {
  await seedMaintenancePackage(world);
  return { route: '/angebote/leistungspakete' };
};

const draftOffer = async (world: TestWorld): Promise<SurfaceDestination> => {
  await seedMaintenancePackage(world);
  const offerId = await surfaceFixture(world, 'acceptance.leistungspaket-offer', async () =>
    seedInstallationOfferDraft(
      world,
      'Heizungswartung Lindenhof',
      await seedOfferCustomer(world, 'Hausverwaltung Lindenhof GmbH'),
    ),
  );
  return { route: `/angebote/${offerId}` };
};

/**
 * Picks the Paket under the first Titel once, for the first width, and
 * scrolls the text `shown` finds to the middle of the screen.
 */
function insertPackage(shown: (scope: Locator) => Locator) {
  return async (scope: Locator, world: TestWorld): Promise<void> => {
    const page = scope.page();
    const notice = scope.getByText(/^Nicht übernommen: /);
    if (!(await notice.isVisible())) {
      await selectFromSearchable(page, packagePicker(page, 1), `${PACKAGE_NAME} ${world.runId}`, {
        searchFirst: true,
      });
    }
    await shown(scope).evaluate((element) => element.scrollIntoView({ block: 'center' }));
  };
}

/**
 * werk-flow/werkflow-planning#387 of 2026-12-03: „Angebote“ → „Leistungspakete“
 * empty and filled, its dialog and loading state, and „Leistungspaket
 * einfügen“ in a draft offer's editor, for Admin and Büro. The list reads with
 * the page, so its failed read is the server render's RegionLoadError, which
 * no browser capture can force (acceptance-state-plan.ts). A field worker
 * reaches neither page (lib/testing/fixtures/leistungen-page-access.ts).
 */
function roleCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const screen = { role, widths: [1280, 375], schemes: ['light', 'dark'] } as const;
  const list = { ...screen, route: '/angebote/leistungspakete' } as const;
  return [
    { id: `${role}-leistungspakete`, ...list, view: { kind: 'page' }, destination: packageList },
    {
      id: stateCaptureId(`${role}-leistungspakete`, 'loading'),
      ...list,
      view: { kind: 'page' },
      destination: packageList,
      state: 'loading',
    },
    {
      id: `${role}-leistungspaket-dialog`,
      ...list,
      view: { kind: 'dialog', opener: 'commercial.leistungspaket' },
      destination: packageList,
    },
    {
      id: `${role}-angebot-paket-eingefuegt`,
      ...screen,
      route: '/angebote/[offerId]',
      view: { kind: 'page' },
      destination: draftOffer,
      // The note on the archived seal set under the Titel's last inserted Position.
      act: insertPackage((scope) => scope.getByText(/^Nicht übernommen: /)),
    },
    {
      id: `${role}-angebot-paket-position`,
      ...screen,
      route: '/angebote/[offerId]',
      view: { kind: 'page' },
      destination: draftOffer,
      // The first inserted Position with the Paket and version it came from.
      act: insertPackage((scope) => scope.getByText(/^Aus Leistungspaket /).first()),
    },
  ];
}

acceptanceSet({
  id: 'leistungspakete-2026-12-03',
  captures: [
    {
      id: 'admin-leistungspakete-leer',
      role: 'admin',
      route: '/angebote/leistungspakete',
      widths: [1280, 375],
      schemes: ['light', 'dark'],
      view: { kind: 'page' },
      session: 'outsider',
    },
    ...roleCaptures('admin'),
    ...roleCaptures('buero'),
  ],
  standalone: [],
});
