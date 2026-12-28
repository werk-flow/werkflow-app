import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  signInAs,
} from '@/lib/testing/fixtures/action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from '@/lib/testing/fixtures/page-render';

import { ublDocument } from '@/lib/testing/fixtures/supplier-ubl';

const foreignInvoiceDocument = '4abcdef0-0000-4000-8000-000000000002';
const document = {
  deleted_at: null,
  display_name: 'Beleg.xml',
  mime_type: 'application/xml',
};
const world = await installPageWorld({
  documents: [
    { ...document, id: CALLER_ID, organization_id: ORGANIZATION_A, storage_path: 'own' },
    { ...document, id: foreignInvoiceDocument, organization_id: ORGANIZATION_B, storage_path: 'foreign' },
  ],
});
const signed: string[] = [];
const storage = await import('@/lib/storage/r2');
mock.module('@/lib/storage/r2', () => ({
  ...storage,
  createSignedDownloadUrl: async ({ path }: { path: string }) => {
    signed.push(path);
    return 'https://storage.example.test/' + path;
  },
  readStorageObject: async ({ path }: { path: string }) => {
    assert.equal(path, 'own');
    return new TextEncoder().encode(ublDocument('Invoice'));
  },
}));
const { getDocumentSignedUrl, getDocumentViewSignedUrl } = await import('@/lib/documents/actions');
const { default: Page } = await import('@/app/(app)/rechnungen/(record)/eingang/[supplierInvoiceId]/page');
const id = '4abcdef0-0000-4000-8000-000000000001';
const open = (supplierInvoiceId = id) => Page({ params: Promise.resolve({ supplierInvoiceId }) });
const answer = async (value?: string) => {
  const tree = await renderTree(() => open(value));
  return field(
    tree.find((node) => field(node, 'props', 'invoiceId') !== undefined),
    'props',
    'read',
  );
};
signInAs(world, 'employee');
assert.equal(await refusal(() => open()), 'redirect:/dashboard');
world.memberships = [];
assert.equal(await refusal(() => open()), 'redirect:/dashboard');
assert.equal(world.adminClientRequests, 0);
for (const sign of [getDocumentSignedUrl, getDocumentViewSignedUrl]) {
  signInAs(world, 'employee');
  assert.equal((await sign(CALLER_ID)).success, false);
  signInAs(world, 'admin');
  assert.equal((await sign(foreignInvoiceDocument)).success, false);
  assert.equal(signed.length, 0);
}
const own = {
  id,
  document: { id: CALLER_ID, name: 'Beleg.pdf', mime_type: 'application/pdf' },
  state: 'to_check',
  version: 1,
  registered_at: '2026-03-10T10:00:00Z',
  values: null,
  reading: null,
  duplicates: [],
  history: [],
  approval_refusal: 'supplier_missing',
  next_to_check_id: null,
  other_to_check_count: 0,
};
world.rpc = ({ name, args }) => {
  assert.equal(name, 'get_supplier_invoice');
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  return args.p_supplier_invoice_id === id
    ? { data: own, error: null }
    : { data: null, error: { code: 'P0001', message: 'supplier_invoice_not_found' } };
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.activeOrganizationCookie = ORGANIZATION_B;
  const read = await answer();
  assert.deepEqual(field(read, 'record'), own);
  assert.equal(field(read, 'original', 'invoice_number'), 'R 2001');
  assert.equal(await answer(ORGANIZATION_B), 'missing');
  assert.equal((await getDocumentSignedUrl(CALLER_ID)).success, true);
  assert.equal((await getDocumentViewSignedUrl(CALLER_ID)).success, true);
}
assert.deepEqual(signed, ['own', 'own', 'own', 'own']);
own.document = { ...own.document, name: 'Beleg.dat', mime_type: 'application/octet-stream' };
assert.deepEqual(await answer(id.toUpperCase()), await answer());
const original = field(await answer(), 'original');
assert.equal(field(original, 'invoice_number'), 'R 2001');
assert.ok(original && typeof original === 'object');
world.rpc = () => ({
  data: {
    ...own,
    values: {
      ...original,
      supplier_name: null,
      supplier_id: null,
      value_source: 'typed',
      supplier_proposed: false,
      skonto_until: null,
      lines: [],
      invoice_number: 'changed',
    },
  },
  error: null,
});
assert.deepEqual(field(await answer(), 'original'), original);
const calls = world.rpcCalls.length;
assert.equal(await answer('broken'), 'missing');
assert.equal(world.rpcCalls.length, calls);
world.rpc = () => ({ data: null, error: { message: 'not_authorized', code: 'P0001' } });
assert.equal(await answer(), 'missing');
world.rpc = () => ({ data: { ...own, id: ORGANIZATION_B }, error: null });
assert.equal(await answer(), null);
mock.module('@/lib/data/cached', () => ({
  getUserWithMemberships: async () => {
    throw new Error('identity_failed');
  },
}));
await assert.rejects(answer(), /identity_failed/);
