import { expect, type Locator } from '@playwright/test';
import type { SkontoTier } from '../../../../lib/offers/skonto-tiers';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { seedDecidedOffer } from '../../../golden/support/db/offer-decisions';
import { convertedJobNumber } from '../../../golden/support/db/order-extras';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type OpenSet } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// werk-flow/werkflow-planning#821: „Annahme erfassen“ asks which „Skonto für
// Anzahlung“ tier the customer ticked, the recorded Annahme names it, and the
// work converted from it shows that one tier beside its Auftragsumfang. Each
// state owns its offer, named after a street no other set uses. The dialog
// before the change is the round capture of `commercial.offer-acceptance`,
// whose offer carries no tiers. werk-flow/werkflow-planning#834 adds
// „Keine Stufe angekreuzt“: picked in the dialog, named on the accepted offer,
// and the converted work without Skonto für Anzahlung.

const TIERS: readonly SkontoTier[] = [
  { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
  { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
];
const FIFTY: SkontoTier = { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 };
const OPEN = 'Heizung Quittenweg';
const ACCEPTED = 'Bad Quittenweg';
const ORDERED = 'Lüftung Quittenweg';
const ACCEPTED_NONE = 'Bad Sanddornweg';
const ORDERED_NONE = 'Lüftung Sanddornweg';

async function openOffer(world: TestWorld): Promise<SurfaceDestination> {
  const offerId = await surfaceFixture(world, 'acceptance.annahme-skonto-tier.open', () =>
    seedDecidedOffer(world, OPEN, 'offen', TIERS),
  );
  return { route: `/angebote/${offerId}`, heading: `${OPEN} ${world.runId}` };
}

async function acceptedOffer(world: TestWorld): Promise<SurfaceDestination> {
  const offerId = await surfaceFixture(world, 'acceptance.annahme-skonto-tier.accepted', () =>
    seedDecidedOffer(world, ACCEPTED, 'angenommen', TIERS, FIFTY),
  );
  return { route: `/angebote/${offerId}`, heading: `${ACCEPTED} ${world.runId}` };
}

async function orderedJob(world: TestWorld): Promise<SurfaceDestination> {
  const jobNumber = await surfaceFixture(world, 'acceptance.annahme-skonto-tier.ordered', async () =>
    convertedJobNumber(world, await seedConvertedOffer(world, ORDERED, TIERS, FIFTY)),
  );
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: `${ORDERED} ${world.runId}` };
}

async function acceptedNoneTicked(world: TestWorld): Promise<SurfaceDestination> {
  const offerId = await surfaceFixture(world, 'acceptance.annahme-skonto-tier.accepted-none', () =>
    seedDecidedOffer(world, ACCEPTED_NONE, 'angenommen', TIERS, 'keine'),
  );
  return { route: `/angebote/${offerId}`, heading: `${ACCEPTED_NONE} ${world.runId}` };
}

async function orderedNoneTicked(world: TestWorld): Promise<SurfaceDestination> {
  const jobNumber = await surfaceFixture(world, 'acceptance.annahme-skonto-tier.ordered-none', async () =>
    convertedJobNumber(world, await seedConvertedOffer(world, ORDERED_NONE, TIERS, 'keine')),
  );
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: `${ORDERED_NONE} ${world.runId}` };
}

/**
 * „Keine Stufe angekreuzt“ picked in the Annahme dialog's „Skonto für Anzahlung“. Each width runs this
 * again in the same dialog, which keeps the pick.
 */
async function noneTicked(scope: Locator): Promise<void> {
  const tier = scope.getByRole('combobox', { name: 'Skonto für Anzahlung' });
  await tier.scrollIntoViewIfNeeded();
  if (!(await tier.textContent())?.includes('Keine Stufe angekreuzt')) {
    await tier.click();
    await scope.page().getByRole('option', { name: 'Keine Stufe angekreuzt', exact: true }).click();
  }
  await expect(tier).toHaveText('Keine Stufe angekreuzt');
}

/** Scrolls the Annahme dialog to its „Skonto für Anzahlung“. */
async function showTier(scope: Locator): Promise<void> {
  await scope.getByRole('combobox', { name: 'Skonto für Anzahlung' }).scrollIntoViewIfNeeded();
}

/**
 * Every field filled but the tier: „Annahme erfassen“ marks and focuses only
 * „Skonto für Anzahlung“. Each width runs this again in the same dialog.
 */
async function missingTier(scope: Locator): Promise<void> {
  const page = scope.page();
  await scope.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
  const channel = scope.getByRole('combobox', { name: 'Angenommen per' });
  if ((await channel.textContent())?.includes('Auswählen')) {
    await channel.click();
    await page.getByRole('option', { name: 'Unterschriebenes Angebot', exact: true }).click();
  }
  await scope.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  await expect(scope.getByText('Wähle die Stufe, die der Kunde angekreuzt hat.')).toBeVisible();
  await expect(scope.getByRole('combobox', { name: 'Skonto für Anzahlung' })).toBeFocused();
}

function roleCaptures(role: 'admin' | 'buero'): OpenSet['captures'] {
  const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
  const open = { role, route: '/angebote/[offerId]', destination: openOffer, ...both } as const;
  const dialog = { kind: 'dialog', opener: 'commercial.offer-acceptance' } as const;
  return [
    { id: `${role}-annahme-stufe`, ...open, view: dialog, act: showTier },
    { id: `${role}-annahme-stufe-fehler`, ...open, view: dialog, act: missingTier },
    { id: `${role}-annahme-keine-stufe`, ...open, view: dialog, act: noneTicked },
    {
      id: `${role}-annahme-keine-stufe-erfasst`,
      role,
      route: '/angebote/[offerId]',
      destination: acceptedNoneTicked,
      ...both,
      view: { kind: 'page' },
      reveal: 'Auftragsumfang',
    },
    {
      id: `${role}-auftrag-ohne-skonto`,
      role,
      route: '/auftraege/[jobNumber]',
      destination: orderedNoneTicked,
      ...both,
      view: { kind: 'page' },
      reveal: 'Auftragsumfang',
    },
    {
      id: `${role}-annahme-erfasst`,
      role,
      route: '/angebote/[offerId]',
      destination: acceptedOffer,
      ...both,
      view: { kind: 'page' },
      reveal: 'Auftragsumfang',
    },
    {
      id: `${role}-auftrag-stufe`,
      role,
      route: '/auftraege/[jobNumber]',
      destination: orderedJob,
      ...both,
      view: { kind: 'page' },
      reveal: 'Auftragsumfang',
    },
  ];
}

acceptanceSet({
  id: 'annahme-skonto-tier-2026-12-04',
  captures: [...roleCaptures('admin'), ...roleCaptures('buero')],
  standalone: [],
});
