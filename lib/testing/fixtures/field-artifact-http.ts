import assert from 'node:assert/strict';
import { fieldArtifactSchema } from '@werkflow/contracts/field-artifact';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { embedWorkAccess } from './work-artifact-embeds';

const jobId = crypto.randomUUID();
const otherJob = crypto.randomUUID();
const artifactId = crypto.randomUUID();
const revisionId = crypto.randomUUID();
const previous = crypto.randomUUID();
const coworker = crypto.randomUUID();
const capturedAt = '2026-12-10T12:00:00.000Z';
const tenant = { organization_id: ORGANIZATION_A };
const current = { ...tenant, revision_id: revisionId };
const artifact = {
  ...tenant,
  id: artifactId,
  job_id: jobId,
  current_revision_id: revisionId,
  kind: 'measurement',
  status: 'draft',
};
const revision = {
  ...tenant,
  id: revisionId,
  artifact_id: artifactId,
  revision_number: 2,
  visibility: 'customer_facing',
  kind: artifact.kind,
  created_by: coworker,
  title: 'Aufmaß',
  captured_at: capturedAt,
  summary: 'Heizraum',
  customer_statement: 'Geprüft',
  requires_customer_response: true,
  requires_signature: false,
  measurement_date: '2026-12-10',
  measurement_location: 'Keller',
  measurement_notes: 'Leitung',
  correction_reason: 'internal reason',
  performed_work: 'hidden after kind switch',
  draft_changed_at: capturedAt,
  price: 98765,
};
const line = {
  ...current,
  id: crypto.randomUUID(),
  line_number: 1,
  description: 'Rohr',
  location: null,
  quantity: 2.5,
  unit: 'meter',
  note: 'Kupfer',
};
const action = {
  ...current,
  artifact_id: artifactId,
  action_type: 'internal_approved',
  created_by: coworker,
  comment: 'internal comment',
  signer_name: 'internal reviewer',
  reason: 'internal reason',
};
const hiddenId = crypto.randomUUID();
const documentId = crypto.randomUUID();
const photo = {
  ...tenant,
  id: documentId,
  display_name: 'Leitung.jpg',
  category: 'photo',
  uploaded_by: CALLER_ID,
  deleted_at: null,
  retention_class: null,
  inventory_goods_receipt_originals: null,
  storage_path: 'private',
};
const link = {
  ...current,
  id: crypto.randomUUID(),
  document_id: documentId,
  relation: 'supporting_evidence',
  ordinary_documents: photo,
  description: 'internal description',
};
const assignment = { ...tenant, job_id: jobId, user_id: CALLER_ID };
const foreign = crypto.randomUUID();
const world = installActionWorld({
  jobs: [
    { ...tenant, id: jobId },
    { ...tenant, id: otherJob },
  ],
  job_assignments: [assignment, { ...assignment, job_id: otherJob }],
  work_artifacts: [artifact, { ...artifact, id: foreign, organization_id: ORGANIZATION_B }],
  work_artifact_revisions: [revision, { ...revision, id: previous, revision_number: 1, title: 'Old' }],
  work_artifact_actions: [action, { ...action, revision_id: previous, action_type: 'customer_refused' }],
  work_artifact_measurement_lines: [
    { ...line, revision_id: previous },
    { ...line, organization_id: ORGANIZATION_B },
    line,
  ],
  work_artifact_revision_documents: [
    link,
    { ...link, revision_id: previous },
    { ...link, relation: 'signature_mark' },
    { ...link, relation: 'rendered_export' },
    { ...link, ordinary_documents: null },
    { ...link, document_id: hiddenId, ordinary_documents: { ...photo, id: hiddenId, category: 'offer' } },
    { ...link, ordinary_documents: { ...photo, organization_id: ORGANIZATION_B } },
    { ...link, ordinary_documents: { ...photo, deleted_at: capturedAt } },
  ],
});
embedWorkAccess(world);
world.accessTokens.token = CALLER_ID;
function membership(role: Parameters<typeof signInAs>[1], orgId = ORGANIZATION_A) {
  signInAs(world, role, orgId);
  world.callerId = null;
}
membership('employee');
const { GET, HEAD } = await import('@/app/api/field-sync/v1/jobs/[jobId]/artifacts/[artifactId]/route');

async function requestArtifact(id: string, job: string, extra: Record<string, string> = {}) {
  const response = await GET(
    new Request(`http://localhost/api/field-sync/v1/jobs/${job}/artifacts/${id}`, {
      headers: { Authorization: 'Bearer token', ...extra },
    }),
    { params: Promise.resolve({ jobId: job, artifactId: id }) },
  );
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return response;
}

async function read(id: string = artifactId, job: string = jobId) {
  const response = await requestArtifact(id, job);
  const body: unknown = await response.json();
  if (response.status === 200) assert.deepEqual(fieldArtifactSchema.parse(body), body);
  return { status: response.status, body };
}

const forbidden = { status: 403, body: { outcome: 'rejected', code: 'forbidden' } };
const unavailable = { status: 503, body: { outcome: 'retry', code: 'unavailable' } };

