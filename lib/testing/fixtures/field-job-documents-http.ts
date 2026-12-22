import { setSystemTime } from 'bun:test';
import assert from 'node:assert/strict';
import { FIELD_WORK_PACK_LIST_LIMIT } from '@werkflow/contracts/work-pack';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const jobId = '82000000-0000-4000-8000-000000000001';
const foreignJob = '82000000-0000-4000-8000-000000000002';
const coworker = '82000000-0000-4000-8000-000000000003';
const now = '2026-12-10T12:00:00.000Z';
setSystemTime(new Date(now));

function document(id: string, name: string, category = 'other') {
  return {
    id,
    organization_id: ORGANIZATION_A,
    category,
    display_name: name,
    original_file_name: 'file.pdf',
    storage_bucket: 'organization-documents',
    storage_path: `${ORGANIZATION_A}/${id}/file.pdf`,
    document_date: '2026-12-10',
    created_at: now,
    updated_at: now,
    deleted_at: null,
    uploaded_by: CALLER_ID,
    current_version_number: 1,
    size_bytes: 10,
  };
}

function link(documentId: string, target: { job_id: string } | { client_id: string } | { offer_id: string }) {
  return { id: documentId, organization_id: ORGANIZATION_A, document_id: documentId, ...target };
}

const visible = document('visible', 'Montageplan.pdf');
const personnel = document('personnel', 'Governance personnel file');
const offer = document('offer', 'Commercial offer original', 'offer');
const invoice = document('invoice', 'Commercial invoice original', 'invoice');
const revisionOnly = { ...document('draft', 'Coworker revision-only attachment'), uploaded_by: coworker };
const jobPhoto = { ...document('worker-photo', 'Baustellenfoto.jpg', 'photo'), uploaded_by: coworker };
const trashed = { ...document('trash', 'Trashed job document'), deleted_at: now };
const foreign = {
  ...document('foreign', 'Foreign document'),
  organization_id: ORGANIZATION_B,
  storage_path: `${ORGANIZATION_B}/foreign/file.pdf`,
};

const assignment = { id: 'assignment', organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID };
const world = installActionWorld({
  jobs: [
    { id: jobId, organization_id: ORGANIZATION_A, project_id: null },
    { id: foreignJob, organization_id: ORGANIZATION_B, project_id: null },
  ],
  job_assignments: [assignment],
  documents: [visible, personnel, offer, invoice, revisionOnly, jobPhoto, trashed, foreign],
  personnel_documents: [{ document_id: personnel.id, organization_id: ORGANIZATION_A }],
  // The protected personnel file is outside the database view used by the real reader.
  ordinary_documents: [visible, offer, invoice, revisionOnly, jobPhoto, trashed, foreign],
  document_links: [
    link(visible.id, { job_id: jobId }),
    link(jobPhoto.id, { job_id: jobId }),
    link(personnel.id, { job_id: jobId }),
    link(offer.id, { offer_id: 'sent-offer' }),
    link(invoice.id, { client_id: 'invoice-client' }),
    link(trashed.id, { job_id: jobId }),
    link(foreign.id, { job_id: jobId }),
  ],
  work_artifacts: [{ id: 'artifact', organization_id: ORGANIZATION_A, job_id: jobId, status: 'draft' }],
  work_artifact_revisions: [{ id: 'revision', organization_id: ORGANIZATION_A, created_by: coworker }],
  work_artifact_revision_documents: [
    { revision_id: 'revision', document_id: revisionOnly.id, organization_id: ORGANIZATION_A },
    { revision_id: 'revision', document_id: jobPhoto.id, organization_id: ORGANIZATION_A },
  ],
});

world.accessTokens.token = CALLER_ID;
const { GET, HEAD } = await import('@/app/api/field-sync/v1/jobs/[jobId]/documents/route');
const { fieldJobDocumentsSchema } = await import('@werkflow/contracts/work-pack');

function read(id = jobId, headers?: HeadersInit) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set('Authorization', 'Bearer token');
  return GET(
    new Request(`http://localhost/api/field-sync/v1/jobs/${id}/documents`, { headers: requestHeaders }),
    { params: Promise.resolve({ jobId: id }) },
  );
}

function setBearerMembership(role: Parameters<typeof signInAs>[1]) {
  signInAs(world, role);
  world.callerId = null;
}

async function expectForbidden(response: Response, reason: string) {
  assert.equal(response.status, 403, reason);
  assert.equal(response.headers.get('cache-control'), 'private, no-store', reason);
  assert.deepEqual(await response.json(), { outcome: 'rejected', code: 'forbidden' }, reason);
}

