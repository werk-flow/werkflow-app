// The real artifact export over the in-memory database: the export stores the
// object and calls export_work_artifact, which writes the document, its link
// to the artifact's target and the export action in one transaction
// (supabase/tests/document_writes.sql). A field worker assigned to a job of a
// project reads the project's artifacts, but an export of a project artifact
// is a project-level document write and needs a manager. The same field worker
// still exports an artifact of the assigned job. An artifact of another
// organization is not found and nothing is stored. An internal revision is
// never exported, not even by a manager. Each export stores its object under a
// key of its own: a refused or duplicate export of the same content removes
// only its own object, never the one a committed export registered, and an
// export with an unknown outcome keeps its object.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { embedWorkAccess } from './work-artifact-embeds';

const projectId = '90000000-0000-4000-8000-000000000001';
const jobId = '91000000-0000-4000-8000-000000000001';
const projectArtifactId = '94000000-0000-4000-8000-000000000001';
const jobArtifactId = '94000000-0000-4000-8000-000000000002';
const foreignArtifactId = '94000000-0000-4000-8000-000000000003';
const internalArtifactId = '94000000-0000-4000-8000-000000000004';
const now = '2026-10-01T08:00:00.000Z';

const artifactRow = (id: string, target: { job_id: string } | { project_id: string }) => ({
  id,
  organization_id: ORGANIZATION_A,
  job_id: null,
  project_id: null,
  kind: 'measurement',
  status: 'approved',
  version: 3,
  current_revision_id: `${id.slice(0, -1)}9`,
  created_by: CALLER_ID,
  created_at: now,
  updated_at: now,
  ...target,
});
const revisionRow = (artifactId: string) => ({
  id: `${artifactId.slice(0, -1)}9`,
  organization_id: ORGANIZATION_A,
  artifact_id: artifactId,
  revision_number: 1,
  kind: 'measurement',
  title: 'Aufmaß Heizraum',
  visibility: 'customer_facing',
  corrects_revision_id: null,
  captured_at: now,
  created_at: now,
  created_by: CALLER_ID,
  measurement_date: '2026-10-01',
  measurement_location: 'Keller',
});

// These documents have only an Arbeitsnachweis relation. No direct job link is left.
const attachment = (category: string, description: string, uploadedBy: string = crypto.randomUUID()) => {
  const id = crypto.randomUUID();
  return {
    id: crypto.randomUUID(),
    organization_id: ORGANIZATION_A,
    revision_id: revisionRow(jobArtifactId).id,
    'work_artifact_revisions.artifact_id': jobArtifactId,
    document_id: id,
    relation: 'supporting_evidence',
    description,
    ordinary_documents: {
      id,
      category,
      uploaded_by: uploadedBy,
      organization_id: ORGANIZATION_A,
      deleted_at: null,
      retention_class: category === 'photo' ? null : 'ten_years',
      inventory_goods_receipt_originals: null,
    },
  };
};
const officeOffer = attachment('offer', 'Angebot 4711');
const ownReceipt = attachment('invoice', 'Eigene Quittung', CALLER_ID);
const photo = attachment('photo', 'Montagefoto');

const world = installActionWorld({
  projects: [
    { id: projectId, organization_id: ORGANIZATION_A, name: 'Badsanierung', project_number: 'P-001' },
  ],
  // The in-memory database has no joins: the embedded assignment filter is stored on the job row.
  jobs: [
    {
      id: jobId,
      organization_id: ORGANIZATION_A,
      project_id: projectId,
      'job_assignments.user_id': CALLER_ID,
    },
  ],
  job_assignments: [
    { id: crypto.randomUUID(), organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID },
  ],
  work_artifacts: [
    artifactRow(projectArtifactId, { project_id: projectId }),
    artifactRow(jobArtifactId, { job_id: jobId }),
    { ...artifactRow(foreignArtifactId, { job_id: jobId }), organization_id: ORGANIZATION_B },
    artifactRow(internalArtifactId, { job_id: jobId }),
  ],
  work_artifact_revisions: [
    revisionRow(projectArtifactId),
    revisionRow(jobArtifactId),
    { ...revisionRow(internalArtifactId), visibility: 'internal_only' },
  ],
  work_artifact_actions: [],
  work_artifact_measurement_lines: [],
  work_artifact_defect_details: [],
  work_artifact_change_details: [],
  work_artifact_revision_documents: [officeOffer, ownReceipt, photo],
  work_artifact_revision_sources: [],
  documents: [],
  document_links: [],
  document_audit_events: [],
});
embedWorkAccess(world);
world.rpc = ({ name, args }) =>
  name === 'export_work_artifact'
    ? {
        data: { version: 5, status: 'approved', documentId: args.p_document_id, duplicate: false },
        error: null,
      }
    : { data: null, error: { message: `${name} is outside this fixture` } };

