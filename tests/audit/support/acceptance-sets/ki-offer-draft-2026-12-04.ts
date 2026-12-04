import { expect, type Locator } from '@playwright/test';
import { kiOfferFor, kiOrganizationFor } from '../../../golden/support/db/ki';
import { dismissDialog } from '../../../golden/support/steps/interaction';
import {
  KI_REPLAY,
  draftOfferWithKi,
  kiDraftLabel,
  kiPanel,
  sendInKiPanel,
} from '../../../golden/support/steps/ki';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#541 of 2026-12-04: „Mit KI erstellen“ on an
 * offer in „Entwurf“, the WerkFlow KI panel with the draft it wrote, the
 * „KI-Entwurf“ label with the free Position still at 0 €, and a run that broke
 * off with the offer left as it was. The offer page before the change is the
 * `angebot` visual reference.
 */
const offerPage = (purpose: string) => async (world: TestWorld) => {
  const offer = await kiOfferFor(await kiOrganizationFor(world), purpose);
  return { route: offer.route };
};

const base = {
  role: 'buero',
  route: '/angebote/[offerId]',
  view: { kind: 'page' },
  account: async (world: TestWorld) => {
    const ki = await kiOrganizationFor(world);
    return { user: ki.users.buero, organizationId: ki.organizationId };
  },
} as const;

/** The panel with the draft it wrote; a later width keeps the open panel. */
async function draftedPanel(scope: Locator): Promise<void> {
  const page = scope.page();
  if (await kiPanel(page).isVisible()) return;
  if (await kiDraftLabel(scope.page()).isVisible()) {
    await page.getByRole('button', { name: KI_REPLAY.offerButton, exact: true }).click();
    await expect(kiPanel(page).getByText(KI_REPLAY.offerTool)).toBeVisible();
    return;
  }
  await draftOfferWithKi(page);
}

/** The offer page with the draft's label, its panel closed; the offer keeps the draft for later widths. */
async function labelledOffer(scope: Locator): Promise<void> {
  const page = scope.page();
  if (!(await kiDraftLabel(scope.page()).isVisible())) {
    await draftOfferWithKi(page);
    await dismissDialog(kiPanel(page));
  }
  await expect(kiDraftLabel(scope.page())).toBeVisible();
  // The label sits under the header facts, below the first screen.
  await kiDraftLabel(scope.page()).scrollIntoViewIfNeeded();
}

/** The panel after a run broke off: the offer behind it stays as it was. */
async function failedRun(scope: Locator): Promise<void> {
  const page = scope.page();
  if (!(await kiPanel(page).isVisible()))
    await page.getByRole('button', { name: KI_REPLAY.offerButton, exact: true }).click();
  // The panel keeps its thread across widths and schemes: the failed run is sent once.
  const failure = kiPanel(page).getByText(KI_REPLAY.offerFailure);
  if ((await failure.count()) === 0) await sendInKiPanel(page, KI_REPLAY.offerFailing);
  await expect(failure).toHaveCount(1);
}

acceptanceSet({
  id: 'ki-offer-draft-2026-12-04',
  captures: [
    {
      ...base,
      id: 'buero-angebot-mit-ki-knopf',
      destination: offerPage('capture-button'),
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
    {
      ...base,
      id: 'buero-angebot-ki-panel-entwurf',
      destination: offerPage('capture-panel'),
      act: draftedPanel,
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
    {
      ...base,
      id: 'buero-angebot-ki-entwurf',
      destination: offerPage('capture-label'),
      act: labelledOffer,
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
    {
      ...base,
      id: 'buero-angebot-ki-abbruch',
      destination: offerPage('capture-failed'),
      act: failedRun,
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
  ],
  standalone: [],
});
