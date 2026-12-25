import { seedStoredImageDocument } from '../../golden/support/db/documents';
import { seedPhotoCases } from '../../golden/support/db/photo-cases';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';
import { surfaceFixture } from './surface-fixtures';

/** The audit organization with the automations and customers in every stage, seeded once per world. */
export async function ensurePhotoCases(world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'settings.photo-cases', async () => {
    await seedPhotoCases(world);
    return 'seeded';
  });
}

/** A photo in the library as the sending of a case leaves it: the mark names the customer as its source. */
export async function ensureCustomerPhoto(world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'documents.customer-photo', async () => {
    const id = await seedStoredImageDocument({
      orgId: world.orgId,
      actorId: world.users.buero.id,
      displayName: 'Typenschild zu ANF-2026-0001.jpg',
    });
    await createAdminClient()
      .from('documents')
      .update({ metadata: { photoCaseId: world.runId, documentId: id } })
      .eq('organization_id', world.orgId)
      .eq('id', id)
      .throwOnError();
    return id;
  });
}