const expected = {
  artifactId,
  revisionId,
  revisionNumber: 2,
  title: revision.title,
  capturedAt,
  summary: 'Heizraum',
  customerStatement: 'Geprüft',
  requiresCustomerResponse: true,
  requiresSignature: false,
  decision: null,
  attachments: [{ documentId, name: 'Leitung.jpg', kind: 'supporting_evidence' }],
  content: {
    kind: 'measurement',
    measurementDate: '2026-12-10',
    measurementLocation: 'Keller',
    measurementNotes: 'Leitung',
    measurementLines: [{ description: 'Rohr', location: null, quantity: 2.5, unit: 'meter', note: 'Kupfer' }],
  },
};
async function checkKind(kind: string, values: object, content: object) {
  artifact.kind = revision.kind = kind;
  Object.assign(revision, values);
  assert.deepEqual(await read(), { status: 200, body: { ...expected, content: { kind, ...content } } });
}
async function checkVisitAndDiary() {
  await checkKind(
    'work_report',
    {
      visit_started_at: capturedAt,
      visit_ended_at: null,
      performed_work: 'Montiert',
      outstanding_work: null,
      materials_summary: 'Rohr',
      next_visit_at: null,
    },
    {
      visitStartedAt: capturedAt,
      visitEndedAt: null,
      performedWork: 'Montiert',
      outstandingWork: null,
      materialsSummary: 'Rohr',
      nextVisitAt: null,
    },
  );
  await checkKind(
    'site_diary',
    {
      work_date: '2026-12-10',
      progress: 'Fertig',
      people_present: null,
      weather_conditions: null,
      site_conditions: null,
      deliveries: null,
      impediments: null,
      decisions: null,
      notable_events: null,
    },
    {
      workDate: '2026-12-10',
      progress: 'Fertig',
      peoplePresent: null,
      weatherConditions: null,
      siteConditions: null,
      deliveries: null,
      impediments: null,
      decisions: null,
      notableEvents: null,
    },
  );
}
async function checkDefectAndChange() {
  world.tables.work_artifact_defect_details = [
    {
      ...current,
      description: 'Undicht',
      location: 'Bad',
      severity: 'high',
      state: 'open',
      due_date: null,
      responsible_employee_record_id: coworker,
      responsibility_context: null,
      proposed_resolution: null,
      resolution_summary: null,
    },
  ];
  await checkKind(
    'defect',
    {},
    {
      defectDescription: 'Undicht',
      defectLocation: 'Bad',
      defectSeverity: 'high',
      defectState: 'open',
      dueDate: null,
      responsibilityContext: null,
      proposedResolution: null,
      resolutionSummary: null,
    },
  );
  const change = {
    ...current,
    change_description: 'Rohr',
    change_reason: 'Undicht',
    requested_by_context: 'Kunde',
    expected_labor_minutes: 20,
    actual_labor_minutes: 0,
    expected_material_summary: null,
    actual_material_summary: null,
    authorization_state: 'requested',
    authorized_by: null,
    authorization_channel: null,
    authorized_on: null,
    price_basis: 'agreed_price',
    schedule_impact: null,
  };
  world.tables.work_artifact_change_details = [change];
  await checkKind(
    'change_work',
    {},
    {
      changeDescription: 'Rohr',
      changeReason: 'Undicht',
      requestedByContext: 'Kunde',
      expectedLaborMinutes: 20,
      actualLaborMinutes: 0,
      expectedMaterialSummary: null,
      actualMaterialSummary: null,
      authorizationState: 'requested',
      authorizedBy: null,
      authorizationChannel: null,
      authorizedOn: null,
      priceBasis: 'agreed_price',
      scheduleImpact: null,
    },
  );
  for (const priceBasis of ['time_and_material', null]) {
    const changed = await changeOnly(() => {
      world.tables.work_artifact_change_details = [{ ...change, price_basis: priceBasis }];
    });
    assert.ok(changed.content.kind === 'change_work');
    assert.equal(changed.content.priceBasis, priceBasis);
  }
}

async function changeOnly(update: () => void) {
  const before = await requestArtifact(artifactId, jobId);
  const etag = before.headers.get('etag');
  assert.ok(etag);
  update();
  const after = await requestArtifact(artifactId, jobId, { 'If-None-Match': etag });
  assert.equal(after.status, 200);
  assert.ok(after.headers.get('etag'));
  assert.notEqual(after.headers.get('etag'), etag);
  return fieldArtifactSchema.parse(await after.json());
}

async function checkRequirementsAndPhoto() {
  const signature = await changeOnly(() => {
    revision.requires_signature = true;
  });
  assert.deepEqual(signature, { ...expected, requiresSignature: true });
  revision.requires_signature = false;
  const response = await changeOnly(() => {
    revision.requires_customer_response = false;
  });
  assert.deepEqual(response, { ...expected, requiresCustomerResponse: false });
  revision.requires_customer_response = true;
  const replacement = crypto.randomUUID();
  const changed = await changeOnly(() => {
    link.document_id = replacement;
    link.ordinary_documents = { ...photo, id: replacement };
  });
  assert.deepEqual(changed.attachments, [
    { documentId: replacement, name: photo.display_name, kind: link.relation },
  ]);
  assert.ok(!JSON.stringify(changed).includes(hiddenId));
  link.document_id = documentId;
  link.ordinary_documents = photo;
}

