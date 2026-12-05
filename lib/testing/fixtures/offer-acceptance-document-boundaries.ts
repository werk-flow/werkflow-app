// The real „Annahme erfassen“ with a signed copy, over the action world and an
// in-memory bucket behind the actual storage adapter: a field worker is
// refused before the database and storage; another organization's offer is
// refused by the one call without a copy; the office's call carries the
// server's own copy of the session's upload; a registered copy keeps only
// itself, a refused or replayed Annahme keeps neither copy nor upload, an
// unknown outcome keeps both for the retry; and a field worker assigned to a
// job of the offer's customer gets no signed URL for the attached document.
// supabase/tests/offer_acceptance_document.sql proves the function and the links.
import assert from 'node:assert/strict';
import { mock, spyOn } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';
import { assertRefused } from './operations-boundary-refusals';

const bucket = installInMemoryBucket();
const offerId = '95200000-0000-4000-8000-000000000001';
const foreignOfferId = '95200000-0000-4000-8000-000000000009';
const clientId = '94200000-0000-4000-8000-000000000001';
const jobId = '93200000-0000-4000-8000-000000000001';
const attachedId = '92200000-0000-4000-8000-000000000001';
const now = '2037-11-20T10:00:00.000Z';

const content = [
  {
    number: '1',
    title: 'Montage',
    netCents: 80000,
    positions: [
      {
        kind: 'free',
        number: '1.1',
        name: 'Montagepauschale',
        description: '',
        quantity: '1',
        unit: 'piece',
        unitLabel: 'Stk.',
        unitPriceCents: 80000,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 80000,
      },
    ],
  },
];
const attached = {
  id: attachedId,
  organization_id: ORGANIZATION_A,
  category: 'contract',
  created_at: now,
  updated_at: now,
  current_version_number: 1,
  display_name: 'Annahme Lindenhof.pdf',
  original_file_name: 'Annahme Lindenhof.pdf',
  size_bytes: 4096,
  storage_bucket: 'organization-documents',
  storage_path: `${ORGANIZATION_A}/${attachedId}/${CALLER_ID}/0-Annahme-Lindenhof.pdf`,
  uploaded_by: CALLER_ID,
  copied_from_document_id: null,
  delete_reason: null,
  deleted_at: null,
  deleted_by: null,
  folder_id: null,
  metadata: { offerId },
  mime_type: 'application/pdf',
};
const link = (target: Record<string, string>) => ({
  id: crypto.randomUUID(),
  organization_id: ORGANIZATION_A,
  document_id: attachedId,
  job_id: null,
  project_id: null,
  client_id: null,
  employee_id: null,
  request_id: null,
  equipment_id: null,
  service_case_id: null,
  maintenance_coverage_id: null,
  offer_id: null,
  created_at: now,
  created_by: CALLER_ID,
  ...target,
});

const world = installActionWorld({
  offer_revisions: [
    {
      id: crypto.randomUUID(),
      organization_id: ORGANIZATION_A,
      offer_id: offerId,
      revision: 1,
      content,
      skonto_tiers: [],
    },
    {
      id: crypto.randomUUID(),
      organization_id: ORGANIZATION_B,
      offer_id: foreignOfferId,
      revision: 1,
      content,
      skonto_tiers: [],
    },
  ],
  // An earlier Annahme's document, linked to its offer and its customer only.
  documents: [attached],
  ordinary_documents: [attached],
  personnel_documents: [],
  document_links: [link({ offer_id: offerId }), link({ client_id: clientId })],
  // The caller works on a job of the same customer. The in-memory database has
  // no joins: an embedded filter column is stored on the row itself.
  jobs: [
    {
      id: jobId,
      organization_id: ORGANIZATION_A,
      client_id: clientId,
      project_id: null,
      title: 'Heizung tauschen',
      job_number: 'A-625',
      'job_assignments.user_id': CALLER_ID,
    },
  ],
  job_assignments: [
    {
      id: crypto.randomUUID(),
      organization_id: ORGANIZATION_A,
      job_id: jobId,
      user_id: CALLER_ID,
      'jobs.organization_id': ORGANIZATION_A,
      'jobs.project_id': null,
    },
  ],
  profiles: [{ id: CALLER_ID, first_name: 'Max', last_name: 'Muster', email: 'caller@example.test' }],
});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));

