// The actual version finalize over the in-memory database and an in-memory
// bucket behind the actual storage adapter. The database function stand-in
// commits like `finalize_document_version_upload`, and each scenario decides
// whether its answer arrives. A registration with an unknown outcome keeps
// the staged upload, so the retry saves the same file as the same version. A
// committed or refused one leaves no staged upload, and of two tries at once
// one saves the version and the other reports it saved.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

const bucket = installInMemoryBucket();
const contractId = '8e000000-0000-4000-8000-000000000031';
const originalPath = `${ORGANIZATION_A}/${contractId}/vertrag.pdf`;
const now = '2026-10-01T08:00:00.000Z';
const contract: Record<string, unknown> = {
  id: contractId,
  organization_id: ORGANIZATION_A,
  folder_id: null,
  storage_bucket: 'organization-documents',
  storage_path: originalPath,
  original_file_name: 'vertrag.pdf',
  display_name: 'vertrag.pdf',
  category: 'contract',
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
const world = installActionWorld({
  documents: [contract],
  document_versions: [],
  document_folders: [],
  document_links: [],
  personnel_documents: [],
  profiles: [],
});

// Like the database function, a commit archives the current file under its number.
function commitVersion(storagePath: string): void {
  world.tables.document_versions?.push({
    id: crypto.randomUUID(),
    organization_id: ORGANIZATION_A,
    document_id: contractId,
    version_number: contract.current_version_number,
    storage_path: contract.storage_path,
    uploaded_by: contract.uploaded_by,
  });
  Object.assign(contract, {
    current_version_number: Number(contract.current_version_number) + 1,
    storage_path: storagePath,
    uploaded_by: CALLER_ID,
  });
}

/** What the next registration call does; every later one commits and answers. */
type Registration =
  | 'lost_before_commit'
  | 'lost_after_commit'
  | 'refused'
  | 'overtaken'
  | 'overtaken_and_recategorized'
  | 'answered';
let nextRegistration: Registration = 'answered';
const lostAnswer = { data: null, error: { code: '', message: 'TypeError: fetch failed' } };

world.rpc = ({ name, args }) => {
  if (name !== 'finalize_document_version_upload') {
    return { data: null, error: { message: `${name} is outside this fixture` } };
  }
  const registration = nextRegistration;
  nextRegistration = 'answered';
  const storagePath = String(args.p_storage_path);
  if (registration === 'lost_before_commit') return lostAnswer;
  if (registration === 'refused') return { data: null, error: { code: 'P0001', message: 'document_filed' } };
  // The other try of the same upload commits first, from its own copy in the upload's folder.
  if (registration === 'overtaken') commitVersion(`${storagePath}-other-try`);
  if (registration === 'overtaken_and_recategorized') {
    commitVersion(`${storagePath}-other-try`);
    contract.category = 'photo';
  }
  if (contract.category !== 'contract') {
    return { data: null, error: { code: 'P0001', message: 'versioning_not_supported' } };
  }
  if (contract.current_version_number !== args.p_expected_version_number) {
    return { data: null, error: { code: 'P0001', message: 'version_conflict' } };
  }
  commitVersion(storagePath);
  return registration === 'lost_after_commit' ? lostAnswer : { data: structuredClone(contract), error: null };
};

const { uploadStagingPath } = await import('@/lib/storage/r2');
const { createDocumentVersionUploadTicket, finalizeDocumentVersionUpload } = await import(
  '@/lib/documents/upload-actions'
);

const upload = { body: 'version', contentType: 'application/pdf' };

/** A new version whose bytes reached storage; the bucket holds nothing else. */
async function transferVersion() {
  const result = await createDocumentVersionUploadTicket({
    documentId: contractId,
    fileName: 'vertrag.pdf',
    fileSizeBytes: 8,
    mimeType: 'application/pdf',
  });
  assert.ok(result.success, JSON.stringify(result));
  const { versionNumber, uploadId, storagePath } = result.ticket;
  const stagingPath = uploadStagingPath(ORGANIZATION_A, storagePath);
  bucket.clear();
  bucket.set(stagingPath, upload);
  return {
    versionNumber,
    storagePath,
    stagingPath,
    finalize: () =>
      finalizeDocumentVersionUpload({
        documentId: contractId,
        versionNumber,
        uploadId,
        fileName: 'vertrag.pdf',
      }),
  };
}

signInAs(world, 'buero');

// The registration fails once with an unknown outcome and never committed.
const lost = await transferVersion();
nextRegistration = 'lost_before_commit';
assert.deepEqual(await lost.finalize(), { success: false, error: 'version_failed' });
assert.ok(bucket.has(lost.stagingPath), 'an unknown outcome removed the staged version');
const retried = await lost.finalize();
assert.ok(retried.success, `the retry did not save the same file: ${JSON.stringify(retried)}`);
assert.equal(contract.current_version_number, lost.versionNumber);
assert.deepEqual(bucket.get(String(contract.storage_path)), upload, 'the retry saved another file');
assert.equal(bucket.has(lost.stagingPath), false, 'a saved version left its staged upload');

// The registration committed, and only its answer got lost.
const committed = await transferVersion();
nextRegistration = 'lost_after_commit';
assert.deepEqual(await committed.finalize(), { success: false, error: 'version_failed' });
assert.deepEqual(await committed.finalize(), { success: false, error: 'already_finalized' });
assert.equal(contract.current_version_number, committed.versionNumber, 'the retry saved the version twice');
assert.deepEqual([...bucket.keys()], [contract.storage_path], 'a saved version left another object');

// A confirmed refusal, by the database or by the document's category, leaves nothing.
const refused = await transferVersion();
nextRegistration = 'refused';
assert.deepEqual(await refused.finalize(), { success: false, error: 'document_filed' });
assert.deepEqual([...bucket.keys()], [], 'a refused version left its copy or its staged upload');
const recategorized = await transferVersion();
contract.category = 'photo';
assert.deepEqual(await recategorized.finalize(), { success: false, error: 'versioning_not_supported' });
assert.deepEqual([...bucket.keys()], [], 'a version its category refuses left its staged upload');
contract.category = 'contract';

// The other try commits between this one's reads and its registration.
const overtaken = await transferVersion();
nextRegistration = 'overtaken';
assert.deepEqual(
  await overtaken.finalize(),
  { success: false, error: 'already_finalized' },
  'a try the other one overtook reported a conflict with its own version',
);
assert.equal(contract.current_version_number, overtaken.versionNumber);
assert.deepEqual([...bucket.keys()], [], 'an overtaken try left its copy or the staged upload');

// The same, and a manager recategorized the document since, which the database refuses first.
const recategorizedSince = await transferVersion();
nextRegistration = 'overtaken_and_recategorized';
assert.deepEqual(
  await recategorizedSince.finalize(),
  { success: false, error: 'already_finalized' },
  'a saved version was reported as refused',
);
contract.category = 'contract';

// The staged upload goes while this try is about to copy it, together with what `meanwhile` does.
const readObject = bucket.get.bind(bucket);
function loseStagedUpload(stagingPath: string, meanwhile: () => void): void {
  bucket.get = (key) => {
    if (key === stagingPath && bucket.delete(key)) meanwhile();
    return readObject(key);
  };
}

// Another upload took the version number, and the other try of this one was refused and settled.
// The browser answers a missing upload with a new one, which would replace that version unseen.
const conflicting = await transferVersion();
const otherUploadPath = `${ORGANIZATION_A}/${contractId}/other-upload/vertrag.pdf`;
loseStagedUpload(conflicting.stagingPath, () => commitVersion(otherUploadPath));
assert.deepEqual(
  await conflicting.finalize(),
  { success: false, error: 'version_conflict' },
  'a version number another upload took was reported as a missing upload',
);
assert.equal(contract.storage_path, otherUploadPath);

// Without any newer version the upload is missing, and the browser sends it again.
const gone = await transferVersion();
loseStagedUpload(gone.stagingPath, () => {});
assert.deepEqual(await gone.finalize(), { success: false, error: 'file_missing' });

// The other try commits and removes the staged upload before this one copies it.
const missing = await transferVersion();
loseStagedUpload(missing.stagingPath, () => commitVersion(`${missing.storagePath}-other-try`));
assert.deepEqual(
  await missing.finalize(),
  { success: false, error: 'already_finalized' },
  'a try the other one overtook reported its upload missing',
);
assert.equal(contract.current_version_number, missing.versionNumber);

// This upload saved its version and another upload the next one, so only the archived version
// tells whose it is. While that read fails, nobody knows, and the answer is no conflict.
const archived = await transferVersion();
nextRegistration = 'lost_after_commit';
assert.deepEqual(await archived.finalize(), { success: false, error: 'version_failed' });
commitVersion(otherUploadPath);
world.failingTables.add('document_versions');
assert.deepEqual(
  await archived.finalize(),
  { success: false, error: 'load_failed' },
  'a failed read reported a conflict with the own version',
);
world.failingTables.delete('document_versions');
assert.deepEqual(await archived.finalize(), { success: false, error: 'already_finalized' });

// The same, and both versions land while this try is about to copy its staged upload.
const unread = await transferVersion();
loseStagedUpload(unread.stagingPath, () => {
  commitVersion(`${unread.storagePath}-other-try`);
  commitVersion(otherUploadPath);
  world.failingTables.add('document_versions');
});
assert.deepEqual(
  await unread.finalize(),
  { success: false, error: 'load_failed' },
  'a failed read after a lost staged upload reported a conflict with the own version',
);
world.failingTables.delete('document_versions');
assert.deepEqual(await unread.finalize(), { success: false, error: 'already_finalized' });
