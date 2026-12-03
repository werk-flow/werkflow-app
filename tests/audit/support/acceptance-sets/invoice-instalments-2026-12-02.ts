import { expect, type Locator } from '@playwright/test';
import { invoiceFixtureField, seedJobInstalments } from '../../../golden/support/db/invoices';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

/** The set's job with its instalments, seeded once per world; its value names the draft and the issued Abschlag. */
async function instalments(world: TestWorld): Promise<{ draftId: string; abschlagId: string }> {
  const value: unknown = JSON.parse(
    await surfaceFixture(world, 'acceptance.invoice-instalments', async () =>
      JSON.stringify(
        await seedJobInstalments({
          orgId: world.orgId,
          actorId: world.users.buero.id,
          customerName: `Hausverwaltung Lindenhof GmbH Abschläge ${world.runId}`,
          jobNumber: `ABS-${world.runId}`,
        }),
      ),
    ),
  );
  return {
    draftId: invoiceFixtureField(value, 'draftId'),
    abschlagId: invoiceFixtureField(value, 'abschlagId'),
  };
}

async function issuedAbschlag(world: TestWorld): Promise<SurfaceDestination> {
  const { abschlagId } = await instalments(world);
  return { route: `/rechnungen/${abschlagId}` };
}

async function draftAbschlag(world: TestWorld): Promise<SurfaceDestination> {
  const { draftId } = await instalments(world);
  return { route: `/rechnungen/${draftId}`, heading: 'Abschlagsrechnung' };
}

/** „Abschlagsrechnung“ chosen without an Auftrag or Projekt, then „Rechnung erstellen“: the field is marked. */
async function instalmentWithoutWork(scope: Locator): Promise<void> {
  await scope.getByRole('combobox', { name: 'Art' }).click();
  await scope.page().getByRole('option', { name: 'Abschlagsrechnung', exact: true }).click();
  await scope.getByRole('button', { name: 'Rechnung erstellen', exact: true }).click();
  await expect(
    scope.getByText('Eine Abschlagsrechnung gehört zu einem Auftrag oder Projekt. Wähle eins.'),
  ).toBeVisible();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

/**
 * werk-flow/werkflow-planning#461 of 2026-12-02: „Rechnung erstellen“ with the
 * kind (the dialog before the change is the inventory round's
 * `commercial.invoice` capture), its refusal of an Abschlagsrechnung without
 * an Auftrag or Projekt, and an Abschlagsrechnung's page with every
 * instalment of its job, issued and as a draft, also loading. A
 * field worker reaches no invoice route (lib/testing/fixtures/invoice-boundaries.ts).
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const dialog = { kind: 'dialog', opener: 'commercial.invoice' } as const;
  const page = { role, route: '/rechnungen/[invoiceId]', view: { kind: 'page' }, ...both } as const;
  return [
    { id: `${role}-rechnung-erstellen`, role, route: '/rechnungen', view: dialog, ...both },
    {
      id: `${role}-abschlag-ohne-auftrag`,
      role,
      route: '/rechnungen',
      view: dialog,
      act: instalmentWithoutWork,
      ...both,
    },
    {
      id: `${role}-abschlagsrechnung`,
      ...page,
      destination: issuedAbschlag,
      reveal: 'Anzahlungen und Abschläge',
    },
    {
      id: `${role}-abschlag-entwurf`,
      ...page,
      destination: draftAbschlag,
      reveal: 'Anzahlungen und Abschläge',
    },
    // The page reads on the server, so it has a loading state and no client read to fail.
    {
      id: stateCaptureId(`${role}-abschlagsrechnung`, 'loading'),
      ...page,
      destination: issuedAbschlag,
      state: 'loading',
    },
  ];
}

acceptanceSet({
  id: 'invoice-instalments-2026-12-02',
  captures: [...officeCaptures('admin'), ...officeCaptures('buero')],
  standalone: [],
});
