import { createHash, randomUUID } from 'node:crypto';
import { buildDocumentStoragePath } from '../../../lib/documents/storage-path';
import { readOriginal } from '../../../lib/incoming-invoices/read-original';
import { putStorageObject } from '../../../lib/storage/r2';
import { toJson } from '../../../lib/supabase/json';
import { createAdminClient } from '../../golden/support/db/shared';
import {
  readSupplierRegistration,
  type PersistedSupplierRegistration,
} from '../../golden/support/db/invoices';
import type { TestWorld } from '../../golden/support/world';
import { AUDIT_INCOMING_SUPPLIER, incomingPdf } from './incoming-pdf';
import { auditSupplierId } from '../../golden/support/db/inventory-orders';
import { surfaceFixture } from './surface-fixtures';

/** The decision layout and loading frame describe a document the office can approve. */
export async function assignedIncomingRecord(
  world: TestWorld,
  organizationId: string,
  actorId: string,
): Promise<PersistedSupplierRegistration> {
  const id = await surfaceFixture(world, `incoming.assigned.${organizationId}`, async () => {
    // A supplier saved for one VAT ID is proposed to every open invoice with it, and the shared upload must stay unassigned.
    const body = await incomingPdf('RE-2026-0418', 'DE987654321');
    const { values, ruleCheck, findings } = await readOriginal(body);
    if (!values || ruleCheck !== 'passed') throw new Error('The decision fixture needs a valid invoice.');
    const supplier = await auditSupplierId(organizationId, AUDIT_INCOMING_SUPPLIER);
    const documentId = randomUUID();
    const fileName = 'Lieferung.pdf';
    const path = buildDocumentStoragePath({ organizationId, documentId, fileName });
    const contentType = 'application/pdf';
    await putStorageObject({ organizationId, path, body, contentType });
    const { data } = await createAdminClient()
      .rpc('register_supplier_invoice', {
        p_actor_id: actorId,
        p_organization_id: organizationId,
        p_attempt_key: randomUUID(),
        p_document_id: documentId,
        p_storage_path: path,
        p_content_hash: createHash('sha256').update(body).digest('hex'),
        p_value_source: 'structured',
        p_values: { ...values, supplier_id: supplier },
        p_reading: toJson({ rule_check: ruleCheck, findings }),
        p_upload: { original_file_name: fileName, mime_type: contentType, size_bytes: body.byteLength },
      })
      .throwOnError();
    return data;
  });
  return readSupplierRegistration(organizationId, id);
}
