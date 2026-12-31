import { expect, type Locator } from '@playwright/test';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import {
  convertedJobNumber,
  seedExtraOffer,
  seedOrderExtra,
  seedTimeAndMaterialExtra,
} from '../../../golden/support/db/order-extras';
import {
  openWorkArtifact,
  workArtifactDialog,
} from '../../../golden/support/spec-helpers/work-artifact-dialog';
import { fieldPackTab } from '../../../golden/support/steps/work-field-pack';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { surfaceFixture } from '../surface-fixtures';

// werk-flow/werkflow-planning#390: a Nachtrag on a converted job, and #391:
// its Nachtragsangebot and the job's Auftragsumfang with the released change.
// Each state owns its job, named after a tree no other set or opener uses.
const REPORTED = 'Nachtrag Ebereschenweg';
const EMPTY = 'Auftrag Ebereschenweg ohne Nachtrag';
const OFFERED = 'Nachtragsangebot Ebereschenweg';
const RELEASED = 'Nachtrag Ebereschenweg freigegeben';
const TIME_AND_MATERIAL = 'Nachtrag Ebereschenweg nach Aufwand';

/** The job whose Nachtrag's Nachtragsangebot was accepted and released. */
async function releasedJobPage(world: TestWorld) {
  const jobNumber = await surfaceFixture(world, 'acceptance.order-extras.released', async () => {
    const seeded = await seedExtraOffer(world, RELEASED, 'freigegeben');
    return seeded.jobNumber;
  });
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: `${RELEASED} ${world.runId}` };
}

/** The job whose Nachtrag was agreed „nach Aufwand“ and released (werk-flow/werkflow-planning#755). */
async function timeAndMaterialJobPage(world: TestWorld) {
  const jobNumber = await surfaceFixture(world, 'acceptance.order-extras.nach-aufwand', () =>
    seedTimeAndMaterialExtra(world, TIME_AND_MATERIAL),
  );
  return {
    route: `/auftraege/${encodeURIComponent(jobNumber)}`,
    heading: `${TIME_AND_MATERIAL} ${world.runId}`,
  };
}

/** Brings the office's change „nach Aufwand“ with its frozen rates into view. */
async function showRates(scope: Locator): Promise<void> {
  const rates = scope.getByText(/^Sätze vom /).first();
  await rates.scrollIntoViewIfNeeded();
  await expect(rates).toBeVisible();
}

/** The draft Nachtragsangebot, priced in the offer editor. */
async function extraOfferPage(world: TestWorld) {
  const offerId = await surfaceFixture(world, 'acceptance.order-extras.offered', async () => {
    const seeded = await seedExtraOffer(world, OFFERED, 'entwurf');
    return seeded.offerId;
  });
  return { route: `/angebote/${offerId}`, heading: 'Nachtrag: Zusätzlicher Heizkörper Bad' };
}

/** Brings the released change and the sum below it into view. */
async function showChange(scope: Locator): Promise<void> {
  const sum = scope.getByText(/^Mit freigegebenen Nachträgen$|· freigegeben$/).first();
  await sum.scrollIntoViewIfNeeded();
  await expect(sum).toBeVisible();
}

/** The field worker's „Auftragsumfang“ sits behind the page's order tab wherever the page has tabs. */
async function showFieldChange(scope: Locator): Promise<void> {
  const order = fieldPackTab(scope.page().getByRole('main'), 'order');
  if (await order.isVisible()) await order.click();
  await showChange(scope);
}

function jobPage(title: string, withExtra: boolean) {
  return async (world: TestWorld) => {
    const jobNumber = await surfaceFixture(world, `acceptance.order-extras.${withExtra}`, async () =>
      withExtra
        ? seedOrderExtra(world, title)
        : convertedJobNumber(world, await seedConvertedOffer(world, title)),
    );
    return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: `${title} ${world.runId}` };
  };
}

/** The field worker opens the Regie- oder Änderungsnachweis: its facts and where its Nachtrag stands. */
async function openNachweis(scope: Locator): Promise<void> {
  // The act runs once per width: the dialog the first width opened is still open for the next.
  const open = workArtifactDialog(scope.page());
  const dialog = (await open.isVisible())
    ? open
    : await openWorkArtifact(scope.page(), 'Zusätzlicher Heizkörper Bad', { attempts: 3, timeout: 5_000 });
  await expect(dialog.getByText('Nachtrag', { exact: true })).toBeVisible();
}

/** A price without an amount: the field is marked and focused. */
async function priceWithoutAmount(scope: Locator): Promise<void> {
  await scope.getByRole('textbox', { name: /Betrag netto/ }).fill('');
  await scope.getByRole('button', { name: 'Preis erfassen', exact: true }).click();
  await expect(scope.getByRole('textbox', { name: /Betrag netto/ })).toBeFocused();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const jobRoute = '/auftraege/[jobNumber]' as const;

function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const page = { role, route: jobRoute, view: { kind: 'page' }, reveal: 'Nachträge', ...both } as const;
  return [
    { id: `${role}-nachtrag-gemeldet`, ...page, destination: jobPage(REPORTED, true) },
    { id: `${role}-nachtraege-leer`, ...page, destination: jobPage(EMPTY, false) },
    {
      id: stateCaptureId(`${role}-nachtrag-gemeldet`, 'loading'),
      ...page,
      destination: jobPage(REPORTED, true),
      state: 'loading',
    },
    {
      id: `${role}-preis-erfassen`,
      role,
      route: jobRoute,
      view: { kind: 'dialog', opener: 'work.order-extra-price' },
      ...both,
      destination: jobPage(REPORTED, true),
    },
    {
      id: `${role}-preis-ohne-betrag`,
      role,
      route: jobRoute,
      view: { kind: 'dialog', opener: 'work.order-extra-price' },
      ...both,
      destination: jobPage(REPORTED, true),
      act: priceWithoutAmount,
    },
    {
      id: `${role}-auftragsumfang-mit-nachtrag`,
      role,
      route: jobRoute,
      view: { kind: 'page' },
      ...both,
      destination: releasedJobPage,
      act: showChange,
    },
    {
      id: `${role}-auftragsumfang-nach-aufwand`,
      role,
      route: jobRoute,
      view: { kind: 'page' },
      ...both,
      destination: timeAndMaterialJobPage,
      act: showRates,
    },
    {
      id: `${role}-aufgaben-nachtrag`,
      role,
      route: '/aufgaben',
      view: { kind: 'page' },
      ...both,
    },
  ];
}

acceptanceSet({
  id: 'order-extras-2026-12-03',
  captures: [
    ...officeCaptures('admin'),
    ...officeCaptures('buero'),
    {
      id: 'employee-nachweis-mit-nachtrag',
      role: 'employee',
      route: jobRoute,
      view: { kind: 'page' },
      ...both,
      destination: jobPage(REPORTED, true),
      act: openNachweis,
    },
    {
      id: 'employee-auftragsumfang-mit-nachtrag',
      role: 'employee',
      route: jobRoute,
      view: { kind: 'page' },
      ...both,
      destination: releasedJobPage,
      act: showFieldChange,
    },
    {
      id: 'employee-auftragsumfang-nach-aufwand',
      role: 'employee',
      route: jobRoute,
      view: { kind: 'page' },
      ...both,
      destination: timeAndMaterialJobPage,
      act: showFieldChange,
    },
    {
      id: 'admin-nachtragsangebot',
      role: 'admin',
      route: '/angebote/[offerId]',
      view: { kind: 'page' },
      ...both,
      destination: extraOfferPage,
    },
  ],
  standalone: [],
});
