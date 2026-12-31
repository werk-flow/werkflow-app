import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { createActivitySelection } from '@/lib/time-tracking/segments';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { FIELD_WORK_PACK_LIST_LIMIT, fieldWorkPackSchema } from '@werkflow/contracts/work-pack';

const jobId = '82000000-0000-4000-8000-000000000001';
const foreignId = '82000000-0000-4000-8000-000000000002';
const otherUser = '82000000-0000-4000-8000-000000000003';
const nextJobId = '82000000-0000-4000-8000-000000000004';
const now = '2026-12-04T22:30:00.000Z';
setSystemTime(new Date(now));
const world = installActionWorld({
  jobs: [jobId, foreignId, nextJobId].map((id) => ({
    id,
    organization_id: id === foreignId ? ORGANIZATION_B : ORGANIZATION_A,
    status: 'in_bearbeitung',
    job_assignments: [{ user_id: CALLER_ID }],
    title: 'Heizung prüfen',
    job_number: 'A-TEST',
    description: 'Störung beheben',
    priority: 'mittel',
    project_id: null,
    client_id: null,
    site_id: null,
    contact_id: null,
    planned_date: null,
    planned_time: null,
    planned_working_minutes: 60,
    location: null,
    created_at: now,
    updated_at: now,
  })),
  job_assignments: [{ id: 'assignment', organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID }],
  inventory_items: [
    {
      id: 'item',
      organization_id: ORGANIZATION_A,
      item_type: 'material',
      name: 'Rohr',
      unit: 'm',
      category_id: null,
      purchase_price_cents: 987654,
      sale_price_cents: 1234567,
    },
  ],
  inventory_locations: [
    {
      id: 'location',
      organization_id: ORGANIZATION_A,
      name: 'Hauptlager',
      location_type: 'storage',
      parent_location_id: null,
      description: null,
      sort_order: 0,
      is_active: true,
    },
  ],
  job_material_lines: [
    {
      id: 'line',
      organization_id: ORGANIZATION_A,
      job_id: jobId,
      item_id: 'item',
      status: 'planned',
      preferred_location_id: 'location',
      planned_quantity: 10,
      taken_quantity: 99,
      used_quantity: 88,
      returned_quantity: 5,
      billable_quantity: 77,
    },
  ],
  inventory_movements: [
    {
      id: 'take',
      organization_id: ORGANIZATION_A,
      job_id: jobId,
      job_material_line_id: 'line',
      actor_id: CALLER_ID,
      movement_type: 'job_take',
      quantity_delta: -3,
    },
    {
      id: 'other-take',
      organization_id: ORGANIZATION_A,
      job_id: jobId,
      job_material_line_id: 'line',
      actor_id: otherUser,
      movement_type: 'job_take',
      quantity_delta: -96,
    },
  ],
  job_material_use_events: [
    {
      id: 'use',
      organization_id: ORGANIZATION_A,
      job_id: jobId,
      job_material_line_id: 'line',
      actor_id: CALLER_ID,
      quantity: 2,
      cost_amount_cents: 987654,
    },
  ],
  profiles: [{ id: CALLER_ID, first_name: 'Kim', last_name: 'Test' }],
  work_artifacts: [
    {
      id: 'artifact',
      organization_id: ORGANIZATION_A,
      job_id: jobId,
      kind: 'work_report',
      status: 'draft',
      current_revision_id: 'revision',
    },
  ],
  work_artifact_revisions: [
    {
      id: 'revision',
      organization_id: ORGANIZATION_A,
      created_by: otherUser,
      visibility: 'internal_only',
      title: 'COWORKER-DRAFT',
    },
  ],
});
world.accessTokens.token = CALLER_ID;
world.rpc = ({ name }) =>
  name === 'get_work_lifecycle_snapshot'
    ? {
        error: null,
        data: {
          targetType: 'job',
          targetId: jobId,
          executionState: 'not_started',
          executionVersion: 0,
          isLegacy: false,
          isPlanned: false,
          blockers: [],
          dependencies: [],
          history: [],
          gates: {
            incompleteRequiredInstructions: 0,
            reopenedInstructionPredecessors: 0,
            incompleteInstructionEvidence: 0,
            openBlockers: 0,
            openStartDependencies: 0,
            openCompletionDependencies: 0,
            activeJobClocks: 0,
            incompleteProjectChildren: 0,
            measurementArtifacts: 0,
            openDefects: 0,
            pendingFormalApprovals: 0,
            requiredCustomerDecisions: 0,
            requiredSignatures: 0,
            artifactFacts: [],
            notAssessable: [],
          },
        },
      }
    : { data: [], error: null };
