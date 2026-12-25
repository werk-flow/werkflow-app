// The real document library page over the in-memory database, opened with a link to one document
// (`?document=<id>`): a document that is gone, foreign or malformed is unavailable beside the library,
// a document that could not be read is the page's failed state with a retry.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  listProfileReferencesInWorld,
  signInAs,
} from './action-boundary-world';
import { recordFailureLabels } from './logged-failures';
import { field, installPageWorld, renderTree } from './page-render';

const documentId = '98000000-0000-4000-8000-000000000001';
const foreignDocumentId = '98000000-0000-4000-8000-000000000002';
const linkId = '98000000-0000-4000-8000-000000000003';
const unknownId = '98000000-0000-4000-8000-0000000000ff';
const documentRow = (id: string, organizationId: string) => ({
  id,
  organization_id: organizationId,
  folder_id: null,
  storage_path: `${organizationId}/${id}/vertrag.pdf`,
  original_file_name: 'vertrag.pdf',
  display_name: 'vertrag.pdf',
  mime_type: 'application/pdf',
  category: 'contract',
  current_version_number: 1,
  uploaded_by: CALLER_ID,
  deleted_at: null,
});

const world = await installPageWorld({
  documents: [documentRow(documentId, ORGANIZATION_A), documentRow(foreignDocumentId, ORGANIZATION_B)],
  ordinary_documents: [],
  personnel_documents: [],
  document_folders: [],
  document_links: [],
  document_versions: [],
  document_audit_events: [],
  profiles: [{ id: CALLER_ID, first_name: 'Kim', last_name: 'Berger', email: 'caller@example.test' }],
});
const emptyLibrary = { data: { ids: [], total: 0 }, error: null };
world.rpc = ({ name, args }) =>
  name === 'list_profile_references' ? listProfileReferencesInWorld(world, args) : emptyLibrary;

const { default: DokumentePage } = await import('@/app/(app)/dokumente/page');
const { DocumentLibraryContent } = await import('@/components/dokumente/document-library-content');
const { RegionLoadError } = await import('@/components/shared/region-load-error');
const { getDocumentDetails } = await import('@/lib/documents/actions');
const { getDocumentLibrary } = await import('@/lib/documents/library-actions');
const { loadDocumentPageContext } = await import('@/lib/documents/page-context');

/** What the page shows for the linked document: the library with or without it, or the failed state. */
async function openLink(document: string): Promise<unknown> {
  const elements = await renderTree(() => DokumentePage({ searchParams: Promise.resolve({ document }) }));
  if (elements.some((element) => element.type === RegionLoadError)) return 'failed';
  const library = elements.find((element) => element.type === DocumentLibraryContent);
  assert.ok(library, 'the page shows neither the library nor its failed state');
  return field(library, 'props', 'initialDocumentUnavailable') === true
    ? 'unavailable'
    : field(library, 'props', 'initialDocument', 'id');
}

const failureLabels = recordFailureLabels();
signInAs(world, 'buero');
assert.equal(await openLink(documentId), documentId);
for (const missing of [unknownId, foreignDocumentId, 'kein-dokument'])
  assert.equal(await openLink(missing), 'unavailable', missing);
assert.deepEqual(failureLabels, [], 'a missing document was logged as a failure');

// The document's own read and the read of its links both fail visibly.
for (const [table, label] of [
  ['documents', 'getAuthorizedDocument: documents read failed'],
  ['document_links', 'getDocumentDetails: hydration failed'],
] as const) {
  failureLabels.length = 0;
  world.failingTables.add(table);
  assert.equal(await openLink(documentId), 'failed', table);
  world.failingTables.delete(table);
  assert.deepEqual(failureLabels, [label]);
}

// Without its versions the document itself is there: the page opens it, and its dialog loads them again.
world.failingTables.add('document_versions');
assert.equal(await openLink(documentId), documentId);
world.failingTables.delete('document_versions');

// A library page that cannot be read is logged by the read that failed.
for (const [fail, label] of [
  [() => world.failingTables.add('document_folders'), 'getDocumentLibrary: page read failed'],
  [
    () => (world.rpc = () => ({ data: null, error: { code: '08006', message: 'connection failure' } })),
    'getDocumentLibrary: page read failed',
  ],
  [() => (world.rpc = () => ({ data: { ids: 'x' }, error: null })), 'getDocumentLibrary: unexpected page'],
] as const) {
  failureLabels.length = 0;
  fail();
  assert.deepEqual(await getDocumentLibrary({}), { success: false, error: 'documents_failed' });
  assert.deepEqual(failureLabels, [label]);
  world.failingTables.clear();
  world.rpc = () => emptyLibrary;
}

world.rpc = ({ name, args }) =>
  name === 'list_profile_references' ? listProfileReferencesInWorld(world, args) : emptyLibrary;
world.tables.document_links = [
  { id: linkId, organization_id: ORGANIZATION_A, document_id: documentId, employee_id: CALLER_ID },
];
const details = await getDocumentDetails(documentId);
assert.ok(details.success, JSON.stringify(details));
const linkedTemplate = details.document;

// The headings of the work view name jobs, projects and customers: a failed read of one is logged and
// never shows the documents without their heading.
const linkedDocument: Parameters<typeof loadDocumentPageContext>[0][number] = {
  ...linkedTemplate,
  links: linkedTemplate.links.map((link) => ({
    ...link,
    jobId: unknownId,
    projectId: unknownId,
    clientId: unknownId,
  })),
};
for (const table of ['jobs', 'projects', 'clients']) {
  failureLabels.length = 0;
  world.failingTables.add(table);
  await assert.rejects(loadDocumentPageContext([linkedDocument]));
  world.failingTables.delete(table);
  assert.deepEqual(failureLabels, [`loadDocumentPageContext: ${table} read failed`]);
}
