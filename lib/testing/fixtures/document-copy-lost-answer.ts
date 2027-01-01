// The actual document and folder copy over the in-memory database and an
// in-memory bucket behind the actual storage adapter
// (werk-flow/werkflow-planning#1305). The database function stand-ins commit
// like `copy_document_file` and `copy_document_folder`, and each scenario decides
// whether the answer arrives. A copy whose answer got lost keeps its files and
// is the result when it was saved. A refused copy leaves no file, also when the
// source got another file after the copy read it (werk-flow/werkflow-planning#1527).
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  installActionWorld,
  listProfileReferencesInWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

const bucket = installInMemoryBucket();
const now = '2026-10-01T08:00:00.000Z';
const sourceFolderId = '13050000-0000-4000-8000-000000000001';
const sourceDocumentId = '13050000-0000-4000-8000-000000000002';
const sourcePath = `${ORGANIZATION_A}/${sourceDocumentId}/aufmass.pdf`;
const stored = { body: 'original', contentType: 'application/pdf' };

const document = (id: string, folderId: string | null, storagePath: string, displayName: string) => ({
  id,
  organization_id: ORGANIZATION_A,
  folder_id: folderId,
  storage_bucket: 'organization-documents',
  storage_path: storagePath,
  original_file_name: 'aufmass.pdf',
  display_name: displayName,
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
});
const folder = (id: string, name: string) => ({
  id,
  organization_id: ORGANIZATION_A,
  parent_folder_id: null,
  name,
  created_by: CALLER_ID,
  deleted_at: null,
  created_at: now,
  updated_at: now,
});

const world = installActionWorld({
  documents: [],
  document_folders: [],
  document_links: [],
  personnel_documents: [],
  profiles: [],
});

/** What the copy's database call does. */
type Registration =
  | 'answered'
  | 'refused'
  | 'source_replaced'
  | 'lost_before_commit'
  | 'lost_after_commit'
  | 'lost_and_unread';
let registration: Registration = 'answered';
const lostAnswer = { data: null, error: { code: '', message: 'TypeError: fetch failed' } };

/** The path the copy names as its source file. */
function sentSourcePath(name: string, args: Record<string, unknown>): unknown {
  if (name === 'copy_document_file') return args.p_source_storage_path;
  assert.ok(Array.isArray(args.p_documents));
  return args.p_documents[0]?.sourceStoragePath;
}

function commitCopy(name: string, args: Record<string, unknown>): Record<string, unknown> {
  if (name === 'copy_document_file') {
    const row = document(
      String(args.p_document_id),
      null,
      String(args.p_storage_path),
      String(args.p_display_name),
    );
    world.tables.documents?.push(row);
    return row;
  }
  assert.ok(Array.isArray(args.p_folders) && Array.isArray(args.p_documents));
  const [root] = args.p_folders.map((planned) => folder(planned.id, planned.name));
  assert.ok(root);
  world.tables.document_folders?.push(root);
  for (const planned of args.p_documents) {
    world.tables.documents?.push(
      document(planned.id, planned.folderId, planned.storagePath, planned.displayName),
    );
  }
  return root;
}

world.rpc = ({ name, args }) => {
  if (name === 'list_profile_references') return listProfileReferencesInWorld(world, args);
  assert.ok(name === 'copy_document_file' || name === 'copy_document_folder', name);
  const source = tableRows(world, 'documents').find((row) => row.id === sourceDocumentId);
  assert.ok(source);
  if (registration === 'source_replaced') {
    source.storage_path = `${ORGANIZATION_A}/${sourceDocumentId}/versions/2-aufmass.pdf`;
  }
  if (sentSourcePath(name, args) !== source.storage_path) {
    return { data: null, error: { code: 'P0001', message: 'version_conflict' } };
  }
  if (registration === 'refused') {
    return { data: null, error: { code: 'P0001', message: 'folder_not_found' } };
  }
  if (registration === 'lost_before_commit') return lostAnswer;
  const row = commitCopy(name, args);
  if (registration === 'answered') return { data: structuredClone(row), error: null };
  if (registration === 'lost_and_unread') {
    world.failingTables.add(name === 'copy_document_file' ? 'documents' : 'document_folders');
  }
  return lostAnswer;
};

const { copyDocument } = await import('@/lib/documents/library-actions');
const { copyDocumentFolder } = await import('@/lib/documents/folder-actions');

signInAs(world, 'buero');

for (const [kind, copy] of [
  ['document', () => copyDocument({ documentId: sourceDocumentId })],
  ['folder', () => copyDocumentFolder({ folderId: sourceFolderId })],
] as const) {
  /** Copies once and returns the answer, the saved copies' paths and the files beside the source. */
  const run = async (outcome: Registration) => {
    registration = outcome;
    bucket.clear();
    bucket.set(sourcePath, stored);
    world.tables.document_folders = [folder(sourceFolderId, 'Pläne')];
    world.tables.documents = [document(sourceDocumentId, sourceFolderId, sourcePath, 'aufmass.pdf')];
    const result = await copy();
    world.failingTables.clear();
    assert.ok(bucket.has(sourcePath), `${kind}, ${outcome}: the original file is gone`);
    return {
      result,
      saved: tableRows(world, 'documents')
        .filter((row) => row.id !== sourceDocumentId)
        .map((row) => row.storage_path),
      files: [...bucket.keys()].filter((key) => key !== sourcePath),
    };
  };

  for (const outcome of ['answered', 'lost_after_commit'] as const) {
    const { result, saved, files } = await run(outcome);
    assert.ok(result.success, `${kind}, ${outcome}: a saved copy was reported as failed`);
    assert.equal(saved.length, 1);
    assert.deepEqual(files, saved, `${kind}, ${outcome}: the saved copy lost its file`);
  }

  // The copy is saved, but no read can show it: the failure is reported and the file stays.
  const unread = await run('lost_and_unread');
  assert.deepEqual(unread.result, { success: false, error: 'copy_failed' });
  assert.deepEqual(unread.files, unread.saved, `${kind}: a copy without proof lost its file`);

  // Nothing is saved yet, but the call may still commit: the file stays.
  const uncommitted = await run('lost_before_commit');
  assert.deepEqual(uncommitted.result, { success: false, error: 'copy_failed' });
  assert.equal(uncommitted.files.length, 1, `${kind}: an unknown outcome removed the file`);

  for (const [outcome, error] of [
    ['refused', 'folder_not_found'],
    ['source_replaced', 'version_conflict'],
  ] as const) {
    const { result, saved, files } = await run(outcome);
    assert.deepEqual(result, { success: false, error }, `${kind}, ${outcome}`);
    assert.deepEqual([saved, files], [[], []], `${kind}, ${outcome}: a refused copy left its file`);
  }
}
