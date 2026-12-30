// The actual document finalize over the in-memory database and an in-memory
// bucket behind the actual storage adapter. The database function stand-in
// commits like `finalize_document_upload`, and each scenario decides whether
// its answer arrives. A registration with an unknown outcome keeps the staged
// upload, so the retry registers the same file under the same id. A committed
// or refused registration leaves no staged upload, and two tries at once
// register one document.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  listProfileReferencesInWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

const bucket = installInMemoryBucket();
const now = '2026-10-01T08:00:00.000Z';
const world = installActionWorld({
  documents: [],
  document_folders: [],
  document_links: [],
  personnel_documents: [],
  profiles: [],
});

function commitDocument(documentId: string, storagePath: string): Record<string, unknown> {
  const row = {
    id: documentId,
    organization_id: ORGANIZATION_A,
    folder_id: null,
    storage_bucket: 'organization-documents',
    storage_path: storagePath,
    original_file_name: 'aufmass.pdf',
    display_name: 'aufmass.pdf',
    category: 'other',
    mime_type: 'application/pdf',
    size_bytes: 8,
    current_version_number: 1,
    uploaded_by: CALLER_ID,
    deleted_at: null,
    filed_at: null,
    filed_by: null,
    created_at: now,
    updated_at: now,
  };
  world.tables.documents?.push(row);
  return row;
}

/** What the next registration call does; every later one commits and answers. */
type Registration = 'lost_before_commit' | 'lost_after_commit' | 'refused' | 'answered';
let nextRegistration: Registration = 'answered';
const lostAnswer = { data: null, error: { code: '', message: 'TypeError: fetch failed' } };

world.rpc = ({ name, args }) => {
  if (name === 'queue_storage_purge') return { data: null, error: null };
  if (name === 'list_profile_references') return listProfileReferencesInWorld(world, args);
  if (name !== 'finalize_document_upload') {
    return { data: null, error: { message: `${name} is outside this fixture` } };
  }
  const registration = nextRegistration;
  nextRegistration = 'answered';
  if (registration === 'lost_before_commit') return lostAnswer;
  if (registration === 'refused') return { data: null, error: { code: 'P0001', message: 'link_failed' } };
  const documentId = String(args.p_document_id);
  if (tableRows(world, 'documents').some((row) => row.id === documentId)) {
    return { data: null, error: { code: 'P0001', message: 'already_finalized' } };
  }
  const row = commitDocument(documentId, String(args.p_storage_path));
  return registration === 'lost_after_commit' ? lostAnswer : { data: structuredClone(row), error: null };
};

const { uploadStagingPath } = await import('@/lib/storage/r2');
const { createDocumentUploadTicket, finalizeDocumentUpload } = await import('@/lib/documents/upload-actions');

const upload = { body: 'original', contentType: 'application/pdf' };

/** A new upload whose bytes reached storage; the bucket holds nothing else. */
async function transferDocument(stored = upload) {
  const result = await createDocumentUploadTicket({
    kind: 'library',
    expectedOrganizationId: ORGANIZATION_A,
    fileName: 'aufmass.pdf',
    fileSizeBytes: 8,
    mimeType: 'application/pdf',
  });
  assert.ok(result.success, JSON.stringify(result));
  const { documentId, storagePath } = result.ticket;
  const stagingPath = uploadStagingPath(ORGANIZATION_A, storagePath);
  bucket.clear();
  bucket.set(stagingPath, stored);
  return {
    documentId,
    storagePath,
    stagingPath,
    finalize: () =>
      finalizeDocumentUpload({
        kind: 'library',
        expectedOrganizationId: ORGANIZATION_A,
        documentId,
        fileName: 'aufmass.pdf',
      }),
    registered: () => tableRows(world, 'documents').filter((row) => row.id === documentId),
  };
}

signInAs(world, 'buero');

// The upload sends the file's own name, also when a document has it: the
// database function numbers a taken name (werk-flow/werkflow-planning#1303).
commitDocument('30000000-0000-4000-8000-0000000000f1', `${ORGANIZATION_A}/taken/aufmass.pdf`);
const taken = await transferDocument();
assert.ok((await taken.finalize()).success);
assert.equal(
  world.rpcCalls.find((call) => call.name === 'finalize_document_upload')?.args.p_display_name,
  'aufmass.pdf',
);

