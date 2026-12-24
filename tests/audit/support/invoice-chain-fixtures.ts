import {
  invoiceFixtureField,
  seedInvoiceChain,
  seedSubmittedInvoice,
  type InvoiceChainFixture,
} from '../../golden/support/db/invoices';
import type { TestWorld } from '../../golden/support/world';
import { prepareLayoutDetails } from './layout-fixtures';
import { surfaceFixture } from './surface-fixtures';

/**
 * The world's invoice of `state` as `surfaceFixture`'s arguments: seeded once
 * per world, its value the JSON `parseInvoiceChain` reads.
 */
export function invoiceChainSeed(
  world: TestWorld,
  state: 'issued' | 'cancelled',
): { name: `commercial.${string}`; create: () => Promise<string> } {
  return {
    name: `commercial.invoice-chain-${state}`,
    create: async () =>
      JSON.stringify(
        await seedInvoiceChain({
          orgId: world.orgId,
          actorId: world.users.buero.id,
          customerName: `Hausverwaltung Lindenhof GmbH ${state} ${world.runId}`,
          state,
        }),
      ),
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

/** What the release list shows on a working day: two ordinary invoices for a job and one with a reason. */
export async function prepareReleaseQueue(world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'commercial.release-queue', async () => {
    const { jobId: id, clientId } = await prepareLayoutDetails(world);
    const invoiceIds: string[] = [];
    for (const credit of [false, false, true]) {
      const scope = { orgId: world.orgId, actorId: world.users.buero.id };
      invoiceIds.push(await seedSubmittedInvoice({ ...scope, job: { id, clientId }, credit }));
    }
    return invoiceIds.join(' ');
  });
}
