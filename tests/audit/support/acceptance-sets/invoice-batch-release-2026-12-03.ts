import { seedSubmittedInvoice } from '../../../golden/support/db/invoices';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { stateCaptureId } from '../acceptance-state-plan';
import { invoiceReleaseSeed } from '../invoice-chain-fixtures';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

/** One unremarkable and one unusual invoice (a credit line) wait for the Admin's release. */
async function bothGroups(world: TestWorld): Promise<SurfaceDestination> {
  const seed = invoiceReleaseSeed(world);
  await surfaceFixture(world, seed.name, seed.create);
  await surfaceFixture(world, 'acceptance.invoice-release-credit', () =>
    seedSubmittedInvoice({
      orgId: world.orgId,
      actorId: world.users.buero.id,
      customerName: `Erika Musterfrau Gutschrift ${world.runId}`,
      credit: true,
    }),
  );
  return { route: '/rechnungen/freigabe' };
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const releaseList = { role: 'admin', route: '/rechnungen/freigabe', ...both } as const;

/**
 * werk-flow/werkflow-planning#681 of 2026-12-03: the Admin's release list
 * with „Unauffällig“ and „Auffällig“ (each unusual invoice with its reason),
 * its loading state, the batch confirmation, and the list's hint that leads
 * to it. Its failed read is the server render's RegionLoadError, which no
 * browser capture can force (acceptance-state-plan.ts). Büro is sent to the
 * list's „Zur Freigabe“ filter and a field worker to the start page
 * (lib/testing/fixtures/invoice-batch-release-boundaries.ts covers the action).
 */
const captures: SetCapture[] = [
  { id: 'admin-freigabe-liste', ...releaseList, view: { kind: 'page' }, destination: bothGroups },
  {
    id: stateCaptureId('admin-freigabe-liste', 'loading'),
    ...releaseList,
    view: { kind: 'page' },
    destination: bothGroups,
    state: 'loading',
  },
  {
    id: 'admin-alle-freigeben',
    ...releaseList,
    view: { kind: 'dialog', opener: 'commercial.invoice-batch-release' },
  },
  {
    id: 'admin-rechnungen-wartend',
    role: 'admin',
    route: '/rechnungen',
    view: { kind: 'page' },
    ...both,
    destination: async (world) => {
      await bothGroups(world);
      return { route: '/rechnungen' };
    },
  },
];

acceptanceSet({ id: 'invoice-batch-release-2026-12-03', captures, standalone: [] });
