// Actual Auftrag actions over the in-memory database: only managers create,
// edit, reassign and delete, a field worker reads only a job assigned to them
// and only the field facts of its customer, site, contact and team, and a job
// of another organization is unreachable by id and by number.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

const assignedJobId = '50000000-0000-4000-8000-000000000001';
const unassignedJobId = '50000000-0000-4000-8000-000000000002';
const foreignJobId = '50000000-0000-4000-8000-000000000009';
const colleagueId = '30000000-0000-4000-8000-000000000021';
const clientId = '53000000-0000-4000-8000-000000000001';
const siteId = '53000000-0000-4000-8000-000000000002';
const contactId = '53000000-0000-4000-8000-000000000003';
const now = '2026-10-01T08:00:00.000Z';

// 1,001 baskets wait on one job: the embed answers PostgREST's first 1,000, so the read completes the list.
const crowdedBaskets = Array.from({ length: 1001 }, (_, index) => ({
  id: `54000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  organization_id: ORGANIZATION_A,
  job_id: unassignedJobId,
  state: 'empfangen',
  received_at: `2026-11-01T08:00:00.${String(index % 1000).padStart(3, '0')}Z`,
  supplier: { name: 'Weserland' },
}));

const jobRow = (id: string, organizationId: string, jobNumber: string): Record<string, unknown> => ({
  id,
  organization_id: organizationId,
  project_id: null,
  client_id: null,
  site_id: null,
  contact_id: null,
  job_number: jobNumber,
  title: 'Heizungswartung',
  description: null,
  status: 'nicht_bearbeitet',
  execution_state: null,
  execution_version: 0,
  priority: 'mittel',
  planned_date: null,
  planned_time: null,
  estimated_duration_minutes: null,
  planned_working_minutes: null,
  actual_completion_date: null,
  location: null,
  source_number: null,
  created_by: CALLER_ID,
  created_at: now,
  updated_at: now,
});
const assignment = (id: string, organizationId: string, jobId: string, userId: string) => ({
  id,
  organization_id: organizationId,
  job_id: jobId,
  user_id: userId,
  assigned_by: CALLER_ID,
  assigned_at: now,
});

// A job with its own customer in a project that has none: the defaults follow
// jobs.client_id, so the office still sees and changes the job's pair.
const projectWithoutClientId = '53000000-0000-4000-8000-0000000000a1';
const ownClientJobId = '53000000-0000-4000-8000-0000000000a2';

const world = installActionWorld({
  projects: [
    {
      id: projectWithoutClientId,
      organization_id: ORGANIZATION_A,
      name: 'Projekt ohne Kunde',
      project_number: 'P-2026-001',
      client_id: null,
    },
  ],
  jobs: [
    {
      ...jobRow(ownClientJobId, ORGANIZATION_A, 'A-2026-003'),
      project_id: projectWithoutClientId,
      client_id: clientId,
      work_billing_parties: [
        {
          version: 1,
          source: 'auftraggeber',
          client_id: clientId,
          recipient_client_id: clientId,
          recipient_name: 'Familie Berger',
          recipient_address: null,
          created_at: '2026-11-01T08:00:00.000Z',
          auftraggeber: { name: 'Familie Berger' },
        },
      ],
    },
    {
      ...jobRow(assignedJobId, ORGANIZATION_A, 'A-2026-001'),
      source_number: 'ALT-4711',
      client_id: clientId,
      site_id: siteId,
      contact_id: contactId,
      // The billing parties the job read embeds: the office's alone.
      work_billing_parties: [
        {
          version: 1,
          source: 'objekt',
          client_id: clientId,
          recipient_client_id: clientId,
          recipient_name: 'Hausverwaltung Lindenhof GmbH',
          recipient_address: 'Hofweg 1, 10117 Berlin',
          created_at: '2026-11-01T08:00:00.000Z',
          auftraggeber: { name: 'Familie Berger' },
        },
      ],
      // A closed basket and a waiting one: the office reads only the waiting one, a field worker neither.
      job_ids_baskets: [
        { id: '53000000-0000-4000-8000-000000000001', state: 'verworfen', supplier: { name: 'Nordrohr' } },
        { id: '53000000-0000-4000-8000-000000000002', state: 'empfangen', supplier: { name: 'Weserland' } },
      ],
    },
    {
      ...jobRow(unassignedJobId, ORGANIZATION_A, 'A-2026-002'),
      job_ids_baskets: crowdedBaskets
        .slice(0, 1000)
        .map(({ id, state, supplier }) => ({ id, state, supplier })),
    },
    jobRow(foreignJobId, ORGANIZATION_B, 'A-2026-900'),
  ],
  inventory_ids_baskets: crowdedBaskets,
  job_assignments: [
    assignment('51000000-0000-4000-8000-000000000001', ORGANIZATION_A, assignedJobId, CALLER_ID),
    assignment('51000000-0000-4000-8000-000000000002', ORGANIZATION_A, unassignedJobId, colleagueId),
    assignment('51000000-0000-4000-8000-000000000003', ORGANIZATION_A, assignedJobId, colleagueId),
    assignment('51000000-0000-4000-8000-000000000009', ORGANIZATION_B, foreignJobId, CALLER_ID),
  ],
  // Two scheduled visits: the assigned job is planned on the Plantafel.
  planning_occurrences: ['52000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000002'].map(
    (id) => ({ id, organization_id: ORGANIZATION_A, job_id: assignedJobId, status: 'scheduled' }),
  ),
  profiles: [
    { id: CALLER_ID, first_name: 'Erika', last_name: 'Muster', email: null, avatar_path: null },
    {
      id: colleagueId,
      first_name: 'Max',
      last_name: 'Kollege',
      email: 'max@example.test',
      avatar_path: 'avatars/max.png',
    },
  ],
  // Every office-only field carries a value, so a projection that lets one through fails below.
  clients: [
    {
      id: clientId,
      organization_id: ORGANIZATION_A,
      name: 'Familie Berger',
      client_type: 'privat',
      customer_number: 'K-1001',
      email: 'berger@example.test',
      phone: '+49 30 1234',
      address: 'Rechnungsweg 1, 10115 Berlin',
      notes: 'Zahlt spät',
      created_at: now,
      updated_at: now,
    },
  ],
  client_sites: [
    {
      id: siteId,
      organization_id: ORGANIZATION_A,
      client_id: clientId,
      name: 'Wohnhaus',
      street: 'Gartenweg 2',
      postal_code: '10115',
      city: 'Berlin',
      access_notes: 'Hintereingang nutzen',
      notes: 'Interne Standortnotiz',
      primary_contact_id: contactId,
      is_primary: true,
      is_active: true,
      created_by: CALLER_ID,
      created_at: now,
      updated_at: now,
    },
  ],
  client_contacts: [
    {
      id: contactId,
      organization_id: ORGANIZATION_A,
      client_id: clientId,
      name: 'Anna Berger',
      role: 'Eigentümer/in',
      email: 'anna@example.test',
      phone: '+49 170 5678',
      notes: 'Interne Kontaktnotiz',
      is_primary: true,
      is_active: true,
      created_by: CALLER_ID,
      created_at: now,
      updated_at: now,
    },
  ],
});
const actions = await import('@/lib/jobs/actions');

const databaseSnapshot = (): string => JSON.stringify(world.tables);
const initialDatabase = databaseSnapshot();
const notAuthorized = { success: false, error: 'not_authorized' };
const jobNotFound = { success: false, error: 'job_not_found' };

// Signed-out callers and callers without an organization are denied before the database.
world.callerId = null;
assert.deepEqual(await actions.getJobDetails(assignedJobId), { success: false, error: 'not_authenticated' });
signInAs(world, null);
assert.deepEqual(await actions.deleteJob(assignedJobId), { success: false, error: 'no_active_org' });

// A field worker creates, edits, reassigns and deletes nothing, and is refused before the database.
signInAs(world, 'employee');
assert.deepEqual(await actions.createJob({ title: 'Neuer Auftrag' }), notAuthorized);
assert.deepEqual(await actions.updateJob(assignedJobId, { title: 'Übernommen' }), notAuthorized);
assert.deepEqual(await actions.updateJobAssignments(assignedJobId, [CALLER_ID]), notAuthorized);
assert.deepEqual(await actions.deleteJob(assignedJobId), notAuthorized);
// The number in the previous system is office data a field worker reads but never writes.
assert.deepEqual(await actions.createJob({ title: 'Neuer Auftrag', sourceNumber: 'ALT-1' }), notAuthorized);
assert.deepEqual(await actions.updateJob(assignedJobId, { sourceNumber: 'ALT-1' }), notAuthorized);
assert.equal(world.adminClientRequests, 0);

// A field worker reads a job only when it is assigned to them, never another organization's.
const assignedDetails = await actions.getJobDetails(assignedJobId);
assert.ok(assignedDetails.success);
assert.equal(assignedDetails.job.id, assignedJobId);
assert.equal(
  assignedDetails.job.sourceNumber,
  'ALT-4711',
  'a field worker reads the old number of an own job',
);
assert.deepEqual(
  assignedDetails.job.assignments.map((entry) => entry.userId),
  [CALLER_ID, colleagueId],
);
// The field read carries only the field facts: no customer record, no office
// notes, no contact email, no teammate email or avatar.
assert.deepEqual(await actions.getJobByNumber('A-2026-001'), { success: true, job: assignedDetails.job });
// The job form's answer is the job and its visits for either role: what the page's reader adds for the office stays out.
assert.deepEqual(Object.keys(assignedDetails).sort(), ['job', 'success', 'visits']);
assert.deepEqual(assignedDetails.job.client, {
  id: clientId,
  organizationId: ORGANIZATION_A,
  name: 'Familie Berger',
  clientType: 'privat',
  customerNumber: null,
  invoiceEmail: null,
  invoiceDelivery: 'email',
  email: null,
  phone: '+49 30 1234',
  address: null,
  notes: null,
  createdAt: now,
  updatedAt: now,
});
assert.deepEqual(assignedDetails.job.site, {
  id: siteId,
  organizationId: ORGANIZATION_A,
  clientId,
  name: 'Wohnhaus',
  street: 'Gartenweg 2',
  postalCode: '10115',
  city: 'Berlin',
  accessNotes: 'Hintereingang nutzen',
  notes: null,
  primaryContactId: null,
  isPrimary: true,
  isActive: true,
  createdBy: null,
  createdAt: now,
  updatedAt: now,
});
assert.deepEqual(assignedDetails.job.contact, {
  id: contactId,
  organizationId: ORGANIZATION_A,
  clientId,
  name: 'Anna Berger',
  role: 'Eigentümer/in',
  email: null,
  phone: '+49 170 5678',
  notes: null,
  isPrimary: true,
  isActive: true,
  createdBy: null,
  createdAt: now,
  updatedAt: now,
});
assert.deepEqual(
  assignedDetails.job.assignments.map(({ email, avatarPath }) => ({ email, avatarPath })),
  [
    { email: null, avatarPath: null },
    { email: null, avatarPath: null },
  ],
);
assert.deepEqual(await actions.getJobDetails(unassignedJobId), notAuthorized);
assert.deepEqual(await actions.getJobByNumber('A-2026-002'), notAuthorized);
assert.deepEqual(await actions.getJobDetails(foreignJobId), notAuthorized);
assert.deepEqual(await actions.getJobByNumber('A-2026-900'), notAuthorized);

// A manager of organization A reads the full customer, site, contact and team of a job.
signInAs(world, 'buero');
const managerDetails = await actions.getJobDetails(assignedJobId);
assert.ok(managerDetails.success);
assert.equal(managerDetails.job.client?.notes, 'Zahlt spät');
assert.equal(managerDetails.job.site?.notes, 'Interne Standortnotiz');
assert.equal(managerDetails.job.contact?.email, 'anna@example.test');
assert.equal(managerDetails.job.assignments[1]?.email, 'max@example.test');
// The office reads the job's frozen recipient with the job; the field read above carries no such field.
const managerByNumber = await actions.getJobByNumber('A-2026-001');
assert.ok(managerByNumber.success);
assert.equal(managerByNumber.billingParties?.versions[0]?.recipient?.name, 'Hausverwaltung Lindenhof GmbH');
assert.deepEqual(managerDetails.job, managerByNumber.job);
assert.deepEqual(Object.keys(managerDetails).sort(), ['job', 'success', 'visits']);
assert.deepEqual(managerByNumber.waitingIdsBaskets, [
  { id: '53000000-0000-4000-8000-000000000002', supplierName: 'Weserland' },
]);
// The job's own customer keeps its pair although its project has no customer:
// the parties are named, not left out for a customer the read does not return.
const crowdedJob = await actions.getJobByNumber('A-2026-002');
assert.ok(crowdedJob.success);
assert.equal(crowdedJob.waitingIdsBaskets?.length, 1001);
assert.deepEqual(
  crowdedJob.waitingIdsBaskets?.map((basket) => basket.id).sort(),
  crowdedBaskets.map((basket) => basket.id).sort(),
);
const ownClientJob = await actions.getJobByNumber('A-2026-003');
assert.ok(ownClientJob.success);
assert.deepEqual(ownClientJob.waitingIdsBaskets, []);
assert.equal(ownClientJob.billingParties?.hasClient, true);
assert.deepEqual(ownClientJob.billingParties?.versions[0]?.auftraggeber, {
  id: clientId,
  name: 'Familie Berger',
});

// A manager of organization A reaches no job of organization B by id or by number.
assert.deepEqual(await actions.getJobDetails(foreignJobId), jobNotFound);
assert.deepEqual(await actions.getJobByNumber('A-2026-900'), jobNotFound);
assert.deepEqual(await actions.updateJob(foreignJobId, { title: 'Übernommen' }), jobNotFound);
assert.deepEqual(await actions.updateJob(foreignJobId, { sourceNumber: 'ALT-1' }), jobNotFound);
assert.deepEqual(
  await actions.updateJob(foreignJobId, { title: 'Übernommen', expected: { title: 'Heizungswartung' } }),
  jobNotFound,
);
// An edit with opened values names one for each field it changes, and no other.
for (const expected of [{}, { title: 'Heizungswartung', location: null }])
  assert.deepEqual(await actions.updateJob(assignedJobId, { title: 'Neu', expected }), {
    success: false,
    error: 'invalid_input',
  });
assert.deepEqual(await actions.updateJobAssignments(foreignJobId, [CALLER_ID]), jobNotFound);
signInAs(world, 'admin');
assert.deepEqual(await actions.deleteJob(foreignJobId), jobNotFound);
assert.equal(databaseSnapshot(), initialDatabase, 'no denied call may write');
assert.deepEqual(world.rpcCalls, []);

// A job with several scheduled visits keeps its schedule: the edit is refused before any write.
assert.deepEqual(await actions.updateJob(assignedJobId, { plannedDate: '2026-11-02' }), {
  success: false,
  error: 'job_has_several_visits',
});
assert.equal(databaseSnapshot(), initialDatabase, 'a refused schedule edit writes nothing');
assert.deepEqual(world.rpcCalls, []);

// An edit sends its changed columns and beside them what the form opened with; the write refuses a stale one
// (supabase/tests/work_atomic_writes.sql). In a project, a title edit leaves the customer it already has alone.
const noRelations = { clientId: null, siteId: null, contactId: null };
const sentChanges: unknown[] = [];
world.rpc = ({ args }) => {
  sentChanges.push(args.p_changes);
  return { data: null, error: { code: 'P0001', message: 'job_changed' } };
};
const projectId = '53000000-0000-4000-8000-0000000000a3';
world.tables.projects?.push({
  id: projectId,
  organization_id: ORGANIZATION_A,
  name: 'Bad',
  client_id: clientId,
});
world.tables.jobs?.push({
  ...jobRow(projectId, ORGANIZATION_A, 'A-2026-004'),
  project_id: projectId,
  client_id: clientId,
});
for (const edit of [
  { title: ' Bad ', expected: { title: 'Heizungswartung' } },
  { clientId, location: '', expected: { ...noRelations, location: ' Hof ' } },
])
  assert.deepEqual(await actions.updateJob(projectId, edit), { success: false, error: 'job_changed' });
// A customer change clears the Einsatzort and the Ansprechpartner, so it compares them too.
await actions.updateJob(assignedJobId, { clientId: '', expected: { ...noRelations, clientId } });
// So does a project with another customer; one with the job's own customer leaves all three alone.
// Each of the two compares the other, so a customer and a project saved at once never both land.
for (const linkedProjectId of [projectWithoutClientId, projectId])
  await actions.updateJob(assignedJobId, {
    projectId: linkedProjectId,
    expected: { ...noRelations, projectId: null, clientId },
  });
// A job keeps its own customer in a project that has none.
await actions.updateJob(ownClientJobId, { title: 'Bad', expected: { title: 'Heizungswartung' } });
// An older tab sends no opened values.
await actions.updateJob(projectId, { title: 'Bad' });
assert.deepEqual(sentChanges, [
  { title: 'Bad', _expected: { title: 'Heizungswartung' } },
  {
    client_id: clientId,
    location: null,
    _expected: { project_id: projectId, client_id: null, location: ' Hof ' },
  },
  {
    client_id: null,
    site_id: null,
    contact_id: null,
    _expected: { project_id: null, client_id: clientId, site_id: null, contact_id: null },
  },
  {
    project_id: projectWithoutClientId,
    client_id: null,
    site_id: null,
    contact_id: null,
    _expected: { project_id: null, client_id: clientId, site_id: null, contact_id: null },
  },
  { project_id: projectId, _expected: { project_id: null, client_id: clientId } },
  { title: 'Bad', _expected: { title: 'Heizungswartung' } },
  { title: 'Bad', client_id: clientId },
]);
// A colleague linked the job to a project meanwhile: its customer never replaces the chosen one unseen.
assert.deepEqual(
  await actions.updateJob(projectId, { clientId: '', expected: { ...noRelations, clientId } }),
  { success: false, error: 'job_changed' },
);
// Project pickers know the previous project and sometimes the customer. Compare any other
// relation the link replaces with what the server read, keeping even an explicit null from the picker.
const otherClientId = '53000000-0000-4000-8000-0000000000a4';
const otherProjectId = '53000000-0000-4000-8000-0000000000a5';
world.tables.projects?.push({
  id: otherProjectId,
  organization_id: ORGANIZATION_A,
  client_id: otherClientId,
});
assert.equal(sentChanges.length, 7);
sentChanges.length = 0;
for (const edit of [
  { projectId: otherProjectId, expected: { projectId: null, clientId: null } },
  { projectId, expected: { projectId: null } },
  { projectId: '', expected: { projectId } },
]) {
  const jobId = edit.projectId ? assignedJobId : projectId;
  assert.deepEqual(await actions.updateJob(jobId, edit), { success: false, error: 'job_changed' });
}
assert.deepEqual(sentChanges, [
  {
    project_id: otherProjectId,
    client_id: otherClientId,
    site_id: null,
    contact_id: null,
    _expected: { project_id: null, client_id: null, site_id: siteId, contact_id: contactId },
  },
  { project_id: projectId, _expected: { project_id: null, client_id: clientId } },
  { project_id: null, _expected: { project_id: projectId } },
]);
world.tables.projects?.pop();
// Changing anything else requires the full set of relations. The previous project is always required for a link.
for (const edit of [
  { clientId: '', expected: { clientId } },
  { projectId, expected: { clientId } },
  { projectId, expected: { projectId: null, title: 'Bad' } },
  { projectId, expected: { projectId: null, unknown: null } },
  { projectId, title: 'Bad', expected: { projectId: null, title: 'Heizungswartung' } },
])
  assert.deepEqual(await actions.updateJob(assignedJobId, edit), { success: false, error: 'invalid_input' });
assert.equal(sentChanges.length, 3);
world.tables.projects?.pop();
world.tables.jobs?.pop();
world.rpcCalls.length = 0;

// A job whose material was taken or used keeps its material history: the
// delete is refused with its reason before anything is deleted.
const usedLine = {
  id: '54000000-0000-4000-8000-000000000001',
  organization_id: ORGANIZATION_A,
  job_id: unassignedJobId,
  project_id: null,
  item_id: '54000000-0000-4000-8000-000000000002',
  taken_quantity: 2,
  used_quantity: 1,
  returned_quantity: 0,
  status: 'taken',
};
world.tables.job_material_lines = [usedLine];
const beforeMaterialRefusal = databaseSnapshot();
assert.deepEqual(await actions.deleteJob(unassignedJobId), {
  success: false,
  error: 'material_history_exists',
});
assert.equal(databaseSnapshot(), beforeMaterialRefusal, 'a refused delete keeps the job and its material');
world.tables.job_material_lines = [];
// When a take lands after that check, the database's refusal maps to the same code.
const { isMaterialHistoryRefusal } = await import('@/lib/inventory/material-history');
assert.equal(isMaterialHistoryRefusal({ code: 'P0001', message: 'inventory_ledger_append_only' }), true);
assert.equal(
  isMaterialHistoryRefusal({
    code: '23503',
    message:
      'update or delete on table "job_material_lines" violates foreign key constraint "job_material_use_events_job_material_line_id_fkey" on table "job_material_use_events"',
  }),
  true,
);
assert.equal(
  isMaterialHistoryRefusal({
    code: '23503',
    message: 'violates foreign key constraint on table "documents"',
  }),
  false,
);

// History the database keeps, such as a step that was ever ticked, and a record that still names the work
// refuse the delete with its reason.
for (const refusal of [
  { code: 'P0001', message: 'work_with_history_cannot_be_deleted' },
  { code: 'P0001', message: 'planning history is append-only' },
  {
    code: '23503',
    message:
      'update or delete on table "jobs" violates foreign key constraint "work_handover_packages_job_id_fkey" on table "work_handover_packages"',
  },
]) {
  const beforeHistoryRefusal = databaseSnapshot();
  world.beforeNextWrite = () => refusal;
  assert.deepEqual(await actions.deleteJob(unassignedJobId), {
    success: false,
    error: 'work_history_exists',
  });
  assert.equal(world.beforeNextWrite, null, 'the action reached its delete');
  assert.equal(databaseSnapshot(), beforeHistoryRefusal, 'a refused delete keeps the job');
}

// The same manager deletes an own job: exactly that row goes, organization B's job stays.
assert.deepEqual(await actions.deleteJob(unassignedJobId), { success: true });
assert.deepEqual(
  tableRows(world, 'jobs').map((job) => job.id),
  [ownClientJobId, assignedJobId, foreignJobId],
);
