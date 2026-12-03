import { randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

/** A made-up customer, with its own terms (30 days, 2 % Skonto in 10 days) or without. */
async function seedCustomer(world: TestWorld, own: boolean): Promise<string> {
  return surfaceFixture(world, `acceptance.payment-terms-${own ? 'own' : 'settings'}`, async () => {
    const admin = createAdminClient();
    const clientId = randomUUID();
    await admin
      .from('clients')
      .insert({
        id: clientId,
        organization_id: world.orgId,
        name: `${own ? 'Hausverwaltung Lindenhof GmbH' : 'Erika Musterfrau'} ${world.runId}`,
      })
      .throwOnError();
    if (own) {
      await admin
        .rpc(
          'save_client_payment_terms',
          rpcArgs('save_client_payment_terms', {
            p_actor_id: world.users.buero.id,
            p_organization_id: world.orgId,
            p_client_id: clientId,
            p_expected_version: 0,
            p_terms: { paymentDueDays: 30, discountDays: 10, discountBasisPoints: 200 },
          }),
        )
        .throwOnError();
    }
    return clientId;
  });
}

const customerWithOwnTerms = async (world: TestWorld): Promise<SurfaceDestination> => ({
  route: `/kunden/${await seedCustomer(world, true)}`,
});
const customerOnSettings = async (world: TestWorld): Promise<SurfaceDestination> => ({
  route: `/kunden/${await seedCustomer(world, false)}`,
});

/**
 * werk-flow/werkflow-planning#682 of 2026-12-03: the „Zahlungsbedingungen“
 * section on the customer detail, as „Wie in den Einstellungen“ and with the
 * customer's own terms, its dialog and the page loading, for Admin and Büro.
 * The section reads with the page, so its failed read is the server render's
 * RegionLoadError, which no browser capture can force
 * (acceptance-state-plan.ts). A field worker reaches no customer detail
 * (lib/testing/fixtures/office-page-access.ts). The page before this change:
 * the set customer-payment-terms-before-2026-12-03 of the PR's base.
 */
function roleCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const page = {
    role,
    route: '/kunden/[clientId]',
    widths: [1280, 375],
    schemes: ['light', 'dark'],
  } as const;
  return [
    {
      id: `${role}-zahlungsbedingungen-einstellungen`,
      ...page,
      view: { kind: 'page' },
      destination: customerOnSettings,
      reveal: 'Zahlungsbedingungen ändern',
    },
    {
      id: `${role}-zahlungsbedingungen-eigene`,
      ...page,
      view: { kind: 'page' },
      destination: customerWithOwnTerms,
      reveal: 'Zahlungsbedingungen ändern',
    },
    {
      id: stateCaptureId(`${role}-zahlungsbedingungen`, 'loading'),
      ...page,
      view: { kind: 'page' },
      destination: customerWithOwnTerms,
      state: 'loading',
    },
    {
      id: `${role}-zahlungsbedingungen-dialog`,
      ...page,
      view: { kind: 'dialog', opener: 'customers.payment-terms' },
      destination: customerWithOwnTerms,
    },
  ];
}

acceptanceSet({
  id: 'customer-payment-terms-2026-12-03',
  captures: [...roleCaptures('admin'), ...roleCaptures('buero')],
  standalone: [],
});