const { acceptOffer } = await import('@/lib/offers/decision-actions');
const { getDocumentSignedUrl } = await import('@/lib/documents/actions');
const { uploadStagingPath } = await import('@/lib/storage/r2');
const { bindUploadPathToCreator, buildDocumentStoragePath } = await import('@/lib/documents/storage-path');

/** Puts the browser's upload of `documentId` where its library ticket signed it, for the caller. */
function stage(documentId: string, organizationId = ORGANIZATION_A): string {
  const path = uploadStagingPath(
    organizationId,
    bindUploadPathToCreator(
      buildDocumentStoragePath({ organizationId, documentId, fileName: 'Annahme Lindenhof.pdf' }),
      CALLER_ID,
    ),
  );
  bucket.set(path, { body: '%PDF-1.7 signed', contentType: 'application/pdf' });
  return path;
}
const keys = () => [...bucket.keys()].sort();
const accept = (documentId: string, offer = offerId, attemptKey = crypto.randomUUID()) =>
  acceptOffer({
    offerId: offer,
    expectedVersion: 2,
    attemptKey,
    revision: 1,
    acceptedByName: 'Erika Musterfrau',
    acceptedOn: '2037-11-20',
    channel: 'unterschrift',
    note: '',
    chosenOptions: [],
    skontoTier: null,
    document: { documentId, fileName: 'Annahme Lindenhof.pdf' },
  });
let answer: () => { data: unknown; error: { code?: string; message: string } | null } = () => ({
  data: { acceptanceId: crypto.randomUUID(), version: 3, updatedAt: now, replay: false },
  error: null,
});
world.rpc = ({ args }) =>
  args.p_organization_id === ORGANIZATION_A && args.p_actor_id === CALLER_ID && args.p_offer_id === offerId
    ? answer()
    : { data: null, error: { code: 'P0001', message: 'offer_not_found' } };

// A field worker attaches nothing: refused before the database, the upload untouched.
const fieldUpload = stage('92200000-0000-4000-8000-000000000010');
signInAs(world, 'employee');
await assertRefused(
  world,
  [['acceptOffer with a document as employee', () => accept('92200000-0000-4000-8000-000000000010')]],
  { success: false, error: 'not_authorized' },
  'none',
);
assert.ok(bucket.has(fieldUpload), 'a refused field worker touched the upload');

// Another organization's offer: its revision is not read, nothing is copied, and the one call refuses it.
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  const before = keys();
  await assertRefused(
    world,
    [
      [
        'acceptOffer of a foreign offer',
        () => accept('92200000-0000-4000-8000-000000000010', foreignOfferId),
      ],
    ],
    { success: false, error: 'offer_not_found' },
    'one-call',
  );
  assert.deepEqual(keys(), before, 'a refused foreign Annahme copied an upload');
}
bucket.delete(fieldUpload);

// Büro attaches the signed copy: the one call carries the server's own copy of the session's
// upload, and once it is registered only that copy stays.
signInAs(world, 'buero');
stage('92200000-0000-4000-8000-000000000011');
world.rpcCalls.length = 0;
assert.deepEqual(await accept('92200000-0000-4000-8000-000000000011'), {
  success: true,
  offerId,
  version: 3,
  updatedAt: now,
});
const [call] = world.rpcCalls;
assert.equal(call?.name, 'accept_offer_with_document_and_skonto_choice');
const document = call?.args.p_document;
assert.ok(typeof document === 'object' && document !== null && 'storagePath' in document);
assert.deepEqual(
  { ...document, storagePath: undefined },
  {
    documentId: '92200000-0000-4000-8000-000000000011',
    storagePath: undefined,
    fileName: 'Annahme Lindenhof.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 15,
  },
);
const copyPath = String(document.storagePath);
assert.match(
  copyPath,
  new RegExp(`^${ORGANIZATION_A}/92200000-0000-4000-8000-000000000011/${CALLER_ID}/[0-9a-f-]{36}-`),
);
assert.deepEqual(keys(), [copyPath], 'a registered Annahme kept its upload or lost its copy');
bucket.delete(copyPath);

