// The real POST /api/eingangsrechnungen over the action world and an in-memory
// bucket: only Admin and Büro of the document's organization register a stored
// original. An employee, a signed-out caller, a foreign organization's document
// and a cross-site post are refused before a byte is read or a row is written.
// The values come from the stored bytes, never from the body, and no answer or
// log carries text of the file. An upload becomes a document only with its
// invoice: a refused duplicate names the known one and leaves none.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spyOn } from 'bun:test';
import SaxonJS from 'saxon-js';
import { calculateInvoice } from '@/lib/invoicing/calculate';
import { MIXED_RATE_INVOICE } from '@/lib/invoicing/fixtures/reference-invoices';
import { toEn16931 } from '@/lib/invoicing/to-en16931';
import { isJsonRecord } from '@/lib/supabase/json';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

const OWN = '8f106400-0000-4000-8000-000000000001';
const PHOTO = '8f106400-0000-4000-8000-000000000002';
const FOREIGN = '8f106400-0000-4000-8000-000000000003';
const RESTRICTED = '8f106400-0000-4000-8000-000000000004';
const MISSING_FILE = '8f106400-0000-4000-8000-000000000005';
const TRASHED = '8f106400-0000-4000-8000-000000000006';
const UPLOADED = '8f106400-0000-4000-8000-000000000007';
const ATTEMPT = '8f106400-0000-4000-8000-0000000000aa';
const INVOICE = '8f106400-0000-4000-8000-0000000000ff';

const pathOf = (id: string, organizationId = ORGANIZATION_A) => `${organizationId}/${id}/beleg.xml`;
const document = (id: string, organizationId = ORGANIZATION_A, deletedAt: string | null = null) => ({
  id,
  organization_id: organizationId,
  storage_path: pathOf(id, organizationId),
  display_name: `${id}.xml`,
  folder_id: null,
  deleted_at: deletedAt,
});