setBearerMembership('employee');
const response = await read();
assert.equal(response.status, 200);
assert.equal(response.headers.get('cache-control'), 'private, no-store');
assert.equal(response.headers.get('etag'), null, 'a signed download response has no ETag');
const body = await response.text();
for (const hidden of [personnel, offer, invoice, revisionOnly, trashed, foreign]) {
  assert.ok(!body.includes(hidden.display_name), `${hidden.display_name} is withheld`);
  assert.ok(!body.includes(hidden.storage_path), `${hidden.display_name} receives no signed URL`);
}

const rawBody: unknown = JSON.parse(body);
const { items, overflow } = fieldJobDocumentsSchema.parse(rawBody);
assert.equal(overflow, false);
assert.deepEqual(
  items.map(({ id, name }) => ({ id, name })),
  [visible, jobPhoto].map(({ id, display_name: name }) => ({ id, name })),
  'a photo registered on the job stays a job document when a coworker references it in a draft',
);
const [file] = items;
assert.ok(file);
assert.deepEqual(rawBody, { items, overflow }, 'only the download contract reaches the phone');
const url = new URL(file.signedUrl);
assert.ok(url.pathname.endsWith(visible.storage_path), 'the signature names the current document object');
assert.equal(url.searchParams.get('X-Amz-Date'), '20261210T120000Z');
assert.equal(url.searchParams.get('X-Amz-Expires'), '60', 'the storage signature expires after 60 seconds');
assert.ok(url.searchParams.has('X-Amz-Signature'));
assert.match(url.searchParams.get('response-content-disposition') ?? '', /^attachment/);

setSystemTime(new Date('2026-12-10T12:01:01.000Z'));
const refreshed = await read(jobId, { 'If-None-Match': '*' });
assert.equal(refreshed.status, 200, 'a conditional client still gets new URLs after the old ones expire');
const freshFile = fieldJobDocumentsSchema.parse(await refreshed.json()).items[0];
assert.ok(freshFile);
assert.equal(new URL(freshFile.signedUrl).searchParams.get('X-Amz-Date'), '20261210T120101Z');

await expectForbidden(await read(foreignJob), 'a foreign organization’s job is refused');
world.tables.job_assignments = [];
for (const role of ['employee', 'buero', 'admin'] satisfies Array<Parameters<typeof signInAs>[1]>) {
  setBearerMembership(role);
  await expectForbidden(await read(), `the field read refuses an unassigned ${role}`);
}
world.tables.job_assignments = [assignment];
setBearerMembership(null);
await expectForbidden(await read(), 'a revoked membership is refused even when the assignment survives');
setBearerMembership('employee');

world.failingTables.add('ordinary_documents');
const unavailable = await read();
assert.equal(unavailable.status, 503, 'an incomplete document read is a retry');
assert.deepEqual(await unavailable.json(), { outcome: 'retry', code: 'unavailable' });
world.failingTables.delete('ordinary_documents');

// A linked office offer takes no place in the phone's bounded list.
const linkedOffer = { ...document('a-offer', 'Angebot.pdf', 'offer'), uploaded_by: coworker };
const extra = Array.from({ length: FIELD_WORK_PACK_LIST_LIMIT + 1 }, (_, index) =>
  document(`file-${String(index).padStart(4, '0')}`, 'Montageinformation.pdf'),
);
async function downloadsWithOffer(files: typeof extra) {
  const rows = [linkedOffer, ...files];
  world.tables.ordinary_documents = rows;
  world.tables.document_links = rows.map(({ id }) => link(id, { job_id: jobId }));
  return fieldJobDocumentsSchema.parse(await (await read()).json());
}
for (const role of ['buero', 'admin'] as const) {
  setBearerMembership(role);
  const office = await downloadsWithOffer([]);
  assert.deepEqual(
    office.items.map(({ id }) => id),
    [linkedOffer.id],
    `assigned ${role} keeps office access`,
  );
}
setBearerMembership('employee');
const own = await downloadsWithOffer([offer]);
assert.deepEqual(
  own.items.map(({ id }) => id),
  [offer.id],
  'an assigned employee sees only their own offer',
);
const atLimit = extra.slice(0, FIELD_WORK_PACK_LIST_LIMIT);
const full = await downloadsWithOffer(atLimit);
assert.equal(full.overflow, false, 'a linked office offer does not count towards overflow');
assert.deepEqual(
  full.items.map(({ id }) => id),
  atLimit.map(({ id }) => id),
);
const bounded = await downloadsWithOffer(extra);
assert.equal(bounded.overflow, true, 'the downloads list reports the field pack overflow');
assert.equal(bounded.items.length, FIELD_WORK_PACK_LIST_LIMIT);
assert.equal(bounded.items.at(-1)?.id, extra.at(-2)?.id, 'the list keeps field pack order at the bound');

assert.equal((await read('invalid')).status, 400);
const head = await HEAD();
assert.equal(head.status, 405);
assert.equal(head.headers.get('allow'), 'GET');
assert.equal(head.headers.get('cache-control'), 'private, no-store');
assert.equal(await head.text(), '');
setSystemTime();