const storedPaths: string[] = [];
const reports: string[] = [];
const discardedPaths: string[] = [];
mock.module('@/lib/storage/r2', () => ({
  putStorageObject: async ({ path, body }: { path: string; body: Buffer }) => {
    reports.push(body.toString());
    storedPaths.push(path);
  },
  discardStorageObjects: async ({ paths }: { paths: string[] }) => {
    discardedPaths.push(...paths);
  },
}));
const { exportWorkArtifact, getWorkArtifactDetail } = await import('@/lib/work-artifacts/actions');

const exportOf = (artifactId: string, documentId: string) =>
  exportWorkArtifact({
    artifactId,
    expectedVersion: 3,
    linkId: crypto.randomUUID(),
    actionId: crypto.randomUUID(),
    documentId,
  });
const exportCalls = () =>
  world.rpcCalls.map(({ name, args }) => ({
    name,
    organization: args.p_organization_id,
    artifact: args.p_artifact_id,
    document: args.p_document_id,
  }));

// The assigned field worker cannot export the project artifact: no stored object, no database write.
signInAs(world, 'employee');
const refusedDocumentId = crypto.randomUUID();
assert.deepEqual(await exportOf(projectArtifactId, refusedDocumentId), {
  success: false,
  error: 'not_authorized',
});
assert.deepEqual(storedPaths, []);
assert.deepEqual(world.rpcCalls, []);

// Another organization's artifact id is not found, for a field worker and for a manager.
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  const foreignExport = await exportOf(foreignArtifactId, crypto.randomUUID());
  assert.equal(foreignExport.success, false, role);
  assert.deepEqual(storedPaths, []);
  assert.deepEqual(world.rpcCalls, []);
}

// An internal revision is refused before anything is stored, for its author and for a manager.
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(
    await exportOf(internalArtifactId, crypto.randomUUID()),
    { success: false, error: 'work_artifact_export_requires_customer_visibility' },
    role,
  );
  assert.deepEqual(storedPaths, []);
  assert.deepEqual(world.rpcCalls, []);
}

for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  const detail = await getWorkArtifactDetail(jobArtifactId);
  assert.ok(detail.success);
  const expected = role === 'employee' ? [ownReceipt, photo] : [officeOffer, ownReceipt, photo];
  assert.deepEqual(
    detail.artifact.documents.map((row) => row.document_id),
    expected.map((row) => row.document_id),
    `only attachments visible to ${role} reach report detail`,
  );
  assert.ok(detail.artifact.documents.every((row) => !('ordinary_documents' in row)));
}

// Each save keeps its own lines, so six saves of a 200-line Aufmaß pass one response page. None may be missing.
signInAs(world, 'buero');
world.tables.work_artifact_measurement_lines = Array.from({ length: 1_200 }, (_, index) => ({
  id: crypto.randomUUID(),
  organization_id: ORGANIZATION_A,
  revision_id: revisionRow(jobArtifactId).id,
  'work_artifact_revisions.artifact_id': jobArtifactId,
  line_number: index + 1,
}));
const longDetail = await getWorkArtifactDetail(jobArtifactId);
assert.ok(longDetail.success);
assert.equal(longDetail.artifact.measurementLines.length, 1_200);
world.tables.work_artifact_measurement_lines = [];

// The same field worker exports the assigned job's artifact in one call.
signInAs(world, 'employee');
const jobDocumentId = crypto.randomUUID();
const jobExport = await exportOf(jobArtifactId, jobDocumentId);
assert.ok(jobExport.success, JSON.stringify(jobExport));
assert.equal(jobExport.documentId, jobDocumentId);
function assertSharedReport(html: string | undefined) {
  assert.ok(html);
  assert.ok(html.includes(photo.document_id), 'the report retains its photo');
  for (const paper of [officeOffer, ownReceipt]) {
    assert.ok(!html.includes(paper.document_id));
    assert.ok(!html.includes(paper.description));
  }
}
assertSharedReport(reports[0]);

// A manager exports the project artifact into a project document.
signInAs(world, 'buero');
const projectDocumentId = crypto.randomUUID();
const projectExport = await exportOf(projectArtifactId, projectDocumentId);
assert.ok(projectExport.success, JSON.stringify(projectExport));
assert.deepEqual(exportCalls(), [
  {
    name: 'export_work_artifact',
    organization: ORGANIZATION_A,
    artifact: jobArtifactId,
    document: jobDocumentId,
  },
  {
    name: 'export_work_artifact',
    organization: ORGANIZATION_A,
    artifact: projectArtifactId,
    document: projectDocumentId,
  },
]);
assert.equal(storedPaths.length, 2);