let settingsFail = false;
const cached = await import('@/lib/data/cached');
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationSettings: async (organizationId: string) => {
    if (settingsFail) throw new Error('organization_settings_read_failed');
    return getDefaultTimeTrackingSettings(organizationId);
  },
  getOwnEmployeeRecordId: async (userId: string) => `record-${userId}`,
}));
const { GET, HEAD } = await import('@/app/api/field-sync/v1/jobs/[jobId]/route');
function read(id = jobId, etag?: string) {
  return GET(
    new Request(`http://localhost/api/field-sync/v1/jobs/${id}`, {
      headers: { authorization: 'Bearer token', ...(etag ? { 'if-none-match': etag } : {}) },
    }),
    { params: Promise.resolve({ jobId: id }) },
  );
}
signInAs(world, 'employee');
world.callerId = null; // Only the bearer token establishes identity.
const response = await read();
assert.equal(response.status, 200, await response.clone().text());
const rawPack = await response.clone().text();
const pack = fieldWorkPackSchema.parse(await response.json());
assert.equal(pack.job.title, 'Heizung prüfen');
assert.equal(pack.confirmedAt, now);
assert.equal(pack.validUntil, '2026-12-04T23:00:00.000Z');
assert.equal(response.headers.get('cache-control'), 'private, no-store');
const etag = response.headers.get('etag');
assert.ok(etag);
assert.equal(etag, `W/"${pack.version}"`);
const head = await HEAD();
assert.equal(head.status, 405);
assert.equal(head.headers.get('allow'), 'GET');
assert.equal(head.headers.get('cache-control'), 'private, no-store');
assert.equal(await head.text(), '');
for (const condition of [`"${pack.version}"`, `"other,tag", ${etag}`, '*']) {
  const conditional = await read(jobId, condition);
  assert.equal(conditional.status, 304);
  assert.equal(await conditional.text(), '');
}
setSystemTime(new Date('2026-12-04T22:31:00.000Z'));
const refreshed = fieldWorkPackSchema.parse(await (await read()).json());
assert.equal(refreshed.version, pack.version);
assert.notEqual(refreshed.confirmedAt, pack.confirmedAt);
setSystemTime(new Date(now));
assert.equal((await read(jobId, etag)).status, 304);
const allowedRpc = world.rpc;
world.rpc = (call) =>
  call.name === 'get_work_lifecycle_snapshot'
    ? { data: null, error: { message: 'work_snapshot_not_authorized' } }
    : allowedRpc(call);
for (const requestEtag of [undefined, etag, '*']) {
  const refusedSnapshot = await read(jobId, requestEtag);
  assert.equal(refusedSnapshot.status, 403, 'a lifecycle RPC authorization refusal stays forbidden');
  assert.deepEqual(await refusedSnapshot.json(), { outcome: 'rejected', code: 'forbidden' });
  assert.equal(refusedSnapshot.headers.get('cache-control'), 'private, no-store');
}
world.rpc = allowedRpc;
for (const field of [
  'purchasePriceCents',
  'salePriceCents',
  'billableQuantity',
  'cost_amount_cents',
  'storagePath',
  'url',
  'COWORKER-DRAFT',
])
  assert.ok(!rawPack.includes(field), `field pack refuses ${field}`);
