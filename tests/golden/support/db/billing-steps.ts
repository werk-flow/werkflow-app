import { randomUUID } from 'node:crypto';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import type { TestWorld } from '../world';
import { invoiceFixtureField } from './invoices';
import { createAdminClient } from './shared';

/** Agrees a made-up Festpreis for a job without an order and hands on half of it as its first billing step. */
export async function seedFestpreisStep(world: TestWorld, jobId: string): Promise<void> {
  const admin = createAdminClient();
  const work = {
    p_actor_id: world.users.buero.id,
    p_organization_id: world.orgId,
    p_work_id: jobId,
  };
  const { data: basis } = await admin
    .rpc('record_work_charging_basis', {
      ...work,
      p_work_kind: 'job',
      p_expected_version: 0,
      p_attempt_key: randomUUID(),
      p_kind: 'festpreis',
      p_fixed_price_cents: 48_000,
      p_fixed_price_text: 'Spülkasten tauschen inklusive Montage',
      p_ordered_by_name: 'Erika Musterfrau',
      p_ordered_on: getBusinessTodayIso(),
      p_order_channel: 'telefon',
      p_note: '',
    })
    .throwOnError();
  await admin
    .rpc(
      'save_billing_step',
      rpcArgs('save_billing_step', {
        ...work,
        p_kind: 'job',
        p_expected_steps: 0,
        p_attempt_key: randomUUID(),
        p_corrects_step_id: null,
        p_positions: [
          {
            sourceKind: 'festpreis',
            sourceId: invoiceFixtureField(basis, 'basisId'),
            quantity: '1',
            decision: 'billable',
            unitPriceCents: 24_000,
            priceQuantity: 1,
            taxRateBasisPoints: 1900,
            amountCents: 24_000,
            unitLabel: 'psch',
            basisVersion: 1,
          },
        ],
      }),
    )
    .throwOnError();
}