const bucket = installInMemoryBucket();
const world = installActionWorld({
  documents: [
    document(OWN),
    document(PHOTO),
    document(FOREIGN, ORGANIZATION_B),
    document(RESTRICTED),
    document(MISSING_FILE),
    document(TRASHED, ORGANIZATION_A, '2026-12-01T08:00:00Z'),
  ],
  personnel_documents: [
    {
      id: '8f106400-0000-4000-8000-0000000000b1',
      organization_id: ORGANIZATION_A,
      document_id: RESTRICTED,
      employee_record_id: '8f106400-0000-4000-8000-0000000000b2',
      access_class: 'admin_restricted',
      personnel_document_releases: [],
    },
  ],
  document_links: [],
});
const registeredWith = (values: unknown) => {
  world.tables.supplier_invoice_revisions = values
    ? [{ id: 'first', organization_id: ORGANIZATION_A, supplier_invoice_id: INVOICE, version: 1 }]
    : [];
};
const xml = toEn16931(calculateInvoice(MIXED_RATE_INVOICE));
for (const id of [OWN, RESTRICTED, TRASHED]) bucket.set(pathOf(id), { body: xml, contentType: 'text/xml' });
bucket.set(pathOf(FOREIGN, ORGANIZATION_B), { body: xml, contentType: 'text/xml' });
bucket.set(pathOf(PHOTO), { body: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' });

const logged = spyOn(console, 'error').mockImplementation(() => {});
const { readStorageObject, uploadStagingPath } = await import('@/lib/storage/r2');
const { documentUploadPath } = await import('@/lib/documents/upload-core');
assert.ok((await readStorageObject({ organizationId: ORGANIZATION_A, path: pathOf(OWN) })).length > 0);
const { S3Client } = await import('@aws-sdk/client-s3');
const storageCalls = () => {
  const send = S3Client.prototype.send;
  return 'mock' in send && isJsonRecord(send.mock) && Array.isArray(send.mock.calls)
    ? send.mock.calls.length
    : -1;
};
const route = await import('@/app/api/eingangsrechnungen/route');

const sameOrigin = {
  'content-type': 'application/json',
  origin: 'http://localhost',
  'sec-fetch-site': 'same-origin',
};
async function post(body: unknown, headers: Record<string, string> = sameOrigin) {
  const response = await route.POST(
    new Request('http://localhost/api/eingangsrechnungen', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const text = await response.text();
  assert.ok(
    !text.includes('Heizungstechnik') && !text.includes('Sonnenberg'),
    'no answer carries text of the file',
  );
  const answer: unknown = JSON.parse(text);
  assert.ok(isJsonRecord(answer));
  return { status: response.status, answer };
}
const own = { documentId: OWN, attemptKey: ATTEMPT };

async function expectRefusal(status: number, error: string, body: unknown = own, headers = sameOrigin) {
  const before = storageCalls();
  assert.ok(before > 0, 'the bucket counts its calls');
  world.rpcCalls.length = 0;
  assert.deepEqual(await post(body, headers), { status, answer: { error } });
  assert.equal(storageCalls(), before, `${error}: no byte is read`);
  assert.deepEqual(world.rpcCalls, [], `${error}: nothing is registered`);
}

world.rpc = ({ args }) => {
  registeredWith(args.p_values);
  return { data: INVOICE, error: null };
};

// Signed out, an employee, an employee who names another organization, and no membership.
world.callerId = null;
await expectRefusal(401, 'not_authenticated');
signInAs(world, 'employee');
await expectRefusal(403, 'not_authorized');
await expectRefusal(403, 'not_authorized', { ...own, documentId: FOREIGN });
await expectRefusal(403, 'not_authorized', { ...own, documentId: UPLOADED, fileName: 'beleg.xml' });
world.activeOrganizationCookie = ORGANIZATION_B;
await expectRefusal(403, 'not_authorized', { ...own, documentId: FOREIGN });

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  // A foreign organization's document and a trashed one are not found.
  await expectRefusal(404, 'document_not_found', { ...own, documentId: FOREIGN });
  await expectRefusal(404, 'document_not_found', { ...own, documentId: TRASHED });
  // Neither a value nor an organization is taken from the body, and a cross-site post is refused.
  await expectRefusal(400, 'invalid_input', { ...own, organizationId: ORGANIZATION_B });
  await expectRefusal(400, 'invalid_input', { ...own, values: { gross_cents: 1 } });
  await expectRefusal(400, 'invalid_input', { documentId: 'x', attemptKey: ATTEMPT });
  // Only a reason takes a duplicate anyway.
  await expectRefusal(400, 'invalid_input', { ...own, duplicateOf: { invoiceIds: [INVOICE], reason: ' ' } });
  await expectRefusal(403, 'forbidden_origin', own, { ...sameOrigin, 'sec-fetch-site': 'cross-site' });
}
// Büro reads no Admin-only personnel file, not even through this route.
signInAs(world, 'buero');
await expectRefusal(403, 'not_authorized', { ...own, documentId: RESTRICTED });

// The office registers the stored bytes with their hash and the values the document states.
const received = await post(own);
assert.deepEqual(received, {
  status: 200,
  answer: { supplierInvoiceId: INVOICE, hasValues: true, ruleCheck: 'passed', findings: [] },
});
const [call] = world.rpcCalls;
assert.equal(call?.name, 'register_supplier_invoice');
const { p_values: values, ...registered } = call?.args ?? {};
assert.deepEqual(registered, {
  p_actor_id: CALLER_ID,
  p_organization_id: ORGANIZATION_A,
  p_attempt_key: ATTEMPT,
  p_document_id: OWN,
  p_storage_path: pathOf(OWN),
  p_content_hash: createHash('sha256').update(xml).digest('hex'),
  p_value_source: 'structured',
  p_duplicate_of_ids: [],
  p_duplicate_reason: null,
  p_reading: { rule_check: 'passed', findings: [] },
  p_upload: null,
});
assert.ok(isJsonRecord(values) && values.invoice_number === 'RE-2026-0002');
// An absent supplier lets the database propose one; a null would forbid it.
assert.ok(!('supplier_id' in values));

// A photo is received without values and says why.
world.rpcCalls.length = 0;
assert.deepEqual((await post({ documentId: PHOTO, attemptKey: ATTEMPT })).answer, {
  supplierInvoiceId: INVOICE,
  hasValues: false,
  ruleCheck: 'no_data',
  findings: [{ kind: 'format', code: 'no_structured_data' }],
});
assert.equal(world.rpcCalls[0]?.args.p_value_source, null);
assert.equal(world.rpcCalls[0]?.args.p_values, null);
// What the reading found is stored with the registration, also without values.
assert.deepEqual(world.rpcCalls[0]?.args.p_reading, {
  rule_check: 'no_data',
  findings: [{ kind: 'format', code: 'no_structured_data' }],
});

// The rules cannot run: the invoice is received and the answer says so. The same request asks again.
const engine = spyOn(SaxonJS, 'transform').mockRejectedValue(
  Object.assign(new Error('Haustechnik Sonnenberg GmbH'), { code: 'FODC0002' }),
);
const unchecked = await post(own);
engine.mockRestore();
// The log names what stopped the engine, not only that the check was unavailable.
assert.match(JSON.stringify(logged.mock.lastCall), /^\["readOriginal: .*FODC0002"\}\]$/);
assert.deepEqual(
  [unchecked.status, unchecked.answer.ruleCheck, unchecked.answer.findings],
  [200, 'unavailable', []],
);
assert.equal((await post(own)).answer.ruleCheck, 'passed');

// A retry answers what the first request registered, not what the reader takes from the file since.
world.rpc = () => ({ data: INVOICE, error: null });
registeredWith(null);
assert.equal((await post(own)).answer.hasValues, false);
registeredWith({});
assert.equal((await post({ documentId: PHOTO, attemptKey: ATTEMPT })).answer.hasValues, true);

// Each refusal of the database keeps its code; anything else stays a fault without its message.
const refusals = {
  not_authorized: 403,
  document_not_found: 404,
  document_changed: 409,
  document_linked: 409,
  document_filed: 409,
  document_is_supplier_invoice: 409,
  protected_document_boundary: 409,
  attempt_changed: 409,
  read_committed_required: 503,
};
for (const [message, status] of Object.entries(refusals)) {
  world.rpc = () => ({ data: null, error: { code: 'P0001', message } });
  assert.deepEqual(await post({ documentId: PHOTO, attemptKey: ATTEMPT }), {
    status,
    answer: { error: message },
  });
}
world.rpc = () => ({ data: null, error: { code: '22023', message: 'Haustechnik Sonnenberg GmbH' } });
assert.deepEqual(await post(own), { status: 503, answer: { error: 'save_failed' } });

// A stored file that is gone registers nothing.
world.rpcCalls.length = 0;
assert.deepEqual(await post({ documentId: MISSING_FILE, attemptKey: ATTEMPT }), {
  status: 503,
  answer: { error: 'load_failed' },
});
assert.equal(world.rpcCalls.length, 0);

// An upload that is no document yet. The browser put its bytes under the ticket's staging key.
const upload = { documentId: UPLOADED, attemptKey: ATTEMPT, fileName: ' beleg.xml ' };
const stagedBy = (userId: string) =>
  uploadStagingPath(
    ORGANIZATION_A,
    documentUploadPath({ orgId: ORGANIZATION_A, userId }, UPLOADED, 'beleg.xml'),
  );
const staged = stagedBy(CALLER_ID);
/** The keys of the upload that are left in the bucket, the staging key by its name. */
const uploadedKeys = () =>
  [...bucket.keys()].filter((key) => key.includes(UPLOADED)).map((key) => (key === staged ? 'staged' : key));
const known = {
  id: INVOICE,
  state: 'approved',
  registered_at: '2026-12-01T08:00:00+00:00',
  supplier_name: 'Rohrhandel Muster',
  invoice_number: 'GA-5498',
  gross_cents: 119500,
};
const knownAnswer = {
  error: 'supplier_invoice_duplicate',
  knownInvoices: [
    {
      id: INVOICE,
      state: 'approved',
      registeredAt: '2026-12-01T08:00:00+00:00',
      supplierName: 'Rohrhandel Muster',
      invoiceNumber: 'GA-5498',
      grossCents: 119500,
    },
  ],
};

// A refusal carries the ids alone; a second call reads what the person needs to recognize them.
const refuseAsDuplicate: typeof world.rpc = ({ name }) => {
  if (name === 'get_known_supplier_invoices') return { data: [known], error: null };
  if (name === 'queue_storage_purge') return { data: null, error: null };
  return {
    data: null,
    error: { code: 'P0001', message: 'supplier_invoice_duplicate', details: `["${INVOICE}"]` },
  };
};

// Another person's upload is not found under one's own name.
bucket.set(stagedBy('30000000-0000-4000-8000-000000000002'), { body: xml, contentType: 'text/xml' });
assert.deepEqual(await post(upload), { status: 404, answer: { error: 'file_missing' } });
bucket.delete(stagedBy('30000000-0000-4000-8000-000000000002'));

// A refused duplicate names the known invoice. Its bytes wait under the staging key, its copy is gone.
bucket.set(staged, { body: xml, contentType: 'text/xml' });
world.rpcCalls.length = 0;
world.rpc = refuseAsDuplicate;
assert.deepEqual(await post(upload), { status: 409, answer: knownAnswer });
assert.deepEqual(uploadedKeys(), ['staged']);
assert.deepEqual(world.rpcCalls.slice(1), [
  { name: 'queue_storage_purge', args: { p_organization_id: ORGANIZATION_A, p_paths: [staged] } },
  {
    name: 'get_known_supplier_invoices',
    args: {
      p_actor_id: CALLER_ID,
      p_organization_id: ORGANIZATION_A,
      p_supplier_invoice_ids: [INVOICE],
    },
  },
]);
assert.deepEqual(world.rpcCalls[0]?.args.p_upload, {
  original_file_name: 'beleg.xml',
  display_name: 'beleg.xml',
  mime_type: 'text/xml',
  size_bytes: Buffer.byteLength(xml),
});

// Another upload took the same free name meanwhile: the retry needs no second upload.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'create_failed' } });
assert.deepEqual(await post(upload), { status: 503, answer: { error: 'save_failed' } });
assert.deepEqual(uploadedKeys(), ['staged']);

// A call the database refused for another reason ends the upload; one without an answer keeps both files.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'attempt_changed' } });
assert.equal((await post(upload)).answer.error, 'attempt_changed');
assert.deepEqual(uploadedKeys(), []);
bucket.set(staged, { body: xml, contentType: 'text/xml' });
world.rpc = () => ({ data: null, error: { message: 'fetch failed' } });
assert.equal((await post(upload)).answer.error, 'save_failed');
assert.equal(uploadedKeys().length, 2);
for (const key of [...bucket.keys()]) if (key.includes(UPLOADED) && key !== staged) bucket.delete(key);

// The person takes it anyway: the same upload, with the known invoice and the reason.
world.rpcCalls.length = 0;
world.rpc = ({ args }) => {
  world.tables.documents?.push({ ...document(UPLOADED), storage_path: args.p_storage_path });
  registeredWith(args.p_values);
  return { data: INVOICE, error: null };
};
const anyway = { ...upload, duplicateOf: { invoiceIds: [INVOICE], reason: ' Zweite Lieferung ' } };
assert.equal((await post(anyway)).status, 200);
const taken = world.rpcCalls[0]?.args;
assert.deepEqual([taken?.p_duplicate_of_ids, taken?.p_duplicate_reason], [[INVOICE], 'Zweite Lieferung']);
assert.deepEqual(uploadedKeys(), [taken?.p_storage_path], 'the registered copy alone is left');

// Its retry, after a lost answer that left the staged file, finds the document and sends the same file, not an
// upload.
bucket.set(staged, { body: xml, contentType: 'text/xml' });
world.rpcCalls.length = 0;
world.rpc = () => ({ data: INVOICE, error: null });
assert.equal((await post(anyway)).status, 200);
assert.deepEqual(
  [world.rpcCalls[0]?.args.p_storage_path, world.rpcCalls[0]?.args.p_upload],
  [taken?.p_storage_path, null],
);
assert.deepEqual(uploadedKeys(), [taken?.p_storage_path], 'the registered copy alone is left');

// A document of the library stays when it is refused as a duplicate, and its file waits for no purge.
world.rpcCalls.length = 0;
world.rpc = refuseAsDuplicate;
assert.deepEqual(await post(own), { status: 409, answer: knownAnswer });
assert.ok(bucket.has(pathOf(OWN)));
assert.ok(!world.rpcCalls.some((sent) => sent.name === 'queue_storage_purge'));

const log = JSON.stringify(logged.mock.calls);
assert.ok(
  !log.includes('Sonnenberg') && !log.includes(ORGANIZATION_A),
  'no log carries text of the file or its path',
);
