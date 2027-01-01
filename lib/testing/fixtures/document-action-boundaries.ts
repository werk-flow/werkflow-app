// Actual document library, folder, record-document and version actions over
// the in-memory database: a field worker is refused before any read or write,
// and a folder, document, customer, request, equipment, service case,
// maintenance coverage or employee of another organization is not found
// before any write; storage is never reached on a refusal. A trashed personnel
// document of an Admin-only access class comes back only through an Admin. A
// release lets Büro read an Admin-only personnel document about themselves,
// never change it: every document write refuses it, and an Admin's write and
// Büro's write of a standard personnel document still reach their function.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownFolderId = '8f000000-0000-4000-8000-000000000001';
const childFolderId = '8f000000-0000-4000-8000-000000000013';
const foreignFolderId = '8f000000-0000-4000-8000-000000000002';
const foreignDocumentId = '8f000000-0000-4000-8000-000000000003';
const foreignDeletedDocumentId = '8f000000-0000-4000-8000-000000000004';
const foreignClientId = '8f000000-0000-4000-8000-000000000005';
const foreignRequestId = '8f000000-0000-4000-8000-000000000006';
const foreignEquipmentId = '8f000000-0000-4000-8000-000000000007';
const foreignServiceCaseId = '8f000000-0000-4000-8000-000000000008';
const foreignCoverageId = '8f000000-0000-4000-8000-000000000009';
const foreignMemberId = '8f000000-0000-4000-8000-00000000000a';
const restrictedDeletedDocumentId = '8f000000-0000-4000-8000-00000000000b';
const standardDeletedDocumentId = '8f000000-0000-4000-8000-00000000000c';
const ownEmployeeRecordId = '8f000000-0000-4000-8000-00000000000d';
const releasedRestrictedDocumentId = '8f000000-0000-4000-8000-00000000000e';
const releasedHealthDocumentId = '8f000000-0000-4000-8000-00000000000f';
const ownStandardDocumentId = '8f000000-0000-4000-8000-000000000010';
const ownClientId = '8f000000-0000-4000-8000-000000000011';
const releasedRestrictedLinkId = '8f000000-0000-4000-8000-000000000012';

const folder = (id: string, organizationId: string) => ({
  id,
  organization_id: organizationId,
  parent_folder_id: null,
  name: 'Verträge',
  deleted_at: null,
});
const document = (id: string, deletedAt: string | null, organizationId = ORGANIZATION_B) => ({
  id,
  organization_id: organizationId,
  folder_id: null,
  storage_path: `${organizationId}/${id}/vertrag.pdf`,
  display_name: 'vertrag.pdf',
  category: 'contract',
  current_version_number: 1,
  deleted_at: deletedAt,
});

