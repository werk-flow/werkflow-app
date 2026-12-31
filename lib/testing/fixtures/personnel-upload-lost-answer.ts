// The actual finalize and cleanup of a protected personnel upload over the
// in-memory database and an in-memory bucket behind the actual storage
// adapter (werk-flow/werkflow-planning#1213). The database function stand-in
// commits like `finalize_personnel_document_metadata`, which answers a replay
// of the same operation with the registered document, and each scenario
// decides whether its answer arrives. A registration with an unknown outcome
// keeps the staged upload, so the retry registers the same file. A committed
// or refused one leaves no staged upload.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

// Fixture-only value: it keys the upload cleanup token.
process.env.SUPABASE_SECRET_KEY = 'fixture-secret-key';

const bucket = installInMemoryBucket();
const employeeRecordId = '12130000-0000-4000-8000-000000000011';
const world = installActionWorld({
  employee_records: [{ id: employeeRecordId, organization_id: ORGANIZATION_A, user_id: null }],
  documents: [],
  document_audit_events: [],
});

function commitDocument(documentId: string, storagePath: string): void {
  world.tables.documents?.push({
    id: documentId,
    organization_id: ORGANIZATION_A,
    storage_path: storagePath,
    size_bytes: 8,
    mime_type: 'application/pdf',
    current_version_number: 1,
  });
}

/** What the next registration call does; every later one commits and answers. */
type Registration = 'lost_before_commit' | 'lost_after_commit' | 'refused' | 'answered';
let nextRegistration: Registration = 'answered';
/** Runs once, after the next registration committed and before the action reads again. */
let afterCommit: ((documentId: string) => unknown) | null = null;
const lostAnswer = { data: null, error: { code: '', message: 'TypeError: fetch failed' } };

world.rpc = ({ name, args }) => {
  if (name === 'queue_storage_purge') return { data: null, error: null };
  assert.equal(name, 'finalize_personnel_document_metadata');
  const registration = nextRegistration;
  nextRegistration = 'answered';
  if (registration === 'lost_before_commit') return lostAnswer;
  if (registration === 'refused')
    return { data: null, error: { code: 'P0001', message: 'operation_id_conflict' } };
  const documentId = String(args.p_document_id);
  if (!tableRows(world, 'documents').some((row) => row.id === documentId))
    commitDocument(documentId, String(args.p_storage_path));
  afterCommit?.(documentId);
  afterCommit = null;
  return registration === 'lost_after_commit' ? lostAnswer : { data: documentId, error: null };
};

const { uploadStagingPath } = await import('@/lib/storage/r2');
const {
  cleanupPersonnelDocumentUpload,
  createPersonnelDocumentUploadTicket,
  finalizePersonnelDocumentUpload,
} = await import('@/lib/personnel/lifecycle-actions');

const upload = { body: 'original', contentType: 'application/pdf' };

/** A new upload whose bytes reached storage; the bucket holds nothing else. */
async function transferDocument(stored = upload) {
  const file = {
    employeeRecordId,
    fileName: 'nachweis.pdf',
    accessClass: 'personnel_standard' as const,
    operationId: crypto.randomUUID(),
  };
  const result = await createPersonnelDocumentUploadTicket({
    ...file,
    fileSizeBytes: 8,
    mimeType: 'application/pdf',
  });
  assert.ok(result.success, JSON.stringify(result));
  const { documentId, storagePath, cleanupToken } = result.data;
  const stagingPath = uploadStagingPath(ORGANIZATION_A, storagePath);
  bucket.clear();
  bucket.set(stagingPath, stored);
  const request = { ...file, documentId, cleanupToken };
  return {
    documentId,
    storagePath,
    stagingPath,
    saved: { success: true, data: { documentId } },
    finalize: () =>
      finalizePersonnelDocumentUpload({
        ...request,
        documentType: 'Vertrag',
        evidenceState: 'valid',
        validUntil: null,
      }),
    cleanup: () => cleanupPersonnelDocumentUpload(request),
    registered: () => tableRows(world, 'documents').filter((row) => row.id === documentId),
  };
}

signInAs(world, 'admin');