const ownLine = pack.materialLines.items[0];
assert.equal(ownLine?.takenQuantity, 3, 'taken quantities belong to the caller');
assert.equal(ownLine?.usedQuantity, 2, 'used quantities belong to the caller');
assert.equal(ownLine?.returnedQuantity, 0, 'returned quantities belong to the caller');
assert.equal(ownLine?.jobTakenQuantity, 99, 'the job total counts a coworker’s take');
assert.equal(ownLine?.jobUsedQuantity, 88, 'the job total counts every use');
assert.equal(ownLine?.jobReturnedQuantity, 5, 'the job total counts every return');
assert.deepEqual(
  ownLine?.preferredLocation,
  { id: 'location', name: 'Hauptlager' },
  'a line names the Lager to take it from',
);
assert.ok(!rawPack.includes('987654'), 'purchase costs never reach the phone');
assert.equal(pack.evidence.items.length, 0, 'coworker internal draft is withheld');
const profileRows = world.tables.profiles ?? [];
const assignmentRows = world.tables.job_assignments ?? [];
// The office removes the assignment after the detail read authorized it, before the sources authorize it.
Object.defineProperty(world.tables, 'profiles', {
  configurable: true,
  get: () => {
    world.tables.job_assignments = [];
    return profileRows;
  },
});
const revokedDuringRead = await read();
assert.equal(revokedDuringRead.status, 403, 'an assignment refusal during the read stays forbidden');
assert.deepEqual(await revokedDuringRead.json(), { outcome: 'rejected', code: 'forbidden' });
Object.defineProperty(world.tables, 'profiles', { configurable: true, writable: true, value: profileRows });
world.tables.job_assignments = assignmentRows;
assert.equal((await read(foreignId, '*')).status, 403, 'foreign job is forbidden before wildcard evaluation');
world.tables.job_assignments = [];
assert.equal((await read()).status, 403, 'unassigned employee is forbidden');
signInAs(world, null);
assert.deepEqual(
  await (await read()).json(),
  { outcome: 'rejected', code: 'forbidden' },
  'revoked membership is rejected',
);
signInAs(world, 'employee');
world.tables.job_assignments = [
  { id: 'assignment', organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID },
];
world.tables.job_instruction_items = Array.from({ length: FIELD_WORK_PACK_LIST_LIMIT + 1 }, (_, index) => ({
  id: `item-${index}`,
  organization_id: ORGANIZATION_A,
  job_id: jobId,
  content: 'Prüfen',
  group_label: null,
  notes: null,
  item_kind: 'task',
  sort_order: index,
  requirement_state: 'optional',
  is_completed: false,
  completion_version: 0,
  created_at: now,
}));
const overflow = await read();
assert.equal(overflow.status, 200, await overflow.clone().text());
const large = fieldWorkPackSchema.parse(await overflow.json());
assert.equal(large.instructions.overflow, true, 'a list over its bound reports overflow');
assert.equal(large.instructions.items.length, FIELD_WORK_PACK_LIST_LIMIT);
const originalLines = world.tables.job_material_lines ?? [];
const originalMovements = world.tables.inventory_movements ?? [];
const originalUses = world.tables.job_material_use_events ?? [];
world.tables.job_material_lines = Array.from({ length: FIELD_WORK_PACK_LIST_LIMIT + 1 }, (_, index) => ({
  ...originalLines[0],
  id: `line-${String(index).padStart(4, '0')}`,
  preferred_location_id: index === 2 ? null : 'location',
}));
world.tables.inventory_movements = [0, 1, 500].flatMap((index) =>
  [-3, -4, 2].map((quantity, booking) => ({
    id: `${index}-${booking}`,
    organization_id: ORGANIZATION_A,
    job_id: jobId,
    job_material_line_id: `line-${String(index).padStart(4, '0')}`,
    actor_id: CALLER_ID,
    movement_type: quantity < 0 ? 'job_take' : 'job_return',
    quantity_delta: quantity,
  })),
);
world.tables.job_material_use_events = [0, 1, 500].flatMap((index) =>
  [1, 3].map((quantity, booking) => ({
    id: `${index}-${booking}`,
    organization_id: ORGANIZATION_A,
    job_id: jobId,
    job_material_line_id: `line-${String(index).padStart(4, '0')}`,
    actor_id: CALLER_ID,
    quantity,
  })),
);
const materials = fieldWorkPackSchema.parse(await (await read()).json()).materialLines;
assert.equal(materials.overflow, true);
assert.equal(materials.items.length, FIELD_WORK_PACK_LIST_LIMIT);
for (const id of ['line-0000', 'line-0001', 'line-0002']) {
  const line = materials.items.find((item) => item.id === id);
  assert.ok(line);
  const booked = id !== 'line-0002';
  assert.equal(line.takenQuantity, booked ? 7 : 0);
  assert.equal(line.usedQuantity, booked ? 4 : 0);
  assert.equal(line.returnedQuantity, booked ? 2 : 0);
  assert.equal(line.plannedQuantity, 10);
  assert.equal(line.name, 'Rohr');
  assert.equal(line.jobTakenQuantity, 99, 'every line carries its job total, booked by the caller or not');
  assert.deepEqual(line.preferredLocation, booked ? { id: 'location', name: 'Hauptlager' } : null);
}
assert.ok(!materials.items.some((item) => item.id === 'line-0500'));
world.tables.job_material_lines = originalLines;
world.tables.inventory_movements = originalMovements;
world.tables.job_material_use_events = originalUses;
world.tables.time_sessions = [shiftOf(CALLER_ID, [{ jobId, from: now }])];
const extended = await read();
assert.equal(extended.status, 200, await extended.clone().text());
const overnight = fieldWorkPackSchema.parse(await extended.json());
assert.equal(
  overnight.validUntil,
  '2026-12-05T22:30:00.000Z',
  'an own open session extends the pack past midnight to start plus 24 hours',
);
const overnightTables = world.tables;
type Part = { jobId: string | null; from: string; to?: string };
/** A shift of consecutive parts; one without a job is a break. */
function shiftOf(userId: string, parts: readonly Part[]) {
  const id = `shift-${userId}`;
  const ended = parts.at(-1)?.to ?? null;
  return {
    id,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    status: ended ? 'closed' : 'open',
    started_at: parts[0]?.from,
    ended_at: ended,
    version: parts.length,
    recovery_reason: null,
    time_segments: parts.map((part, index) => ({
      id: `${id}-${index}`,
      session_id: id,
      organization_id: ORGANIZATION_A,
      employee_record_id: `record-${userId}`,
      kind: part.jobId ? 'work' : 'break',
      allocation_kind: part.jobId ? 'job' : 'none',
      job_id: part.jobId,
      internal_type: null,
      travel_route: null,
      travel_role: null,
      standby_context: null,
      started_at: part.from,
      ended_at: part.to ?? null,
      created_at: part.from,
      updated_at: part.from,
    })),
  };
}
/** When both jobs' packs end after these parts of the caller's shift, beside a coworker's break from `jobId`. */
async function endsAfter(parts: readonly Part[]) {
  const shifts = [
    shiftOf(otherUser, [
      { jobId, from: '2026-12-04T17:00:00.000Z', to: '2026-12-04T21:00:00.000Z' },
      { jobId: null, from: '2026-12-04T21:00:00.000Z' },
    ]),
    shiftOf(CALLER_ID, parts),
  ];
  world.tables = {
    ...overnightTables,
    job_assignments: [jobId, nextJobId].map((id) => ({
      id: `assignment-${id}`,
      organization_id: ORGANIZATION_A,
      job_id: id,
      user_id: CALLER_ID,
    })),
    time_sessions: shifts,
    time_segments: shifts.flatMap((shift) => shift.time_segments),
  };
  const ends: string[] = [];
  for (const id of [jobId, nextJobId]) {
    const answer = await read(id);
    assert.equal(answer.status, 200, await answer.clone().text());
    ends.push(fieldWorkPackSchema.parse(await answer.json()).validUntil);
  }
  return { ofJob: ends[0], ofNextJob: ends[1] };
}
const midnight = '2026-12-04T23:00:00.000Z';
const shiftEnd = '2026-12-05T15:00:00.000Z';
const before: Part = { jobId: nextJobId, from: '2026-12-04T15:00:00.000Z', to: '2026-12-04T16:00:00.000Z' };
const work: Part = { jobId, from: '2026-12-04T16:00:00.000Z', to: '2026-12-04T22:00:00.000Z' };
const pause: Part = { jobId: null, from: '2026-12-04T22:00:00.000Z' };
const pauseEnd = '2026-12-04T22:20:00.000Z';
assert.deepEqual(
  await endsAfter([before, work, pause]),
  { ofJob: shiftEnd, ofNextJob: midnight },
  'a break keeps the end of the job it interrupted, and of no other job',
);
settingsFail = true;
const unknownClock = await read();
assert.equal(unknownClock.status, 503, 'an unreadable clock during a break never becomes an earlier end');
assert.deepEqual(await unknownClock.json(), { outcome: 'retry', code: 'unavailable' });
settingsFail = false;
assert.deepEqual(
  await endsAfter([before, work, { ...pause, to: pauseEnd }, { jobId: nextJobId, from: pauseEnd }]),
  { ofJob: midnight, ofNextJob: shiftEnd },
  'the switch to another job ends the extension of the one before the break',
);
assert.deepEqual(
  await endsAfter([before, work, { ...pause, to: pauseEnd }]),
  { ofJob: midnight, ofNextJob: midnight },
  'a clock-out from the break ends the extension',
);
const correctedShift: Part[] = [
  { ...work, from: before.from },
  { jobId: nextJobId, from: pause.from },
];
assert.deepEqual(
  await endsAfter(correctedShift),
  { ofJob: midnight, ofNextJob: shiftEnd },
  'only the running job keeps its pack past midnight',
);
overnightTables.time_correction_request_sources = [
  {
    organization_id: ORGANIZATION_A,
    request_id: 'request',
    revision: 1,
    ordinal: 0,
    source_kind: 'canonical_segment',
    source_version: pause.from,
    time_segment_id: `shift-${CALLER_ID}-1`,
  },
];
world.rpc = (call) =>
  call.name === 'read_time_correction_applications'
    ? {
        data: [
          {
            id: 'application',
            organization_id: ORGANIZATION_A,
            request_id: 'request',
            revision: 1,
            applied_at: pauseEnd,
            applied_by: otherUser,
            source_fingerprint: 'fixture',
            before_snapshot: null,
            applied_snapshot: {
              schemaVersion: 1,
              facts: [
                {
                  factId: 'start',
                  employeeRecordId: `record-${CALLER_ID}`,
                  userId: CALLER_ID,
                  entryType: 'break_start',
                  timestamp: pause.from,
                  jobId: null,
                  activityKind: 'break',
                  activity: createActivitySelection('break'),
                  isManual: false,
                },
              ],
            },
          },
        ],
        error: null,
      }
    : allowedRpc(call);
