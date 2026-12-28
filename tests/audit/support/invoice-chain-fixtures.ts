import { randomUUID } from 'node:crypto';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { createAdminClient } from '../../golden/support/db/shared';
import {
  invoiceFixtureField,
  seedInvoiceChain,
  seedSubmittedInvoice,
  type InvoiceChainFixture,
} from '../../golden/support/db/invoices';
import type { TestWorld } from '../../golden/support/world';

/**
 * The world's invoice of `state` as `surfaceFixture`'s arguments: seeded once
 * per world, its value the JSON `parseInvoiceChain` reads.
 */
export function invoiceChainSeed(
  world: TestWorld,
  state: 'issued' | 'cancelled' | 'paid',
): { name: `commercial.${string}`; create: () => Promise<string> } {
  return {
    name: `commercial.invoice-chain-${state}`,
    create: async () => {
      const chain = await seedInvoiceChain({
        orgId: world.orgId,
        actorId: world.users.buero.id,
        customerName: `Hausverwaltung Lindenhof GmbH ${state} ${world.runId}`,
        state: state === 'paid' ? 'issued' : state,
      });
      if (state === 'paid')
        await createAdminClient()
          .rpc('record_invoice_payment', {
            p_actor_id: world.users.buero.id,
            p_organization_id: world.orgId,
            p_invoice_id: chain.originalId,
            p_kind: 'payment',
            p_amount_cents: 12852,
            p_payment_date: getBusinessTodayIso(),
            p_attempt_key: randomUUID(),
          })
          .throwOnError();
      return JSON.stringify(chain);
    },
  };
}

/** The ids and numbers a seeded chain's fixture value holds. */
export function parseInvoiceChain(value: string): InvoiceChainFixture {
  const parsed: unknown = JSON.parse(value);
  const nullable = (key: string) =>
    Reflect.get(Object(parsed), key) === null ? null : invoiceFixtureField(parsed, key);
  return {
    originalId: invoiceFixtureField(parsed, 'originalId'),
    originalNumber: invoiceFixtureField(parsed, 'originalNumber'),
    stornoId: nullable('stornoId'),
    stornoNumber: nullable('stornoNumber'),
    correctionId: nullable('correctionId'),
  };
}

/** A draft Büro submitted for release as `surfaceFixture`'s arguments, its value the invoice id. */
export function invoiceReleaseSeed(world: TestWorld): {
  name: `commercial.${string}`;
  create: () => Promise<string>;
} {
  return {
    name: 'commercial.invoice-release-submitted',
    create: () =>
      seedSubmittedInvoice({
        orgId: world.orgId,
        actorId: world.users.buero.id,
        customerName: `Hausverwaltung Lindenhof GmbH Freigabe ${world.runId}`,
      }),
  };
}