// The registration fails once with an unknown outcome and never committed.
const lost = await transferDocument();
nextRegistration = 'lost_before_commit';
assert.deepEqual(await lost.finalize(), { success: false, error: 'mutation_failed' });
assert.ok(bucket.has(lost.stagingPath), 'an unknown outcome removed the staged upload');
assert.deepEqual(await lost.finalize(), lost.saved, 'the retry did not register the same file');
assert.equal(lost.registered().length, 1);
assert.deepEqual(
  bucket.get(String(lost.registered()[0]?.storage_path)),
  upload,
  'the retry kept another file',
);
assert.equal(bucket.has(lost.stagingPath), false, 'a committed registration left its staged upload');

// The registration committed, and only its answer got lost: the retry answers with the document.
const committed = await transferDocument();
nextRegistration = 'lost_after_commit';
assert.deepEqual(await committed.finalize(), { success: false, error: 'mutation_failed' });
assert.deepEqual(await committed.finalize(), committed.saved);
assert.equal(committed.registered().length, 1, 'the retry registered the upload twice');
assert.deepEqual(
  [...bucket.keys()],
  [String(committed.registered()[0]?.storage_path)],
  'a registered upload left another object',
);

// The browser gives up after that lost answer: its cleanup keeps the registered file only.
const givenUp = await transferDocument();
nextRegistration = 'lost_after_commit';
assert.deepEqual(await givenUp.finalize(), { success: false, error: 'mutation_failed' });
assert.deepEqual(await givenUp.cleanup(), { success: true });
assert.deepEqual(
  [...bucket.keys()],
  [String(givenUp.registered()[0]?.storage_path)],
  'the cleanup of a registered upload left its staged upload or removed the file',
);

// A confirmed refusal of the database, and a file the check refuses, leave nothing.
const refused = await transferDocument();
nextRegistration = 'refused';
assert.deepEqual(await refused.finalize(), { success: false, error: 'operation_id_conflict' });
assert.deepEqual([...bucket.keys()], [], 'a refused registration left its copy or its staged upload');
const empty = await transferDocument({ body: '', contentType: 'application/pdf' });
assert.deepEqual(await empty.finalize(), { success: false, error: 'file_missing' });
assert.deepEqual([...bucket.keys()], [], 'an empty file left its copy or its staged upload');

// Two tries at once both answer with the one registered document.
const twice = await transferDocument();
assert.deepEqual(await Promise.all([twice.finalize(), twice.finalize()]), [twice.saved, twice.saved]);
assert.equal(twice.registered().length, 1);
assert.deepEqual(
  [...bucket.keys()],
  [String(twice.registered()[0]?.storage_path)],
  'two tries at once left another object or removed the registered file',
);

// Without proof that the document holds another copy, the finalize keeps its
// own one: a new version moved the document's key, or the read failed.
for (const settle of [
  (documentId: string) => {
    const document = tableRows(world, 'documents').find((row) => row.id === documentId);
    Object.assign(document ?? {}, { current_version_number: 2, storage_path: 'next-version' });
  },
  () => world.failingTables.add('documents'),
]) {
  const unproven = await transferDocument();
  afterCommit = settle;
  assert.deepEqual(await unproven.finalize(), unproven.saved);
  world.failingTables.delete('documents');
  assert.equal(bucket.size, 1, 'a finalize without proof removed its copy or left the staged upload');
  assert.equal(bucket.has(unproven.stagingPath), false);
}

// The other try commits and removes the staged upload after this one found no registration.
const readObject = bucket.get.bind(bucket);
const overtaken = await transferDocument();
bucket.get = (key) => {
  if (key === overtaken.stagingPath && bucket.delete(key))
    commitDocument(overtaken.documentId, `${overtaken.storagePath}-other-try`);
  return readObject(key);
};
assert.deepEqual(
  await overtaken.finalize(),
  overtaken.saved,
  'a try the other one overtook reported its upload missing',
);

// The same, and the read that would show the other try's registration fails:
// nothing says the upload is missing.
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
assert.deepEqual(await unread.finalize(), unread.saved);

// An upload that never reached storage is missing.
const absent = await transferDocument();
bucket.clear();
assert.deepEqual(await absent.finalize(), { success: false, error: 'file_missing' });

// A failed read of the person's record is no refusal: the browser repeats the finalize.
const unreadRecord = await transferDocument();
world.failingTables.add('employee_records');
assert.deepEqual(await unreadRecord.finalize(), { success: false, error: 'load_failed' });
world.failingTables.delete('employee_records');
assert.ok(bucket.has(unreadRecord.stagingPath), 'a failed read removed the staged upload');
assert.deepEqual(await unreadRecord.finalize(), unreadRecord.saved);