assert.deepEqual(
  await endsAfter(correctedShift),
  { ofJob: shiftEnd, ofNextJob: midnight },
  'running work that a correction made a break extends the job before it',
);
world.rpc = allowedRpc;
const shift = shiftOf(CALLER_ID, correctedShift);
let shiftReads = 0;
Object.defineProperty(world.tables, 'time_sessions', {
  get: () => [shiftReads++ === 0 ? shift : { ...shift, id: 'next-shift' }],
});
assert.equal((await read()).status, 503, 'a new shift never gets the end of the one it replaced');
world.tables = overnightTables;
world.tables.document_links = [
  { id: 'link', organization_id: ORGANIZATION_A, job_id: jobId, document_id: 'document' },
];
for (const table of ['ordinary_documents', 'job_instruction_items']) {
  world.failingTables.add(table);
  const failed = await read();
  assert.equal(failed.status, 503, `${table} failure never masquerades as an empty list`);
  assert.deepEqual(await failed.json(), { outcome: 'retry', code: 'unavailable' });
  world.failingTables.delete(table);
  assert.equal((await read()).status, 200, `${table} failure is cleared before the next case`);
}
const { getTimeEntriesForJob } = await import('@/lib/time-tracking/entry-read-actions');
assert.deepEqual(await getTimeEntriesForJob('invalid'), { success: false, error: 'invalid_input' });
world.callerId = null;
assert.deepEqual(await getTimeEntriesForJob(jobId), { success: false, error: 'not_authenticated' });
signInAs(world, 'employee');
assert.deepEqual(await getTimeEntriesForJob(foreignId), { success: false, error: 'not_a_member' });
world.tables.job_assignments = [];
assert.deepEqual(await getTimeEntriesForJob(jobId), { success: false, error: 'not_authorized' });
world.failingTables.add('jobs');
assert.deepEqual(await getTimeEntriesForJob(jobId), { success: false, error: 'fetch_failed' });
world.failingTables.delete('jobs');

