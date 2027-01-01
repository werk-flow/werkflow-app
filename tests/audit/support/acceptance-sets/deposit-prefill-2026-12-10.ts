import { randomUUID } from 'node:crypto';
import { draftAmounts, storedDraftLines } from '../../../../lib/invoices/amounts';
import { prepaymentDraftLines } from '../../../../lib/invoices/prepayment-draft';
import { acceptedScopeSchema } from '../../../../lib/offers/accepted-scope';
import { z } from '../../../../lib/zod';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';
import { surfaceFixture } from '../surface-fixtures';
import type { SurfaceDestination } from '../surface-routes';

const TIER = { prepaymentShareBasisPoints: 3000, skontoBasisPoints: 300 };

async function seedDraft(world: TestWorld, prefilled: boolean): Promise<string> {
  const admin = createAdminClient();
  const offerId = await seedConvertedOffer(
    world,
    `Heizung Mirabellenweg ${prefilled ? 'B' : 'A'}`,
    [TIER],
    TIER,
  );
  const { data: order } = await admin
    .from('orders')
    .select('job_id, jobs!inner(client_id)')
    .eq('organization_id', world.orgId)
    .eq('offer_id', offerId)
    .single()
    .throwOnError();
  if (!order.job_id || !order.jobs.client_id) throw new Error('The offer has no job with a customer.');
  const args = {
    p_actor_id: world.users.buero.id,
    p_organization_id: world.orgId,
    p_attempt_key: randomUUID(),
    p_client_id: order.jobs.client_id,
    p_work_kind: 'job',
    p_work_id: order.job_id,
  };
  if (!prefilled) {
    const { data } = await admin
      .rpc('create_invoice', { ...args, p_kind: 'anzahlungsrechnung' })
      .throwOnError();
    return z.string().parse(data);
  }
  const { data } = await admin
    .rpc('get_work_orders', {
      p_organization_id: world.orgId,
      p_kind: 'job',
      p_work_id: order.job_id,
    })
    .throwOnError();
  const orders = z
    .array(z.object({ id: z.string(), offerNumber: z.string(), scope: acceptedScopeSchema }))
    .parse(data);
  const lines = prepaymentDraftLines(
    orders.map((entry) => ({ ...entry, changes: [] })),
    TIER.prepaymentShareBasisPoints,
  );
  if (!lines?.length) throw new Error('The offer produced no deposit lines.');
  const amounts = draftAmounts(lines);
  const { data: invoiceId } = await admin
    .rpc('create_prefilled_deposit_invoice', {
      ...args,
      p_expected_scope: { chosenTier: TIER, sourceIds: orders.map((entry) => entry.id).sort() },
      p_lines: storedDraftLines(lines, amounts),
      p_totals: amounts.totals,
    })
    .throwOnError();
  return z.string().parse(invoiceId);
}

const destination =
  (prefilled: boolean) =>
  async (world: TestWorld): Promise<SurfaceDestination> => {
    const invoiceId = await surfaceFixture(world, `acceptance.deposit-prefill.${prefilled}`, () =>
      seedDraft(world, prefilled),
    );
    return { route: `/rechnungen/${invoiceId}`, heading: 'Anzahlungsrechnung' };
  };

// Stays after its review: the owner kept this money set on 1 January 2027 (werk-flow/werkflow-planning#1565).
//
// werk-flow/werkflow-planning#826. The same editor receives an empty draft
// through the previous create call and a draft with the agreed share through the new call.
acceptanceSet({
  id: 'deposit-prefill-2026-12-10',
  captures: (['admin', 'buero'] as const).flatMap((role) =>
    [false, true].map((prefilled) => ({
      id: `${role}-${prefilled ? 'after' : 'before'}`,
      role,
      route: '/rechnungen/[invoiceId]',
      destination: destination(prefilled),
      view: { kind: 'page' },
      reveal: 'Positionen',
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    })),
  ),
  standalone: [],
});