const world = installActionWorld({
  document_folders: [folder(ownFolderId, ORGANIZATION_A), folder(foreignFolderId, ORGANIZATION_B)],
  documents: [
    document(foreignDocumentId, null),
    document(foreignDeletedDocumentId, '2026-10-01T08:00:00Z'),
    document(restrictedDeletedDocumentId, '2026-10-01T08:00:00Z', ORGANIZATION_A),
    document(standardDeletedDocumentId, '2026-10-01T08:00:00Z', ORGANIZATION_A),
    document(releasedRestrictedDocumentId, null, ORGANIZATION_A),
    document(releasedHealthDocumentId, null, ORGANIZATION_A),
    document(ownStandardDocumentId, null, ORGANIZATION_A),
  ],
  employee_records: [{ id: ownEmployeeRecordId, organization_id: ORGANIZATION_A, user_id: CALLER_ID }],
  personnel_documents: [
    {
      organization_id: ORGANIZATION_A,
      document_id: restrictedDeletedDocumentId,
      access_class: 'health_evidence',
    },
    {
      organization_id: ORGANIZATION_A,
      document_id: standardDeletedDocumentId,
      access_class: 'personnel_standard',
    },
    ...(
      [
        [releasedRestrictedDocumentId, 'admin_restricted'],
        [releasedHealthDocumentId, 'health_evidence'],
        [ownStandardDocumentId, 'personnel_standard'],
      ] as const
    ).map(([documentId, accessClass]) => ({
      organization_id: ORGANIZATION_A,
      document_id: documentId,
      employee_record_id: ownEmployeeRecordId,
      access_class: accessClass,
      personnel_document_releases: [{ document_version_number: 1, revoked_at: null }],
    })),
  ],
  document_links: [
    {
      id: releasedRestrictedLinkId,
      organization_id: ORGANIZATION_A,
      document_id: releasedRestrictedDocumentId,
      client_id: ownClientId,
    },
  ],
  clients: [
    { id: foreignClientId, organization_id: ORGANIZATION_B },
    { id: ownClientId, organization_id: ORGANIZATION_A },
  ],
  client_requests: [{ id: foreignRequestId, organization_id: ORGANIZATION_B }],
  installed_equipment: [{ id: foreignEquipmentId, organization_id: ORGANIZATION_B }],
  service_cases: [{ id: foreignServiceCaseId, organization_id: ORGANIZATION_B }],
  maintenance_coverages: [{ id: foreignCoverageId, organization_id: ORGANIZATION_B }],
  organization_members: [{ user_id: foreignMemberId, organization_id: ORGANIZATION_B, role: 'employee' }],
});
// Storage stands in so a write that passes authorization signs no real URL. A refusal reaches it only to
// remove the caller's own staged upload.
const storageCalls: string[] = [];
const discardedPaths: string[] = [];
const recordStorage =
  (name: string) =>
  async (...args: unknown[]) => {
    storageCalls.push(name);
    return name === 'createSignedUploadUrl' ? 'https://storage.example.test/upload' : args;
  };
mock.module('@/lib/storage/r2', () => ({
  copyStorageObject: recordStorage('copyStorageObject'),
  createSignedDownloadUrl: recordStorage('createSignedDownloadUrl'),
  createSignedUploadUrl: recordStorage('createSignedUploadUrl'),
  signReservedUploadUrl: recordStorage('signReservedUploadUrl'),
  discardStorageObjects: async ({ paths }: { paths: string[] }) => {
    discardedPaths.push(...paths);
  },
  copyStagedUpload: recordStorage('copyStagedUpload'),
  uploadStagingPath: (organizationId: string, path: string) =>
    `${organizationId}/staging/${path.slice(organizationId.length + 1)}`,
}));
const {
  getAttachableDocuments,
  getRequestDocuments,
  getDocumentLinkEmployees,
  getClientDocuments,
  getEquipmentDocuments,
  getServiceCaseDocuments,
  getMaintenanceCoverageDocuments,
  getEmployeeDocuments,
  linkDocumentsToTarget,
  permanentlyDeleteDocument,
  unlinkDocument,
  updateDocumentLinks,
} = await import('@/lib/documents/actions');
const {
  getDocumentFolderOptions,
  createDocumentFolder,
  renameDocumentFolder,
  moveDocumentFolder,
  copyDocumentFolder,
  deleteDocumentFolder,
} = await import('@/lib/documents/folder-actions');
const {
  copyDocument,
  deleteDocument,
  getDocumentLibrary,
  moveDocument,
  renameDocument,
  restoreDocument,
  updateDocumentCategory,
} = await import('@/lib/documents/library-actions');
const { createDocumentVersionUploadTicket, finalizeDocumentVersionUpload } = await import(
  '@/lib/documents/upload-actions'
);

