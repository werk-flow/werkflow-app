import { seedSubmittedInvoice } from '../../golden/support/db/invoices';
import type { TestWorld } from '../../golden/support/world';
import { prepareLayoutDetails } from './layout-fixtures';
import { surfaceFixture } from './surface-fixtures';

/**
 * What the release list shows on a working day: two ordinary invoices for a job and one with a reason.
 * Only the release list's own checks import it, so a change here selects no other audit group.
 */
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
