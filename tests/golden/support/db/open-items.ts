import { createHash, randomUUID } from 'node:crypto';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { buildDocumentStoragePath } from '../../../../lib/documents/storage-path';
import { seedStoredImageDocument } from './documents';
import { createAdminClient } from './shared';

/** Two approved documents with equal balances and no other invoices from their supplier. */
export async function seedOpenPair(orgId: string, actorId: string): Promise<string> {
  const admin = createAdminClient();
  const supplier = randomUUID();
  const suffix = supplier.slice(0, 8);
  await admin
    .from('inventory_suppliers')
    .insert({ id: supplier, organization_id: orgId, name: 'Rohrhandel ' + suffix })
    .throwOnError();
  const actor = { p_actor_id: actorId, p_organization_id: orgId };
  for (const kind of ['invoice', 'credit_note']) {
    const number = (kind === 'invoice' ? 'RE-' : 'GS-') + suffix;
    const displayName = number + '.png';
    const id = await seedStoredImageDocument({ orgId, actorId, displayName });
    const { data: invoice } = await admin
      .rpc('register_supplier_invoice', {
        ...actor,
        p_attempt_key: randomUUID(),
        p_document_id: id,
        p_storage_path: buildDocumentStoragePath({
          organizationId: orgId,
          documentId: id,
          fileName: displayName,
        }),
        p_content_hash: createHash('sha256').update(id).digest('hex'),
        p_value_source: 'typed',
        p_values: {
          kind,
          supplier_id: supplier,
          invoice_number: number,
          skonto_until: getBusinessTodayIso(),
          net_cents: 18000,
          tax_cents: 3420,
          gross_cents: 21420,
          taxes: [{ tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 18000, tax_cents: 3420 }],
        },
      })
      .throwOnError();
    await admin
      .rpc('decide_supplier_invoice', {
        ...actor,
        p_supplier_invoice_id: invoice,
        p_expected_version: 1,
        p_attempt_key: randomUUID(),
        p_decision: 'approve',
      })
      .throwOnError();
  }
  return suffix;
}
