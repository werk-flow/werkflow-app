import { expect, type Locator } from '@playwright/test';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { convertedJobNumber, seedOrderExtra } from '../../../golden/support/db/order-extras';
import {
  openWorkArtifact,
  workArtifactDialog,
} from '../../../golden/support/spec-helpers/work-artifact-dialog';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { surfaceFixture } from '../surface-fixtures';

// werk-flow/werkflow-planning#390: a Nachtrag on a converted job. Each state
// owns its job, named after a tree no other set or opener uses.
const REPORTED = 'Nachtrag Ebereschenweg';
const EMPTY = 'Auftrag Ebereschenweg ohne Nachtrag';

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
  ],
  standalone: [],
});