// Two more exports of the same content read the database before the first
// export committed. The database refuses one and answers the other as a
// duplicate of the committed export: each removes only the object it stored.
const exportArgs = (index: number) => world.rpcCalls[index]?.args;
const registered = exportArgs(0);
assert.ok(registered);
const registeredPath = String(registered.p_storage_path);
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'work_artifact_stale_version' } });
assert.deepEqual(await exportOf(jobArtifactId, crypto.randomUUID()), {
  success: false,
  error: 'work_artifact_stale_version',
});
world.rpc = () => ({
  data: { version: 5, status: 'approved', documentId: jobDocumentId, duplicate: true },
  error: null,
});
const registeredReport = {
  id: jobDocumentId,
  organization_id: ORGANIZATION_A,
  uploaded_by: CALLER_ID,
  category: 'report',
  retention_class: null,
  deleted_at: null,
};
world.tables.ordinary_documents = [registeredReport];
const duplicateExport = await exportOf(jobArtifactId, crypto.randomUUID());
assert.ok(duplicateExport.success, JSON.stringify(duplicateExport));
assert.equal(duplicateExport.documentId, jobDocumentId);
assert.ok(
  !discardedPaths.includes(registeredPath),
  'a refused export removed the object a committed export registered',
);
assert.equal(new Set(storedPaths).size, storedPaths.length, 'two exports stored one key');
assert.deepEqual(discardedPaths, storedPaths.slice(2));

// An export whose registration has an unknown outcome keeps its object.
world.rpc = () => ({ data: null, error: { code: '', message: 'TypeError: fetch failed' } });
assert.deepEqual(await exportOf(jobArtifactId, crypto.randomUUID()), {
  success: false,
  error: 'work_artifact_export_failed',
});
assert.equal(storedPaths.length, 5);
assert.deepEqual(discardedPaths, storedPaths.slice(2, 4), 'an unknown outcome removed the export object');

// An office export also becomes a report that every assignee can read.
signInAs(world, 'buero');
world.rpc = () => ({ data: { version: 5, status: 'approved', documentId: jobDocumentId }, error: null });
const officeExport = await exportOf(jobArtifactId, jobDocumentId);
assert.ok(officeExport.success);
assertSharedReport(reports.at(-1));

// A replay returns only a document the caller can still read, whether it
// already existed at the first read or another export committed first.
signInAs(world, 'employee');
world.tables.ordinary_documents = [officeOffer.ordinary_documents];
world.rpc = () => ({
  data: { version: 5, status: 'approved', documentId: officeOffer.document_id, duplicate: true },
  error: null,
});
const refusedReplay = { success: false, error: 'not_authorized' };
assert.deepEqual(await exportOf(jobArtifactId, crypto.randomUUID()), refusedReplay, 'concurrent replay');
assert.equal(discardedPaths.at(-1), storedPaths.at(-1), 'the duplicate object is still removed');

const rendered = {
  ...officeOffer,
  relation: 'rendered_export',
  renderer_version: registered.p_renderer_version,
  content_hash: registered.p_content_hash,
};
world.tables.work_artifact_revision_documents = [rendered, ownReceipt, photo];
const storedBeforeReplay = storedPaths.length;
assert.deepEqual(await exportOf(jobArtifactId, crypto.randomUUID()), refusedReplay, 'existing export');
signInAs(world, 'buero');
const officeReplay = await exportOf(jobArtifactId, crypto.randomUUID());
assert.ok(officeReplay.success);
assert.equal(officeReplay.documentId, officeOffer.document_id);
signInAs(world, 'employee');
world.failingTables.add('ordinary_documents');
assert.deepEqual(await exportOf(jobArtifactId, crypto.randomUUID()), {
  success: false,
  error: 'load_failed',
});
world.failingTables.delete('ordinary_documents');
world.tables.ordinary_documents = [registeredReport];
world.tables.work_artifact_revision_documents = [
  { ...rendered, document_id: registeredReport.id, ordinary_documents: registeredReport },
  ownReceipt,
  photo,
];
const replay = await exportOf(jobArtifactId, crypto.randomUUID());
assert.ok(replay.success);
assert.equal(replay.documentId, jobDocumentId);
assert.equal(storedPaths.length, storedBeforeReplay, 'an existing export writes no new object');