const recordReads = [
  [
    'getAttachableDocuments',
    () => getAttachableDocuments({ targetType: 'client', targetId: foreignClientId }),
    'client_not_found',
  ],
  ['getRequestDocuments', () => getRequestDocuments(foreignRequestId), 'request_not_found'],
  ['getClientDocuments', () => getClientDocuments(foreignClientId), 'client_not_found'],
  ['getEquipmentDocuments', () => getEquipmentDocuments(foreignEquipmentId), 'installed_equipment_not_found'],
  ['getServiceCaseDocuments', () => getServiceCaseDocuments(foreignServiceCaseId), 'service_case_not_found'],
  [
    'getMaintenanceCoverageDocuments',
    () => getMaintenanceCoverageDocuments(foreignCoverageId),
    'maintenance_coverage_not_found',
  ],
  ['getEmployeeDocuments', () => getEmployeeDocuments(foreignMemberId), 'employee_not_found'],
  ['getDocumentLibrary', () => getDocumentLibrary({ folderId: foreignFolderId }), 'folder_not_found'],
] as const;
const libraryWrites = [
  [
    'renameDocument',
    () => renameDocument({ documentId: foreignDocumentId, displayName: 'neu.pdf' }),
    'document_not_found',
  ],
  [
    'updateDocumentCategory',
    () => updateDocumentCategory({ documentId: foreignDocumentId, category: 'invoice' }),
    'document_not_found',
  ],
  [
    'moveDocument',
    () => moveDocument({ documentId: foreignDocumentId, folderId: ownFolderId }),
    'document_not_found',
  ],
  ['deleteDocument', () => deleteDocument(foreignDocumentId), 'document_not_found'],
  ['updateDocumentLinks', () => updateDocumentLinks({ documentId: foreignDocumentId }), 'document_not_found'],
  [
    'createDocumentFolder',
    () =>
      createDocumentFolder({
        expectedOrganizationId: ORGANIZATION_A,
        name: 'Angebote',
        parentFolderId: foreignFolderId,
      }),
    'folder_not_found',
  ],
  [
    'moveDocumentFolder',
    () => moveDocumentFolder({ folderId: foreignFolderId, parentFolderId: ownFolderId }),
    'folder_not_found',
  ],
  ['copyDocumentFolder', () => copyDocumentFolder({ folderId: foreignFolderId }), 'folder_not_found'],
  [
    'renameDocumentFolder',
    () => renameDocumentFolder({ folderId: foreignFolderId, name: 'Angebote' }),
    'update_failed',
  ],
  ['copyDocument', () => copyDocument({ documentId: foreignDocumentId }), 'document_not_found'],
  ['restoreDocument', () => restoreDocument(foreignDeletedDocumentId), 'document_not_found'],
  [
    'permanentlyDeleteDocument',
    () => permanentlyDeleteDocument(foreignDeletedDocumentId),
    'document_not_found',
  ],
  [
    'createDocumentVersionUploadTicket',
    () =>
      createDocumentVersionUploadTicket({
        documentId: foreignDocumentId,
        fileName: 'vertrag.pdf',
        fileSizeBytes: 2048,
        mimeType: 'application/pdf',
      }),
    'document_not_found',
  ],
  [
    'finalizeDocumentVersionUpload',
    () =>
      finalizeDocumentVersionUpload({
        documentId: foreignDocumentId,
        versionNumber: 2,
        uploadId: '8e000000-0000-4000-8000-0000000000ff',
        fileName: 'vertrag.pdf',
      }),
    'document_not_found',
  ],
] as const;
const deleteForeignFolder = ['deleteDocumentFolder', () => deleteDocumentFolder(foreignFolderId)] as const;
const optionReads = [
  ['getDocumentFolderOptions', () => getDocumentFolderOptions()],
  ['getDocumentLinkEmployees', () => getDocumentLinkEmployees()],
] as const;
const asCall = ([name, call]: readonly [string, () => Promise<unknown>, string?]) => [name, call] as const;

// Field workers are refused every library read and write before any row is read.
signInAs(world, 'employee');
await assertRefused(
  world,
  [...optionReads, ...recordReads.map(asCall), ...libraryWrites.map(asCall), deleteForeignFolder],
  { success: false, error: 'not_authorized' },
  'reads',
);

