import { randomUUID } from 'node:crypto';
import { seedStoredImageDocument } from '../../golden/support/db/documents';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';
import { ensurePhotoCases } from './photo-case-fixtures';
import { surfaceFixture } from './surface-fixtures';

// Photos of a customer, for one acceptance set only: every audit group runs again when a file changes that the shared
// surfaces import.

/** The seeded customers, one of them with two photos that arrived and are not sent yet. */
export async function ensureArrivedPhotos(world: TestWorld): Promise<void> {
  await ensurePhotoCases(world);
  await surfaceFixture(world, 'settings.photo-case-files', async () => {
    const admin = createAdminClient();
    const { data: photoCase } = await admin
      .from('photo_cases')
      .select('id')
      .eq('organization_id', world.orgId)
      .eq('customer_name', 'Praxis Dr. Ahlers')
      .single()
      .throwOnError();
    // The office's page counts the rows and never reads a file, so none is stored.
    await admin
      .from('photo_case_files')
      .insert(
        ['geraet', 'typenschild'].map((slot) => {
          const id = randomUUID();
          return {
            id,
            case_id: photoCase.id,
            organization_id: world.orgId,
            topic: 'heizung',
            slot,
            title: slot,
            storage_path: `${world.orgId}/fotos/${photoCase.id}/${id}.jpg`,
            size_bytes: 1000,
          };
        }),
      )
      .throwOnError();
    return photoCase.id;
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