// The registration fails once with an unknown outcome and never committed.
const lost = await transferDocument();
nextRegistration = 'lost_before_commit';
assert.deepEqual(await lost.finalize(), { success: false, error: 'create_failed' });
assert.ok(bucket.has(lost.stagingPath), 'an unknown outcome removed the staged upload');
const retried = await lost.finalize();
assert.ok(retried.success, `the retry did not register the same file: ${JSON.stringify(retried)}`);
assert.equal(retried.document.id, lost.documentId, 'the retry registered another document');
assert.equal(lost.registered().length, 1);
assert.deepEqual(
  bucket.get(String(lost.registered()[0]?.storage_path)),
  upload,
  'the retry kept another file',
);
assert.equal(bucket.has(lost.stagingPath), false, 'a committed registration left its staged upload');

// The registration committed, and only its answer got lost: the retry finds it registered.
const committed = await transferDocument();
nextRegistration = 'lost_after_commit';
assert.deepEqual(await committed.finalize(), { success: false, error: 'create_failed' });
const committedPath = String(committed.registered()[0]?.storage_path);
assert.deepEqual(await committed.finalize(), { success: false, error: 'already_finalized' });
assert.equal(committed.registered().length, 1, 'the retry registered the upload twice');
assert.deepEqual([...bucket.keys()], [committedPath], 'a registered upload left another object');

// Cleanup on a switched retry removes only staging, even if the first registration committed.
const switched = await transferDocument();
nextRegistration = 'lost_after_commit';
assert.deepEqual(await switched.finalize(), { success: false, error: 'create_failed' });
world.memberships.push({ orgId: ORGANIZATION_B, role: 'buero' });
world.activeOrganizationCookie = ORGANIZATION_B;
assert.deepEqual(await switched.finalize(), { success: false, error: 'organization_changed' });
assert.deepEqual([...bucket.keys()], [switched.registered()[0]?.storage_path]);
assert.equal(switched.registered().length, 1);
signInAs(world, 'buero');

// A confirmed refusal of the database, and a file the check refuses, leave nothing.
const refused = await transferDocument();
nextRegistration = 'refused';
assert.deepEqual(await refused.finalize(), { success: false, error: 'link_failed' });
assert.deepEqual([...bucket.keys()], [], 'a refused registration left its copy or its staged upload');
const empty = await transferDocument({ body: '', contentType: 'application/pdf' });
assert.deepEqual(await empty.finalize(), { success: false, error: 'file_empty' });
assert.deepEqual([...bucket.keys()], [], 'an empty file left its copy or its staged upload');

// Two tries at once register one document and leave one object.
const twice = await transferDocument();
const outcomes = await Promise.all([twice.finalize(), twice.finalize()]);
assert.deepEqual(outcomes.map((outcome) => (outcome.success ? 'saved' : outcome.error)).sort(), [
  'already_finalized',
  'saved',
]);
assert.deepEqual(
  [...bucket.keys()],
  twice.registered().map((row) => String(row.storage_path)),
  'two tries at once left another object',
);

// The other try commits and removes the staged upload after this one found no
// registration: this one answers that the upload is registered. `file_missing`
// would make the browser send the file again under a new id.
const overtaken = await transferDocument();
const readObject = bucket.get.bind(bucket);
bucket.get = (key) => {
  if (key === overtaken.stagingPath && overtaken.registered().length === 0) {
    commitDocument(overtaken.documentId, `${overtaken.storagePath}-other-try`);
    bucket.delete(key);
  }
  return readObject(key);
};
assert.deepEqual(
  await overtaken.finalize(),
  { success: false, error: 'already_finalized' },
  'a try the other one overtook reported its upload missing',
);
assert.equal(overtaken.registered().length, 1);

// The staged upload is gone and the read that would show the other try's registration fails:
// nothing says the upload is missing, so the browser must not send the file again.
const unread = await transferDocument();
bucket.get = (key) => {
  if (key === unread.stagingPath && bucket.delete(key)) {
    commitDocument(unread.documentId, `${unread.storagePath}-other-try`);
    world.failingTables.add('documents');
  }
  return readObject(key);
};
assert.deepEqual(
  await unread.finalize(),
  { success: false, error: 'load_failed' },
  'a failed read reported the upload missing',
);
world.failingTables.delete('documents');
assert.deepEqual(await unread.finalize(), { success: false, error: 'already_finalized' });
assert.equal(unread.registered().length, 1);