// Büro does not find another organization's records, folders or documents,
// and no refusal writes a row or calls a write function.
signInAs(world, 'buero');
for (const [name, call, error] of [...recordReads, ...libraryWrites]) {
  await assertRefused(world, [[name, call]], { success: false, error }, 'reads');
}
// The one call that deletes a folder names the caller's organization, so it finds no foreign folder.
const answerNothing = world.rpc;
refuseForeignIds(world, new Map([[foreignFolderId, 'folder_not_found']]));
await assertRefused(world, [deleteForeignFolder], { success: false, error: 'folder_not_found' }, 'one-call');
world.rpc = answerNothing;
const options = await getDocumentFolderOptions();
assert.ok(options.success, 'the folder options failed');
assert.deepEqual(
  options.folders.map((option) => option.id),
  [ownFolderId],
);

// Büro neither restores nor deletes a trashed Admin-only personnel document,
// and restores a standard one; an Admin restores the Admin-only one.
await assertRefused(
  world,
  [
    ['restoreDocument', () => restoreDocument(restrictedDeletedDocumentId)],
    ['permanentlyDeleteDocument', () => permanentlyDeleteDocument(restrictedDeletedDocumentId)],
  ],
  { success: false, error: 'not_authorized' },
  'reads',
);
// A failed protection read refuses too; it never counts as an unprotected document.
world.failingTables.add('personnel_documents');
await assertRefused(
  world,
  [
    ['restoreDocument', () => restoreDocument(restrictedDeletedDocumentId)],
    ['permanentlyDeleteDocument', () => permanentlyDeleteDocument(restrictedDeletedDocumentId)],
  ],
  { success: false, error: 'load_failed' },
  'reads',
);
world.failingTables.delete('personnel_documents');
for (const [role, documentId] of [
  ['buero', standardDeletedDocumentId],
  ['admin', restrictedDeletedDocumentId],
] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  assert.deepEqual(await restoreDocument(documentId), { success: true }, `${role} restore failed`);
  assert.deepEqual(
    world.rpcCalls.map((call) => call.name),
    ['restore_document'],
  );
}

// Every document write of one document, by name.
const documentWrites = (documentId: string) =>
  [
    ['renameDocument', () => renameDocument({ documentId, displayName: 'neu.pdf' })],
    ['updateDocumentCategory', () => updateDocumentCategory({ documentId, category: 'invoice' })],
    [
      'createDocumentVersionUploadTicket',
      () =>
        createDocumentVersionUploadTicket({
          documentId,
          fileName: 'vertrag.pdf',
          fileSizeBytes: 2048,
          mimeType: 'application/pdf',
        }),
    ],
    [
      'finalizeDocumentVersionUpload',
      () =>
        finalizeDocumentVersionUpload({
          documentId,
          versionNumber: 2,
          uploadId: '8e000000-0000-4000-8000-0000000000ff',
          fileName: 'vertrag.pdf',
        }),
    ],
    ['deleteDocument', () => deleteDocument(documentId)],
    ['moveDocument', () => moveDocument({ documentId, folderId: ownFolderId })],
    ['copyDocument', () => copyDocument({ documentId })],
    ['updateDocumentLinks', () => updateDocumentLinks({ documentId, addClientIds: [ownClientId] })],
  ] as const;

// Büro reads a released Admin-only personnel document about themselves, but no
// write changes it, its links or its versions: each is refused before any
// database function or storage call. Only the refused version finalize touches
// storage: it removes the caller's own staged upload, never a stored file.
signInAs(world, 'buero');
storageCalls.length = 0;
discardedPaths.length = 0;
for (const documentId of [releasedRestrictedDocumentId, releasedHealthDocumentId]) {
  await assertRefused(
    world,
    documentWrites(documentId),
    { success: false, error: 'not_authorized' },
    'reads',
  );
}
await assertRefused(
  world,
  [['unlinkDocument', () => unlinkDocument({ linkId: releasedRestrictedLinkId })]],
  { success: false, error: 'not_authorized' },
  'reads',
);
assert.deepEqual(
  await linkDocumentsToTarget({ documentIds: [releasedRestrictedDocumentId], clientId: ownClientId }),
  { success: false, error: 'link_failed', linkedCount: 0, failedCount: 1 },
);
assert.equal(world.rpcCalls.length, 0, 'linkDocumentsToTarget reached a database function');
assert.deepEqual(storageCalls, [], 'a refused write reached storage');
assert.deepEqual(
  discardedPaths,
  [releasedRestrictedDocumentId, releasedHealthDocumentId].map(
    (documentId) =>
      `${ORGANIZATION_A}/staging/${documentId}/versions/8e000000-0000-4000-8000-0000000000ff/${CALLER_ID}/2-vertrag.pdf`,
  ),
  "a refused version finalize removed another object than the caller's staged upload",
);