// The web reader uses the work pack's own access decision for time.
const { readFieldWorkPackSources } = await import('@/lib/jobs/field-work-pack-read');
const employee = {
  orgId: ORGANIZATION_A,
  userId: CALLER_ID,
  role: 'employee',
  isManagerOrAbove: false,
} as const;
const entries = [CALLER_ID, otherUser].flatMap((user_id) =>
  ['clock_in', 'clock_out'].map((entry_type, index) => ({
    id: `${user_id}-${entry_type}`,
    user_id,
    entry_type,
    organization_id: ORGANIZATION_A,
    job_id: jobId,
    status: 'approved',
    timestamp: index === 0 ? '2026-12-04T08:00:00.000Z' : '2026-12-04T09:00:00.000Z',
    created_at: now,
  })),
);
const originalTables = world.tables;
let timeReads = 0;
try {
  world.tables = {
    ...originalTables,
    get time_entries() {
      timeReads++;
      return entries;
    },
  };
  const unassigned = await readFieldWorkPackSources(employee, jobId);
  assert.deepEqual(unassigned, { success: false, error: 'not_authorized' });
  assert.equal(timeReads, 0, 'an unassigned employee never reads job time');
  world.tables.job_assignments = assignmentRows;
  const foreign = await readFieldWorkPackSources(employee, foreignId);
  assert.deepEqual(foreign, { success: false, error: 'job_not_found' });
  assert.equal(timeReads, 0, 'a foreign job never reaches time entries');
  const assigned = await readFieldWorkPackSources(employee, jobId);
  assert.ok(assigned.success && assigned.timeResult.success);
  assert.ok(timeReads > 0, 'the assigned employee reads time entries');
  assert.ok(entries.some((entry) => entry.job_id === jobId && entry.user_id === otherUser));
  assert.deepEqual(
    assigned.timeResult.entries.map((entry) => entry.id),
    entries.filter((entry) => entry.user_id === CALLER_ID).map((entry) => entry.id),
    'the web pack shows only the assigned employee’s own time on this job',
  );
} finally {
  world.tables = originalTables;
}
setSystemTime();
console.info('work pack invariants passed');
