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
  const read = field(
    tree.find((node) => field(node, 'props', 'invoiceId') !== undefined),
    'props',
    'read',
  );
  if (!read || typeof read !== 'object') return read;
  // A read of its own beside the record (invoice-reversal-access.ts).
  return Object.fromEntries(Object.entries(read).filter(([name]) => name !== 'reversals'));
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
const savedRecord = {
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
};
world.rpc = () => ({ data: savedRecord, error: null });
assert.deepEqual(field(await answer(), 'original'), original);
const seller = String(field(original, 'seller_name'));
world.tables.inventory_suppliers = [{ id: ORGANIZATION_B, organization_id: ORGANIZATION_B, name: seller }];
const noMatch = await answer();
assert.deepEqual(field(noMatch, 'record'), savedRecord);
assert.equal(field(noMatch, 'supplierMatch'), undefined);
world.failingTables.add('inventory_suppliers');
assert.equal(await answer(), null, 'a supplier query error must reach the retryable page failure');
world.failingTables.delete('inventory_suppliers');
world.readAnswers.set('inventory_suppliers', () => {
  throw new Error('connection lost');
});
assert.equal(await answer(), null, 'a rejected supplier lookup must not suggest creating a supplier');
world.readAnswers.set('inventory_suppliers', () => ({
  data: null,
  error: { code: 'PGRST116', message: 'multiple rows' },
}));
assert.equal(await answer(), null, 'an ambiguous match must not select or create a supplier');
world.readAnswers.delete('inventory_suppliers');
assert.deepEqual(await answer(), noMatch);
world.tables.inventory_suppliers.push({ id, organization_id: ORGANIZATION_A, name: seller.toLowerCase() });
assert.equal(field(await answer(), 'supplierMatch', 'id'), id);
const calls = world.rpcCalls.length;
assert.equal(await answer('broken'), 'missing');
assert.equal(world.rpcCalls.length, calls);
world.rpc = () => ({ data: null, error: { message: 'not_authorized', code: 'P0001' } });
assert.equal(await answer(), 'missing');
world.rpc = () => ({ data: { ...own, id: ORGANIZATION_B }, error: null });
assert.equal(await answer(), null);
const { reviewIncomingInvoice } = await import('@/lib/incoming-invoices/review-actions');
const request = {
  organizationId: ORGANIZATION_A,
  invoiceId: id,
  version: 1,
  attemptKey: CALLER_ID,
  edits: {
    supplier: { name: 'Nord' },
    issueDate: '2026-03-10',
    invoiceNumber: 'E-1',
    amounts: { gross: '119', rate: '19' },
  },
};
const save = (changes: object = {}) => reviewIncomingInvoice({ ...request, ...changes });
const before = world.adminClientRequests;
for (const role of ['employee', null] as const) {
  signInAs(world, role);
  assert.equal((await save()).success, false);
}
world.tables.employee_records = [{ id, organization_id: ORGANIZATION_A, user_id: CALLER_ID }];
world.tables.work_leads = [
  { employee_record_id: id, organization_id: ORGANIZATION_A, project_id: id, ended_at: null },
];
signInAs(world, 'employee');
assert.deepEqual(await save(), { success: false, error: 'not_authorized' });
signInAs(world, 'admin');
assert.equal((await save({ organizationId: ORGANIZATION_B })).success, false);
for (const forbidden of [{ lines: [] }, { value_source: 'structured' }, { supplier_proposed: true }])
  assert.equal((await save({ edits: { ...request.edits, ...forbidden } })).success, false);
assert.equal(world.adminClientRequests, before);
world.tables.inventory_suppliers = [{ id: ORGANIZATION_B, organization_id: ORGANIZATION_B }];
let writes = 0;
world.rpc = ({ name, args }) => {
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  if (name === 'get_supplier_invoice')
    return args.p_supplier_invoice_id === id
      ? { data: own, error: null }
      : { data: null, error: { code: 'P0001', message: 'supplier_invoice_not_found' } };
  assert.equal(name, 'review_supplier_invoice');
  assert.equal(args.p_supplier_invoice_id, id);
  assert.equal(args.p_expected_version, 1);
  assert.equal(args.p_attempt_key, CALLER_ID);
  assert.equal(args.p_value_source, 'typed');
  assert.equal(field(args.p_values, 'net_cents'), 10000);
  writes++;
  return { data: 2, error: null };
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.equal((await save({ invoiceId: ORGANIZATION_B })).success, false);
  assert.equal(
    (await save({ edits: { ...request.edits, supplier: { id: ORGANIZATION_B } } })).success,
    false,
  );
  assert.equal((await save()).success, true);
}
assert.equal(writes, 2);
own.version = 2;
assert.deepEqual(await save(), { success: false, error: 'stale_version', current: own });
assert.equal(writes, 2);
world.tables.supplier_invoice_events = [
  {
    organization_id: ORGANIZATION_A,
    actor_id: CALLER_ID,
    supplier_invoice_id: id,
    attempt_key: CALLER_ID,
    version: 2,
    event_type: 'reviewed',
  },
];
const committed = world.rpcCalls.find((call) => call.name === 'review_supplier_invoice');
assert.ok(committed);
assert.deepEqual(await save(), { success: true, version: 2 });
assert.deepEqual(world.rpcCalls.at(-1), committed, 'a lost answer replays the original write unchanged');
assert.equal(writes, 3);
const latest = { ...savedRecord, version: 3 };
const changed = { edits: { ...request.edits, invoiceNumber: 'E-2' } };
let refused = false;
let visible = true;
world.rpc = ({ name, args }) => {
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  assert.equal(args.p_supplier_invoice_id, id);
  if (name === 'get_supplier_invoice') {
    if (!refused) return { data: own, error: null };
    return visible
      ? { data: latest, error: null }
      : { data: null, error: { code: 'P0001', message: 'not_authorized' } };
  }
  assert.equal(name, 'review_supplier_invoice');
  assert.equal(args.p_expected_version, request.version);
  assert.equal(args.p_attempt_key, request.attemptKey);
  assert.equal(field(args.p_values, 'invoice_number'), 'E-2');
  refused = true;
  return { data: null, error: { code: 'P0001', message: 'attempt_changed' } };
};
assert.deepEqual(
  await save(changed),
  { success: false, error: 'stale_version', current: latest },
  'changed retry compares against the authorized revision read after refusal',
);
refused = false;
visible = false;
assert.deepEqual(await save(changed), { success: false, error: 'supplier_invoice_not_found' });
mock.module('@/lib/data/cached', () => ({
  getUserWithMemberships: async () => {
    throw new Error('identity_failed');
  },
}));
await assert.rejects(answer(), /identity_failed/);
await assert.rejects(save(), /identity_failed/);