// An Admin still renames, reclassifies, versions and trashes an Admin-only
// personnel document, and Büro a standard one: each write reaches its function.
for (const [role, documentId] of [
  ['admin', releasedRestrictedDocumentId],
  ['buero', ownStandardDocumentId],
] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  storageCalls.length = 0;
  await renameDocument({ documentId, displayName: 'neu.pdf' });
  await updateDocumentCategory({ documentId, category: 'invoice' });
  await deleteDocument(documentId);
  const ticket = await createDocumentVersionUploadTicket({
    documentId,
    fileName: 'vertrag.pdf',
    fileSizeBytes: 2048,
    mimeType: 'application/pdf',
  });
  assert.ok(ticket.success, `${role}: the version ticket was refused`);
  assert.deepEqual(
    world.rpcCalls.map((call) => call.name),
    ['rename_document', 'update_document_category', 'trash_document'],
    `${role}: a write did not reach its function`,
  );
  assert.deepEqual(storageCalls, ['createSignedUploadUrl'], `${role}: the version ticket was not signed`);
}

// Permanent deletion leaves every object in the bucket: the database function
// removes the row and queues its paths for the purge after the backup window
// (werk-flow/werkflow-planning#286), so the action touches no storage.
signInAs(world, 'buero');
world.rpcCalls.length = 0;
storageCalls.length = 0;
world.rpc = ({ name }) =>
  name === 'permanently_delete_document'
    ? { data: [`${ORGANIZATION_A}/${standardDeletedDocumentId}/vertrag.pdf`], error: null }
    : { data: null, error: null };
assert.deepEqual(await permanentlyDeleteDocument(standardDeletedDocumentId), { success: true });
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args]),
  [
    [
      'permanently_delete_document',
      { p_actor_id: CALLER_ID, p_organization_id: ORGANIZATION_A, p_document_id: standardDeletedDocumentId },
    ],
  ],
);
assert.deepEqual(
  storageCalls,
  [],
  'the permanent deletion removed an object before the backup window passed',
);

// Only the database sees the name at the time of the move. The action returns that name,
// even if it sent an older one. A copy still asks for its preferred name.
const namedDocumentId = '19100000-0000-4000-8000-0000000000e1';
const ordinaryDocument = tableRows(world, 'documents').find((row) => row.id === standardDeletedDocumentId);
assert.ok(ordinaryDocument);
const named = (fields: Record<string, unknown>) => ({
  ...ordinaryDocument,
  display_name: 'Plan.pdf',
  original_file_name: 'plan.pdf',
  folder_id: null,
  deleted_at: null,
  ...fields,
});
world.tables.documents?.push(
  named({ id: namedDocumentId }),
  named({ id: '19100000-0000-4000-8000-0000000000e2', folder_id: ownFolderId }),
  named({ id: '19100000-0000-4000-8000-0000000000e3', display_name: 'Kopie von Plan.pdf' }),
);
world.rpcCalls.length = 0;
world.rpc = ({ name }) => {
  if (name === 'list_profile_references') return { data: [], error: null };
  const data =
    name === 'move_document'
      ? named({ id: namedDocumentId, folder_id: ownFolderId, display_name: 'Neuer Plan (1).pdf' })
      : null;
  return { data, error: null };
};
const moved = await moveDocument({ documentId: namedDocumentId, folderId: ownFolderId });
assert.ok(moved.success);
assert.equal(moved.document.displayName, 'Neuer Plan (1).pdf');
await copyDocument({ documentId: namedDocumentId });
Object.assign(tableRows(world, 'documents').find((row) => row.id === namedDocumentId) ?? {}, {
  deleted_at: '2026-10-01T08:00:00.000Z',
  folder_id: ownFolderId,
});
await restoreDocument(namedDocumentId);
assert.deepEqual(
  world.rpcCalls
    .filter((call) => call.name !== 'list_profile_references')
    .map((call) => [call.name, call.args.p_display_name]),
  [
    ['move_document', 'Plan.pdf'],
    ['copy_document_file', 'Kopie von Plan.pdf'],
    ['restore_document', 'Plan.pdf'],
  ],
);

