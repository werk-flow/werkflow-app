// The actual version finalize over the in-memory database and an in-memory
// bucket behind the actual storage adapter. The database function stand-in
// commits like `finalize_document_version_upload`, and each scenario decides
// whether its answer arrives. A registration with an unknown outcome keeps
// the staged upload, so the retry saves the same file as the same version. A
// committed or refused one leaves no staged upload, and of two tries at once
// one saves the version and the other reports it saved. The actual browser
// helper then keeps the first try's version number across its retries, also
// when that try stored no bytes (werk-flow/werkflow-planning#1214).
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import { installBrowserTransfer } from './browser-transfer';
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
  if (name === 'queue_storage_purge') return { data: null, error: null };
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

// The browser helper over the same actions. `beforeTicket` runs once, right before the next ticket is asked for.
const transfer = installBrowserTransfer(bucket);
let beforeTicket: (() => void) | null = null;
mock.module('@/lib/documents/upload-actions', () => ({
  createDocumentUploadTicket: () => assert.fail('a version upload asked for a library ticket'),
  finalizeDocumentUpload: () => assert.fail('a version upload registered a library upload'),
  finalizeDocumentVersionUpload,
  createDocumentVersionUploadTicket: (input: Parameters<typeof createDocumentVersionUploadTicket>[0]) => {
    const run = beforeTicket;
    beforeTicket = null;
    run?.();
    return createDocumentVersionUploadTicket(input);
  },
}));
const { uploadDocumentVersionDirect } = await import('@/lib/documents/upload-client');
type Outcome = Awaited<ReturnType<typeof uploadDocumentVersionDirect>>;

async function tryUpload(earlier: Outcome | null, transfers: number): Promise<Outcome> {
  transfer.sent = 0;
  const outcome = await uploadDocumentVersionDirect({
    documentId: contractId,
    file: new File(['version'], 'vertrag.pdf', { type: 'application/pdf' }),
    transferred: earlier?.status === 'failed' ? earlier.transferred : null,
  });
  assert.equal(transfer.sent, transfers, `transfers of a try that ended ${JSON.stringify(outcome)}`);
  return outcome;
}
function assertFailed(outcome: Outcome, reason: string, message: string): void {
  assert.equal(outcome.status === 'failed' ? outcome.reason : outcome.status, reason, message);
}

/** A first try that leaves no stored original: its transfer broke off, or it failed to register and the original is gone. */
const firstTries = {
  'a broken transfer': async () => {
    transfer.next = 'broken_off';
    const outcome = await tryUpload(null, 1);
    assertFailed(outcome, 'interrupted', 'a broken transfer');
    return outcome;
  },
  'a missing original': async () => {
    nextRegistration = 'lost_before_commit';
    const outcome = await tryUpload(null, 1);
    assertFailed(outcome, 'not_saved', 'a lost registration');
    bucket.clear();
    return outcome;
  },
};
for (const [label, firstTry] of Object.entries(firstTries)) {
  // Another upload saves a version between the tries, or between the retry's own two requests.
  for (const moment of ['between the tries', 'before the new ticket'] as const) {
    const first = await firstTry();
    if (moment === 'between the tries') commitVersion(otherUploadPath);
    else beforeTicket = () => commitVersion(otherUploadPath);
    const current: number =
      Number(contract.current_version_number) + (moment === 'between the tries' ? 0 : 1);
    assertFailed(await tryUpload(first, 0), 'version_conflict', `${label}, ${moment}`);
    assert.equal(contract.storage_path, otherUploadPath, `${label}, ${moment}: the version was replaced`);
    assert.equal(contract.current_version_number, current);
  }

  // Without a version in between, the retry sends the file and saves it under the first number.
  const expected: number = Number(contract.current_version_number) + 1;
  const saved = await tryUpload(await firstTry(), 1);
  assert.equal(saved.status, 'saved', label);
  assert.equal(contract.current_version_number, expected, label);

  // A refused ticket in between does not make the next retry forget the number.
  const first = await firstTry();
  beforeTicket = () => world.failingTables.add('documents');
  const unread = await tryUpload(first, 0);
  world.failingTables.delete('documents');
  assertFailed(unread, 'not_saved', `${label}, a failed ticket`);
  commitVersion(otherUploadPath);
  assertFailed(await tryUpload(unread, 0), 'version_conflict', `${label}, a failed ticket`);
}

// The bytes arrived although the transfer looked broken: the retry registers them and sends nothing.
transfer.next = 'stored_answer_lost';
const arrived = await tryUpload(null, 1);
assertFailed(arrived, 'interrupted', 'a transfer whose answer got lost');
assert.equal((await tryUpload(arrived, 0)).status, 'saved');
