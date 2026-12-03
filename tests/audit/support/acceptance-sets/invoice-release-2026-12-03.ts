import { randomUUID } from 'node:crypto';
import { seedSubmittedInvoice, setInvoiceReleaseRequiredDirectly } from '../../../golden/support/db/invoices';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { invoiceReleaseSeed } from '../invoice-chain-fixtures';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

/** The world's draft that waits for release, with the setting off again (see `releaseOn`). */
async function waiting(world: TestWorld): Promise<SurfaceDestination> {
  await setInvoiceReleaseRequiredDirectly(world.orgId, false);
  const seed = invoiceReleaseSeed(world);
  return { route: `/rechnungen/${await surfaceFixture(world, seed.name, seed.create)}` };
}

/** A draft the Admin returned to Büro with a note. */
async function returned(world: TestWorld): Promise<string> {
  return surfaceFixture(world, 'acceptance.invoice-release-returned', async () => {
    const invoiceId = await seedSubmittedInvoice({
      orgId: world.orgId,
      actorId: world.users.buero.id,
      customerName: `Hausverwaltung Lindenhof GmbH Zurück ${world.runId}`,
    });
    await createAdminClient()
      .rpc('return_invoice', {
        p_actor_id: world.users.admin.id,
        p_organization_id: world.orgId,
        p_invoice_id: invoiceId,
        p_expected_version: 3,
        p_attempt_key: randomUUID(),
        p_note: 'Bitte den Leistungszeitraum auf November ändern.',
      })
      .throwOnError();
    return invoiceId;
  });
}

/**
 * Opens `route` with the setting on. The world's other seeds issue as Büro,
 * so the next capture's destination (`waiting`) turns it off again, and the
 * set ends with captures whose openers leave it off.
 */
function releaseOn(
  route: (world: TestWorld) => Promise<string>,
): (world: TestWorld) => Promise<SurfaceDestination> {
  return async (world) => {
    const opened = await route(world);
    await setInvoiceReleaseRequiredDirectly(world.orgId, true);
    return { route: opened };
  };
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const invoicePage = { route: '/rechnungen/[invoiceId]', view: { kind: 'page' }, ...both } as const;

/**
 * werk-flow/werkflow-planning#680 of 2026-12-03: „Rechnungen brauchen
 * Freigabe“ under Einstellungen → Rechnungen, Büro's „Zur Freigabe vorlegen“,
 * a waiting invoice for Büro (read-only) and the Admin („Freigeben“,
 * „Zurückgeben“), the Admin's waiting hint in the list, the release dialog,
 * and a returned draft with its note. A field worker reaches no invoice route
 * (lib/testing/fixtures/invoice-release-boundaries.ts).
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  return [
    {
      id: `${role}-einstellungen-freigabe`,
      role,
      route: '/einstellungen/rechnungen',
      view: { kind: 'page' },
      ...both,
      reveal: 'Freigabe',
      destination: releaseOn(async () => '/einstellungen/rechnungen'),
    },
    { id: `${role}-rechnung-zur-freigabe`, role, ...invoicePage, destination: waiting },
  ];
}

acceptanceSet({
  id: 'invoice-release-2026-12-03',
  captures: [
    ...officeCaptures('admin'),
    ...officeCaptures('buero'),
    {
      id: 'buero-entwurf-vorlegen',
      role: 'buero',
      ...invoicePage,
      reveal: 'Zur Freigabe vorlegen',
      destination: releaseOn(async (world) => `/rechnungen/${await returned(world)}`),
    },
    {
      id: 'admin-rechnungen-wartend',
      role: 'admin',
      route: '/rechnungen',
      view: { kind: 'page' },
      ...both,
      destination: async (world) => {
        await waiting(world);
        return { route: '/rechnungen' };
      },
    },
    {
      id: 'admin-freigeben',
      role: 'admin',
      route: '/rechnungen/[invoiceId]',
      view: { kind: 'dialog', opener: 'commercial.invoice-release' },
      ...both,
    },
    {
      id: 'admin-zurueckgeben',
      role: 'admin',
      route: '/rechnungen/[invoiceId]',
      view: { kind: 'dialog', opener: 'commercial.invoice-return' },
      ...both,
    },
  ],
  standalone: [],
});