// A new folder is written by its function, which checks the parent again: a parent deleted after
// the action's check is not found, and any other failure is create_failed.
for (const [answer, expected] of [
  ['folder_not_found', 'folder_not_found'],
  ['duplicate key value violates unique constraint', 'create_failed'],
] as const) {
  world.rpcCalls.length = 0;
  world.rpc = () => ({ data: null, error: { code: 'P0001', message: answer } });
  assert.deepEqual(
    await createDocumentFolder({
      expectedOrganizationId: ORGANIZATION_A,
      name: ' Angebote ',
      parentFolderId: ownFolderId,
    }),
    { success: false, error: expected },
  );
  assert.deepEqual(
    world.rpcCalls.map((call) => [call.name, call.args]),
    [
      [
        'create_document_folder',
        {
          p_actor_id: CALLER_ID,
          p_organization_id: ORGANIZATION_A,
          p_parent_folder_id: ownFolderId,
          p_name: 'Angebote',
        },
      ],
    ],
  );
}

// The other move puts the target below the source just before this move writes.
// A direct update creates a cycle. The database function refuses the second move.
const otherFolder = { ...folder(childFolderId, ORGANIZATION_A), name: 'Pläne' };
world.tables.document_folders?.push(otherFolder);
function moveTargetBelowSource(): void {
  Object.assign(otherFolder, { parent_folder_id: ownFolderId });
}
world.beforeNextWrite = moveTargetBelowSource;
world.rpc = ({ name, args }) => {
  assert.equal(name, 'move_document_folder');
  assert.deepEqual(args, {
    p_actor_id: CALLER_ID,
    p_organization_id: ORGANIZATION_A,
    p_folder_id: ownFolderId,
    p_parent_folder_id: childFolderId,
  });
  moveTargetBelowSource();
  return { data: null, error: { code: 'P0001', message: 'invalid_target' } };
};
assert.deepEqual(await moveDocumentFolder({ folderId: ownFolderId, parentFolderId: childFolderId }), {
  success: false,
  error: 'invalid_target',
});
assert.equal(
  tableRows(world, 'document_folders').find((row) => row.id === ownFolderId)?.parent_folder_id,
  null,
);
world.beforeNextWrite = null;

// A folder move or copy stops on a failed source read. For a copy the tree, sibling names
// and documents must also be readable.
world.rpcCalls.length = 0;
storageCalls.length = 0;
const foldersBefore = structuredClone(world.tables.document_folders);
const failReadsAfter = (table: string, successes: number): void => {
  let reads = 0;
  world.failingTables.has = (name) => name === table && ++reads > successes;
};
for (const [call, table, successes] of [
  [() => moveDocumentFolder({ folderId: childFolderId, parentFolderId: null }), 'document_folders', 0],
  [() => copyDocumentFolder({ folderId: childFolderId }), 'document_folders', 1],
  // The third read of the folders names the siblings of the new folder.
  [() => copyDocumentFolder({ folderId: childFolderId }), 'document_folders', 2],
  [() => copyDocumentFolder({ folderId: childFolderId }), 'documents', 0],
] as const) {
  failReadsAfter(table, successes);
  assert.deepEqual(await call(), { success: false, error: 'load_failed' }, `a failed ${table} read`);
}
assert.deepEqual(world.tables.document_folders, foldersBefore);
assert.deepEqual([world.rpcCalls, storageCalls], [[], []], 'a failed read reached a write');