switch (process.argv[2] ?? '') {
  case 'content': {
    assert.deepEqual(await read(), { status: 200, body: expected });
    const etag = (await requestArtifact(artifactId, jobId)).headers.get('etag');
    assert.ok(etag);
    assert.equal((await requestArtifact(artifactId, jobId, { 'If-None-Match': etag })).status, 304);
    for (const decision of ['customer_acknowledged', 'customer_reserved', 'customer_refused']) {
      world.tables.work_artifact_actions = [action, { ...action, action_type: decision }];
      const changed = await requestArtifact(artifactId, jobId, { 'If-None-Match': etag });
      assert.equal(changed.status, 200);
      assert.deepEqual(await changed.json(), { ...expected, decision });
    }
    world.tables.work_artifact_actions = [];

    await checkRequirementsAndPhoto();
    await checkVisitAndDiary();
    await checkDefectAndChange();
    break;
  }
  case 'legacy': {
    const older = { ...action, id: '3', created_at: capturedAt, action_type: 'customer_acknowledged' };
    const latest = {
      ...action,
      id: '2',
      created_at: '2026-12-10T12:10:00.000Z',
      action_type: 'customer_reserved',
    };
    world.tables.work_artifact_actions = [
      older,
      { ...latest, id: '1', action_type: 'customer_refused' },
      latest,
    ];
    assert.deepEqual(await read(), { status: 200, body: { ...expected, decision: 'customer_reserved' } });
    break;
  }
  case 'visibility':
    revision.visibility = 'internal_only';
    assert.deepEqual(await read(), forbidden, 'hidden coworker draft');
    Object.assign(revision, { created_by: CALLER_ID });
    assert.deepEqual(await read(), forbidden, 'even an own internal draft stays private');
    artifact.status = 'voided';
    assert.deepEqual(await read(), forbidden, 'an internal revision reveals no status');
    revision.visibility = 'customer_facing';
    assert.deepEqual(await read(), { status: 409, body: { outcome: 'conflict', code: 'office_changed' } });
    break;
  case 'scope': {
    membership('employee', ORGANIZATION_B);
    assert.deepEqual(await read(), forbidden, 'the selected organization no longer holds the artifact');
    membership('employee');
    const named = (id: string) => requestArtifact(artifactId, jobId, { 'X-WerkFlow-Organization': id });
    assert.equal((await named(ORGANIZATION_A.toUpperCase())).status, 200);
    const other = await named(ORGANIZATION_B);
    assert.equal(other.status, 403, 'a report of another organization never answers the one asked for');
    assert.deepEqual(await other.json(), forbidden.body);
    assert.deepEqual(await read(foreign), forbidden);
    assert.deepEqual(await read(crypto.randomUUID()), forbidden);
    assert.deepEqual(await read(artifactId, otherJob), forbidden);
    world.tables.work_artifacts = [{ ...artifact, job_id: null, project_id: otherJob }];
    embedWorkAccess(world);
    assert.deepEqual(await read(), forbidden);
    const invalid = { status: 400, body: { outcome: 'rejected', code: 'invalid' } };
    assert.deepEqual(await read('invalid'), invalid);
    assert.deepEqual(await read(artifactId, 'invalid'), invalid);
    assert.equal((await HEAD()).status, 405);
    break;
  }
  case 'access':
    for (const role of ['employee', 'buero', 'admin'] as const) {
      membership(role);
      world.tables.job_assignments = [assignment];
      assert.deepEqual(await read(), { status: 200, body: expected });
      world.tables.job_assignments = [{ ...assignment, user_id: coworker }];
      assert.deepEqual(await read(), forbidden, `unassigned ${role}`);
      assert.equal((await requestArtifact(artifactId, jobId, { 'If-None-Match': '*' })).status, 403);
    }
    world.tables.job_assignments = [assignment];
    membership(null);
    assert.deepEqual(await read(), forbidden, 'revoked membership with a surviving assignment');
    membership('employee');
    delete world.accessTokens.token;
    assert.deepEqual(await read(), { status: 401, body: { outcome: 'retry', code: 'unauthenticated' } });
    world.accessTokens.token = null;
    assert.deepEqual(await read(), unavailable);
    break;
  case 'failure':
    for (const table of [
      'work_artifacts',
      'work_artifact_revisions',
      'work_artifact_actions',
      'work_artifact_measurement_lines',
      'work_artifact_revision_documents',
    ]) {
      world.failingTables.add(table);
      assert.deepEqual(await read(), unavailable, table);
      world.failingTables.delete(table);
    }
    break;
  default:
    throw new Error('unknown scenario');
}