// The success response was lost after the server removed the staging upload.
// A committed acceptance is replayed without requiring those deleted bytes.
const replayKey = crypto.randomUUID();
world.tables.offer_events = [
  {
    id: crypto.randomUUID(),
    organization_id: ORGANIZATION_A,
    offer_id: offerId,
    event_type: 'accepted',
    attempt_key: replayKey,
  },
];
answer = () => ({ data: { acceptanceId: 'x', version: 3, updatedAt: now, replay: true }, error: null });
assert.deepEqual(await accept('92200000-0000-4000-8000-000000000011', offerId, replayKey), {
  success: true,
  offerId,
  version: 3,
  updatedAt: now,
});
assert.equal(bucket.size, 0, 'a committed acceptance replay touched storage');
// A committed replay can still have staging bytes, for example after a lost
// response. Remove only this caller's upload, preserving the registered copy
// and uploads owned by another person or organization.
const replayUpload = stage('92200000-0000-4000-8000-000000000011');
const foreignUpload = stage('92200000-0000-4000-8000-000000000011', ORGANIZATION_B);
const otherUserUpload = replayUpload.replace(CALLER_ID, '92200000-0000-4000-8000-000000000099');
bucket.set(otherUserUpload, { body: '%PDF-1.7 other', contentType: 'application/pdf' });
bucket.set(copyPath, { body: '%PDF-1.7 registered', contentType: 'application/pdf' });
assert.equal((await accept('92200000-0000-4000-8000-000000000011', offerId, replayKey)).success, true);
assert.ok(!bucket.has(replayUpload), 'a committed acceptance replay left its staging upload');
assert.deepEqual(
  keys(),
  [copyPath, foreignUpload, otherUserUpload].sort(),
  'a committed acceptance replay removed registered bytes or another caller’s upload',
);
bucket.clear();
world.tables.offer_events = [];

// The first read sees no event; the original request commits and removes
// staging immediately before this retry copies it. The retry must still replay.
const racingKey = crypto.randomUUID();
const racingUpload = stage('92200000-0000-4000-8000-000000000014');
const getObject = bucket.get.bind(bucket);
const racingCopy = spyOn(bucket, 'get').mockImplementationOnce((key) => {
  world.tables.offer_events = [
    {
      id: crypto.randomUUID(),
      organization_id: ORGANIZATION_A,
      offer_id: offerId,
      event_type: 'accepted',
      attempt_key: racingKey,
    },
  ];
  bucket.delete(racingUpload);
  return getObject(key);
});
assert.deepEqual(await accept('92200000-0000-4000-8000-000000000014', offerId, racingKey), {
  success: true,
  offerId,
  version: 3,
  updatedAt: now,
});
racingCopy.mockRestore();
assert.equal(bucket.size, 0, 'a racing committed acceptance replay touched storage');
world.tables.offer_events = [];

// A refused or replayed Annahme keeps neither copy nor upload; after an unknown outcome
// both stay, since the Annahme may still commit and a retry copies the upload again.
const outcomes = [
  ['refused', () => ({ data: null, error: { code: 'P0001', message: 'offer_changed' } }), 0],
  [
    'replayed',
    () => ({ data: { acceptanceId: 'x', version: 3, updatedAt: now, replay: true }, error: null }),
    0,
  ],
  ['unknown', () => ({ data: null, error: { message: 'fetch failed' } }), 2],
] as const;
for (const [label, outcome, kept] of outcomes) {
  answer = outcome;
  stage('92200000-0000-4000-8000-000000000012');
  const result = await accept('92200000-0000-4000-8000-000000000012');
  if (label === 'unknown') assert.deepEqual(result, { success: false, error: 'save_outcome_unknown' });
  assert.equal(bucket.size, kept, `a ${label} Annahme left ${keys().join(', ')}`);
  bucket.clear();
}

// An upload that never reached storage is refused before the call.
world.rpcCalls.length = 0;
assert.deepEqual(await accept('92200000-0000-4000-8000-000000000013'), {
  success: false,
  error: 'file_missing',
});
assert.equal(world.rpcCalls.length, 0);

// The field worker on a job of the same customer gets no signed URL for the attached document;
// the office does.
signInAs(world, 'employee');
assert.deepEqual(await getDocumentSignedUrl(attachedId), { success: false, error: 'not_authorized' });
signInAs(world, 'buero');
assert.equal((await getDocumentSignedUrl(attachedId)).success, true);
