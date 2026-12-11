import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const offerId = 'a1000000-0000-4000-8000-000000000001';
const invoiceId = 'a1000000-0000-4000-8000-000000000002';
const cases = [
  { id: 'a2000000-0000-4000-8000-000000000001', metadata: { offerId, revision: 1 }, canAdd: false },
  // Copy-of-copy whose intermediate source has gone: no copied_from_document_id or links remain.
  { id: 'a2000000-0000-4000-8000-000000000002', metadata: { offerId, revision: 1 }, canAdd: false },
  {
    id: 'a2000000-0000-4000-8000-000000000003',
    metadata: { offerId, offerAcceptanceId: offerId },
    canAdd: false,
  },
  { id: 'a2000000-0000-4000-8000-000000000004', metadata: { invoiceId }, canAdd: false },
  { id: 'a2000000-0000-4000-8000-000000000005', metadata: { invoiceId }, canAdd: true },
  { id: 'a2000000-0000-4000-8000-000000000006', metadata: {}, canAdd: true },
];
const world = installActionWorld({
  documents: cases.map(({ id, metadata }) => ({
    id,
    metadata,
    organization_id: ORGANIZATION_A,
    uploaded_by: CALLER_ID,
    filed_by: CALLER_ID,
    deleted_at: null,
    document_date: '2026-03-14',
    retention_class: 'ten_years',
    filed_at: '2026-03-14T10:00:00Z',
    copied_from_document_id: null,
  })),
  personnel_documents: [],
  document_links: [],
  document_versions: [],
  document_audit_events: [],
  invoices: [
    { id: invoiceId, organization_id: ORGANIZATION_A, original_document_id: cases[3]?.id },
    // A foreign record must not close an ordinary document to new links in this organization.
    { id: offerId, organization_id: ORGANIZATION_B, original_document_id: cases[5]?.id },
  ],
});
const { getDocumentDetails } = await import('@/lib/documents/actions');
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  for (const entry of cases) {
    const result = await getDocumentDetails(entry.id);
    assert.ok(result.success, `${role} could not read document details`);
    assert.equal(result.document.canAddLinks, entry.canAdd, `${role}: wrong link projection for ${entry.id}`);
  }
}
signInAs(world, 'employee');
assert.deepEqual(await getDocumentDetails(cases[0]?.id ?? ''), { success: false, error: 'not_authorized' });
signInAs(world, 'admin', ORGANIZATION_B);
assert.deepEqual(await getDocumentDetails(cases[0]?.id ?? ''), {
  success: false,
  error: 'document_not_found',
});
