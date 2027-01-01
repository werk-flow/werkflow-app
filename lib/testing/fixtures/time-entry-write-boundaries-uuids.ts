// Actual legacy time-entry actions with only identity, membership,
// responsibility and the database replaced: a caller-supplied id never reaches
// a row of another organization or person.
import { insertManualTimeEntries } from './manual-entry-insert';
import { describeFailure } from '@werkflow/copy/action-messages';
import { TIME_VALIDATION_MESSAGES } from '@/lib/time-tracking/validation-messages';
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { createInMemoryAdmin, type InMemoryTables } from './in-memory-admin';

const ownOrganization = '10000000-0000-4000-8000-000000000001';
const foreignOrganization = '10000000-0000-4000-8000-000000000002';
const ownJob = '30000000-0000-4000-8000-000000000001';
const foreignJob = '30000000-0000-4000-8000-000000000002';
const ownIn = '20000000-0000-4000-8000-000000000001';
const ownOut = '20000000-0000-4000-8000-000000000002';
const colleagueIn = '20000000-0000-4000-8000-000000000003';
const foreignIn = '20000000-0000-4000-8000-000000000004';
const callerIn = '20000000-0000-4000-8000-000000000005';
const ownPending = '20000000-0000-4000-8000-000000000006';
const foreignPending = '20000000-0000-4000-8000-000000000007';
const ownEditRequest = '50000000-0000-4000-8000-000000000001';
const foreignDeleteRequest = '50000000-0000-4000-8000-000000000002';
const callerUser = '40000000-0000-4000-8000-000000000001';
const employeeUser = '40000000-0000-4000-8000-000000000002';
const colleagueUser = '40000000-0000-4000-8000-000000000003';
const strangerUser = '40000000-0000-4000-8000-000000000004';
// Recorded entries of a person who has left the organization: no membership row.
const formerUser = '40000000-0000-4000-8000-000000000005';
const formerEditor = '40000000-0000-4000-8000-000000000006';
const formerIn = '20000000-0000-4000-8000-000000000008';
// The caller's own pending manual submission, and a colleague's.
const callerPendingIn = '20000000-0000-4000-8000-000000000009';
const callerPendingOut = '20000000-0000-4000-8000-000000000010';
const colleaguePending = '20000000-0000-4000-8000-000000000011';
const today = new Date(Date.now() - 1000).toISOString();
const yesterday = (hour: number, minute = 0): string => {
  const date = new Date(Date.now() - 24 * 60 * 60 * 1000);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
};
const twoDaysAgo = (hour: number): string => {
  const date = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};
const entry = (
  id: string,
  organizationId: string,
  userId: string,
  entryType: string,
  timestamp: string,
  jobId: string | null = null,
) => ({
  id,
  organization_id: organizationId,
  user_id: userId,
  entry_type: entryType,
  timestamp,
  job_id: jobId,
  is_manual: true,
  status: 'approved',
  reviewed_by: null,
  reviewed_at: null,
  created_at: timestamp,
  updated_at: timestamp,
});
const tables: InMemoryTables = {
  organization_members: [
    { user_id: callerUser, organization_id: ownOrganization, role: 'admin' },
    { user_id: employeeUser, organization_id: ownOrganization, role: 'employee' },
    { user_id: colleagueUser, organization_id: ownOrganization, role: 'employee' },
    { user_id: strangerUser, organization_id: foreignOrganization, role: 'employee' },
  ],
  time_entries: [
    entry(ownIn, ownOrganization, employeeUser, 'clock_in', yesterday(8)),
    entry(ownOut, ownOrganization, employeeUser, 'clock_out', yesterday(16)),
    entry(colleagueIn, ownOrganization, colleagueUser, 'clock_in', yesterday(8)),
    entry(foreignIn, foreignOrganization, strangerUser, 'clock_in', yesterday(8)),
    entry(formerIn, ownOrganization, formerUser, 'clock_in', yesterday(9)),
    entry(callerIn, ownOrganization, callerUser, 'clock_in', today, foreignJob),
    { ...entry(ownPending, ownOrganization, employeeUser, 'clock_in', yesterday(6)), status: 'pending' },
    {
      ...entry(foreignPending, foreignOrganization, strangerUser, 'clock_in', yesterday(6)),
      status: 'pending',
    },
    { ...entry(callerPendingIn, ownOrganization, callerUser, 'clock_in', yesterday(10)), status: 'pending' },
    {
      ...entry(callerPendingOut, ownOrganization, callerUser, 'clock_out', yesterday(11)),
      status: 'pending',
      created_at: yesterday(10),
    },
    {
      ...entry(colleaguePending, ownOrganization, colleagueUser, 'clock_in', twoDaysAgo(10)),
      status: 'pending',
    },
  ],
  entry_change_requests: [
    {
      id: ownEditRequest,
      organization_id: ownOrganization,
      entry_id: colleagueIn,
      paired_entry_id: null,
      requested_by: colleagueUser,
      change_type: 'edit',
      proposed_timestamp: yesterday(8),
      original_timestamp: yesterday(7),
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
      created_at: today,
      updated_at: today,
    },
    {
      id: foreignDeleteRequest,
      organization_id: foreignOrganization,
      entry_id: foreignIn,
      paired_entry_id: null,
      requested_by: strangerUser,
      change_type: 'delete',
      proposed_timestamp: null,
      original_timestamp: null,
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
      created_at: today,
      updated_at: today,
    },
  ],
  profiles: [
    { id: formerEditor, first_name: 'Kim', last_name: 'Muster', is_member: false },
    { id: formerUser, first_name: null, last_name: null, is_member: false },
  ],
  // Old self-edits predate both links. Also exercise a read with just the actor's record.
  time_entry_audit_events: [
    { organizationId: ownOrganization, entryId: callerIn, actorId: callerUser, userId: null },
    { organizationId: foreignOrganization, entryId: foreignIn, actorId: strangerUser, userId: strangerUser },
    { organizationId: ownOrganization, entryId: colleagueIn, actorId: callerUser, userId: colleagueUser },
    { organizationId: ownOrganization, entryId: ownIn, actorId: formerEditor, userId: employeeUser },
    { organizationId: ownOrganization, entryId: formerIn, actorId: formerUser, userId: null },
  ].map(({ organizationId, entryId, actorId, userId }, index) => ({
    id: `60000000-0000-4000-8000-00000000000${index + 1}`,
    organization_id: organizationId,
    entry_id: entryId,
    actor_id: actorId,
    user_id: userId,
    is_own_change: userId === null || userId === actorId,
    person: userId ? { first_name: 'Alex', last_name: 'Test' } : null,
    actor:
      actorId === formerEditor
        ? { first_name: null, last_name: null }
        : userId || actorId === formerUser
          ? { first_name: 'Robin', last_name: 'Beispiel' }
          : null,
    action: 'edit',
    entry_timestamp: yesterday(8),
    created_at: today,
    before_entry: { entry_type: 'clock_in', timestamp: yesterday(8), job_id: null, status: 'approved' },
    after_entry: { entry_type: 'clock_in', timestamp: yesterday(7), job_id: null, status: 'approved' },
  })),
  jobs: [
    {
      id: ownJob,
      organization_id: ownOrganization,
      title: 'Eigener Auftrag',
      description: null,
      job_number: 'A-1',
      status: 'in_bearbeitung',
      project_id: null,
      client_id: null,
    },
    {
      id: foreignJob,
      organization_id: foreignOrganization,
      title: 'Fremder Auftrag',
      description: null,
      job_number: 'F-1',
      status: 'in_bearbeitung',
      project_id: null,
      client_id: null,
    },
  ],
};
const entryIds = (): string[] => (tables.time_entries ?? []).map((row) => String(row.id)).sort();
const jobOf = (id: string): unknown => (tables.time_entries ?? []).find((row) => row.id === id)?.job_id;
const statusOf = (id: string): unknown => (tables.time_entries ?? []).find((row) => row.id === id)?.status;

// The batch functions are recorded, and can refuse like the database does.
const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
let rpcRefusal: string | null = null;
/** A table whose reads fail as a dropped connection would. */
let failingReadTable: string | null = null;
const createAdmin = () => {
  const admin = createInMemoryAdmin(tables);
  return {
    ...admin,
    from: (table: string) => {
      const query = admin.from(table);
      if (table === failingReadTable) {
        query.then = (onFulfilled, onRejected) =>
          Promise.resolve({ data: null, error: { code: '08006', message: 'read failed' }, count: null }).then(
            onFulfilled,
            onRejected,
          );
      }
      return query;
    },
    // Not async: a set-returning function's answer chains `order` and `range`.
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      if (name === 'list_profile_references') {
        assert.equal(args.p_organization_id, ownOrganization);
        assert.ok(Array.isArray(args.p_user_ids));
        assert.ok(!args.p_user_ids.includes(strangerUser));
        return admin.from('profiles').select().in('id', args.p_user_ids);
      }
      // The days' approved corrections: none. A read, so neither recorded nor refused.
      if (name === 'read_time_correction_applications') return admin.rpc(name, args);
      rpcCalls.push({ name, args });
      if (rpcRefusal)
        return Promise.resolve({ data: null, error: { code: 'P0001', message: rpcRefusal }, count: null });
      if (name === 'insert_manual_time_entries')
        return Promise.resolve(insertManualTimeEntries(tables, args));
      return admin.rpc(name, args);
    },
  };
};

let settingsReadFails = false;
let callerRole: 'admin' | 'buero' | 'employee' = 'admin';

mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: ownOrganization }) }) }));
mock.module('next/cache', () => ({ revalidatePath: () => {}, updateTag: () => {} }));
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: createAdmin }));
mock.module('@/lib/data/cached', () => ({
  CACHE_TAGS: {},
  getAuthenticatedUser: async () => ({ id: callerUser }),
  getUserWithMemberships: async () => ({ user: { id: callerUser }, memberships: null }),
  getCachedMemberships: async () => [{ orgId: ownOrganization, role: callerRole }],
  getOwnEmployeeRecordId: async () => null,
  getCachedOrganizationSettings: async () => {
    if (settingsReadFails) throw new Error('organization_settings_read_failed');
    return {
      breakMode: 'manual',
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      standbyRules: [],
    };
  },
  getCachedOrganizationCalendar: async () => null,
}));
// The caller holds the approval responsibility; its resolution has its own tests.
const responsibilities = await import('@/lib/responsibilities/server');
mock.module('@/lib/responsibilities/server', () => ({
  ...responsibilities,
  authorizeResponsibilityForTargets: () => ({ success: true }),
}));
const { addManualEntry, withdrawPendingSubmission } = await import('@/lib/time-tracking/entry-write-actions');
const { deleteEntry, saveEntryBlock } = await import('@/lib/time-tracking/entry-block-actions');
const { reviewEntries, reviewChangeRequest } = await import('@/lib/time-tracking/review-actions');
const { getCurrentClockState } = await import('@/lib/time-tracking/clock-state-actions');
const { getTimeEntries, getTimeEntriesForJob, getTimeEntryAuditEvents } = await import(
  '@/lib/time-tracking/entry-read-actions'
);

/** A block of the person as the calendar shows it: its entries, each with its stored version. */
const blockOf = (userId: string, ids: readonly string[], organizationId = ownOrganization) => ({
  organizationId,
  userId,
  entries: ids.map((id) => ({
    id,
    version: String((tables.time_entries ?? []).find((row) => row.id === id)?.updated_at ?? today),
  })),
});
const deleteBlock = (...of: Parameters<typeof blockOf>) => deleteEntry(blockOf(...of));
/** Changes the job of the person's one entry. */
const changeJob = (userId: string, id: string, jobId: string | null, organizationId = ownOrganization) =>
  saveEntryBlock({
    ...blockOf(userId, [id], organizationId),
    changes: [{ id, jobId }],
    addedBreaks: [],
    removedIds: [],
  });

// A read names the organization or the job: another organization's entries
// and another organization's job are refused before any entry is read.
const range = { from: yesterday(0), to: today };
assert.deepEqual(await getTimeEntries({ organizationId: foreignOrganization, ...range }), {
  success: false,
  error: 'not_a_member',
});
assert.deepEqual(await getTimeEntriesForJob(foreignJob), { success: false, error: 'not_a_member' });
const auditWindow = { organizationId: ownOrganization, ...range };
assert.deepEqual(await getTimeEntryAuditEvents({ organizationId: foreignOrganization, ...range }), {
  success: false,
  error: 'not_a_member',
});
const audit = await getTimeEntryAuditEvents(auditWindow);
assert.ok(audit.success);
assert.deepEqual(
  audit.events.map((event) => [event.entryId, event.actorId, event.before.timestamp, event.after?.timestamp]),
  [
    [callerIn, callerUser, yesterday(8), yesterday(7)],
    [colleagueIn, callerUser, yesterday(8), yesterday(7)],
    [ownIn, formerEditor, yesterday(8), yesterday(7)],
    [formerIn, formerUser, yesterday(8), yesterday(7)],
  ],
);
assert.equal(
  audit.events.find((event) => event.actorId === formerEditor)?.actorName,
  'Kim Muster',
  'The profile still names a former editor whose personnel record has no name.',
);
const legacyEdit = audit.events.find((event) => event.entryId === formerIn);
assert.deepEqual(
  [legacyEdit?.personName, legacyEdit?.actorName],
  ['Robin Beispiel', 'Robin Beispiel'],
  'The actor’s personnel record names a former member in both columns of a legacy self-edit.',
);
const ownAudit = await getTimeEntryAuditEvents({ ...auditWindow, userId: callerUser });
assert.ok(ownAudit.success);
assert.deepEqual(
  ownAudit.events.map((event) => event.userId),
  [callerUser],
  'The actor filter would also include the colleague. Only the legacy self-edit belongs here.',
);

// An id from another organization or another person deletes nothing, not
// even the authorized block, whether it stands for an entry, the person or the
// organization.
const before = entryIds();
for (const id of [foreignIn, colleagueIn])
  assert.deepEqual(await deleteBlock(employeeUser, [ownIn, ownOut, id]), {
    success: false,
    error: 'entry_not_found',
  });
assert.deepEqual(await deleteBlock(strangerUser, [foreignIn]), { success: false, error: 'target_not_found' });
assert.deepEqual(await deleteBlock(strangerUser, [foreignIn], foreignOrganization), {
  success: false,
  error: 'not_a_member',
});
assert.deepEqual(entryIds(), before);

// Nor does an edit reach an entry of another organization.
assert.deepEqual(await changeJob(strangerUser, foreignIn, null, foreignOrganization), {
  success: false,
  error: 'not_a_member',
});

// A job of another organization is never written to an entry.
assert.deepEqual(await changeJob(colleagueUser, colleagueIn, foreignJob), {
  success: false,
  error: 'job_not_found',
});
assert.equal(jobOf(colleagueIn), null);
rpcCalls.length = 0;
assert.equal((await changeJob(colleagueUser, colleagueIn, ownJob)).success, true);
assert.equal(jobOf(colleagueIn), ownJob);
// The edit names only the changed field, with server-resolved values.
assert.deepEqual(rpcCalls, [
  {
    name: 'save_time_entry_block',
    args: {
      p_actor_id: callerUser,
      p_organization_id: ownOrganization,
      p_user_id: colleagueUser,
      p_timeline_revision: 0,
      p_versions: [{ id: colleagueIn, updated_at: yesterday(8) }],
      p_changes: [{ id: colleagueIn, job_id: ownJob }],
      p_added: [],
      p_removed_ids: [],
    },
  },
]);

// An approved correction replaced the entry: no direct change or deletion of its block is accepted, and
// nothing is written.
tables.time_correction_applied_sources = [
  { organization_id: ownOrganization, source_kind: 'legacy_entry', source_id: colleagueIn },
];
const beforeCorrected = structuredClone(tables.time_entries);
const stale = { success: false, error: 'stale_version' };
assert.deepEqual(await changeJob(colleagueUser, colleagueIn, null), stale);
assert.deepEqual(await deleteBlock(colleagueUser, [colleagueIn]), stale);
assert.deepEqual(tables.time_entries, beforeCorrected);
tables.time_correction_applied_sources = [];

// The clock state never names a job of another organization, even when a
// stored entry points at one.
const clock = await getCurrentClockState(ownOrganization);
assert.equal(clock.success, true);
if (clock.success) {
  assert.equal(clock.state.activeJobId, foreignJob);
  assert.equal(clock.state.activeJobInfo, null);
}

// The block of one person in one organization deletes whole, in one function
// call that names only that person.
rpcCalls.length = 0;
assert.deepEqual(await deleteBlock(employeeUser, [ownIn, ownOut]), { success: true });
assert.deepEqual(
  entryIds(),
  before.filter((id) => id !== ownIn && id !== ownOut),
);
assert.deepEqual(rpcCalls, [
  {
    name: 'save_time_entry_block',
    args: {
      p_actor_id: callerUser,
      p_organization_id: ownOrganization,
      p_user_id: employeeUser,
      p_timeline_revision: 0,
      p_versions: [
        { id: ownIn, updated_at: yesterday(8) },
        { id: ownOut, updated_at: yesterday(16) },
      ],
      p_changes: [],
      p_added: [],
      p_removed_ids: [ownIn, ownOut],
    },
  },
]);

// A review that names an entry of another organization refuses the whole
// selection before the database function runs, as for an unknown id.
rpcCalls.length = 0;
assert.deepEqual(
  await reviewEntries(blockOf(employeeUser, [ownPending, foreignPending]).entries, 'approved'),
  {
    success: false,
    error: 'entry_not_found',
  },
);
assert.deepEqual(await reviewEntries(blockOf(employeeUser, [foreignPending]).entries, 'approved'), {
  success: false,
  error: 'entry_not_found',
});
assert.deepEqual([ownPending, foreignPending].map(statusOf), ['pending', 'pending']);
assert.deepEqual(rpcCalls, []);

// A refusal of the database function reaches the caller as its failure code;
// an unknown database error stays a generic write failure.
rpcRefusal = 'entry_not_pending';
assert.deepEqual(await reviewEntries(blockOf(employeeUser, [ownPending]).entries, 'approved'), {
  success: false,
  error: 'entry_not_pending',
});
rpcRefusal = 'not_authorized';
assert.deepEqual(await deleteBlock(colleagueUser, [colleagueIn]), {
  success: false,
  error: 'not_authorized',
});
rpcRefusal = 'deadlock_detected';
assert.deepEqual(await reviewEntries(blockOf(employeeUser, [ownPending]).entries, 'rejected'), {
  success: false,
  error: 'update_failed',
});
assert.equal(statusOf(ownPending), 'pending');

// A failed read of the entries or of their people is a load failure, never
// "not found", and nothing is reviewed.
rpcCalls.length = 0;
for (const [table, error] of [
  ['time_entries', 'fetch_failed'],
  ['organization_members', 'responsibility_load_failed'],
] as const) {
  failingReadTable = table;
  assert.deepEqual(await reviewEntries(blockOf(employeeUser, [ownPending]).entries, 'approved'), {
    success: false,
    error,
  });
}
failingReadTable = null;
assert.deepEqual(rpcCalls, []);
assert.equal(statusOf(ownPending), 'pending');

// The function receives only server-resolved values: the session's user, the
// entries' organization and the people the caller was authorized for.
rpcRefusal = null;
rpcCalls.length = 0;
assert.deepEqual(await reviewEntries(blockOf(employeeUser, [ownPending]).entries, 'approved'), {
  success: true,
  reviewed: 1,
  stamp: { entryId: ownPending, updatedAt: yesterday(6) },
});
assert.deepEqual(rpcCalls, [
  {
    name: 'review_seen_time_entries',
    args: {
      p_actor_id: callerUser,
      p_organization_id: ownOrganization,
      p_versions: [{ id: ownPending, updated_at: yesterday(6) }],
      p_decision: 'approved',
      p_authorized_user_ids: [employeeUser],
    },
  },
]);
assert.equal(statusOf(ownPending), 'approved');

// A change request of another organization is never decided; an own request
// is decided in one database call with server-resolved values only.
rpcCalls.length = 0;
assert.deepEqual(await reviewChangeRequest(foreignDeleteRequest, 'approve'), {
  success: false,
  error: 'not_a_member',
});
assert.deepEqual(rpcCalls, []);
assert.ok(entryIds().includes(foreignIn));
const decided = await reviewChangeRequest(ownEditRequest, 'reject');
assert.equal(decided.success, true);
assert.deepEqual(rpcCalls, [
  {
    name: 'decide_entry_change_request',
    args: {
      p_actor_id: callerUser,
      p_organization_id: ownOrganization,
      p_request_id: ownEditRequest,
      p_decision: 'reject',
    },
  },
]);
assert.deepEqual(await reviewChangeRequest(ownEditRequest, 'approve'), {
  success: false,
  error: 'request_already_reviewed',
});

// Every caller-supplied id and enum is parsed before any read: a malformed
// argument is refused as invalid_input and touches nothing.
const invalid = { success: false, error: 'invalid_input' };
const unchanged = entryIds();
assert.deepEqual(await deleteBlock(colleagueUser, [colleagueIn, 'caller-in']), invalid);
assert.deepEqual(await deleteBlock('colleague', [colleagueIn]), invalid);
assert.deepEqual(await deleteBlock(colleagueUser, []), invalid);
assert.deepEqual(await changeJob(colleagueUser, colleagueIn, 'job-1'), invalid);
assert.deepEqual(await getCurrentClockState('own-organization'), invalid);
// A break's end starts the work after it, and this action could not name that work's job. Both
// people have entries around these free minutes, so only the types refuse them.
const breakStart = { entryType: 'break_start', timestamp: yesterday(10, 15) };
const breakEnd = { entryType: 'break_end', timestamp: yesterday(10, 45) };
for (const targetUserId of [callerUser, employeeUser]) {
  for (const entries of [[breakStart, breakEnd], [breakStart], [breakEnd]]) {
    const answer: unknown = await Reflect.apply(addManualEntry, undefined, [
      { organizationId: ownOrganization, targetUserId, entries },
    ]);
    assert.deepEqual(answer, invalid);
  }
}
assert.deepEqual(entryIds(), unchanged);

// A failed settings read fails the read visibly; nothing is computed with
// default break settings.
settingsReadFails = true;
assert.deepEqual(await getCurrentClockState(ownOrganization), { success: false, error: 'fetch_failed' });

// A failed read of the entry's person, of a named job or of the running job is
// a load failure, never "not found" or a missing label; nothing changes.
settingsReadFails = false;
failingReadTable = 'organization_members';
const loadFailed = { success: false, error: 'load_failed' };
assert.deepEqual(await deleteBlock(colleagueUser, [colleagueIn]), loadFailed);
assert.deepEqual(await changeJob(colleagueUser, colleagueIn, ownJob), loadFailed);
assert.deepEqual(
  await addManualEntry({
    organizationId: ownOrganization,
    targetUserId: employeeUser,
    entries: [{ entryType: 'clock_in', timestamp: yesterday(9) }],
  }),
  { success: false, error: 'load_failed' },
);
failingReadTable = 'time_entries';
assert.deepEqual(await deleteBlock(colleagueUser, [colleagueIn]), loadFailed);
failingReadTable = 'jobs';
assert.deepEqual(await changeJob(colleagueUser, colleagueIn, ownJob), loadFailed);
assert.deepEqual(await getCurrentClockState(ownOrganization), { success: false, error: 'fetch_failed' });
failingReadTable = null;
assert.deepEqual(entryIds(), unchanged);

// A person without a membership row stays "not found" once the read succeeds.
assert.deepEqual(await deleteBlock(formerUser, [formerIn]), {
  success: false,
  error: 'target_not_found',
});
assert.ok(entryIds().includes(formerIn));

// Both callers read the empty day before either saves. The loser must see
// exactly the refusal it would have seen had it opened the day after the save.
const previousEntries = tables.time_entries;
tables.time_entries = [];
setSystemTime(new Date('2026-11-04T12:00:00.000Z'));
const manualPair = (targetUserId: string, start = '07', end = '09') =>
  addManualEntry({
    organizationId: ownOrganization,
    targetUserId,
    entries: [
      { entryType: 'clock_in', timestamp: `2026-11-04T${start}:00:00.000Z` },
      { entryType: 'clock_out', timestamp: `2026-11-04T${end}:00:00.000Z` },
    ],
  });
assert.deepEqual(await manualPair(strangerUser), { success: false, error: 'target_not_a_member' });
const simultaneous = await Promise.all([manualPair(employeeUser), manualPair(employeeUser)]);
assert.equal(
  simultaneous.filter((answer) => answer.success).length,
  1,
  'only one overlapping save may succeed',
);
const refused = simultaneous.find((answer) => !answer.success);
assert.ok(refused);
assert.deepEqual(refused, {
  success: false,
  error: 'entry_minute_taken',
  at: '2026-11-04T07:00:00.000Z',
});
assert.equal(entryIds().length, 2, 'only one pair was written');
assert.equal(
  describeFailure(refused, TIME_VALIDATION_MESSAGES, 'missing'),
  'Ein Eintrag existiert bereits um 08:00. Der früheste verfügbare Zeitpunkt ist eine Minute später.',
);
assert.deepEqual(await manualPair(employeeUser), refused);
assert.deepEqual(await manualPair(employeeUser, '09', '10'), {
  success: false,
  error: 'entry_minute_taken',
  at: '2026-11-04T09:00:00.000Z',
});
assert.deepEqual(await manualPair(employeeUser, '08', '10'), {
  success: false,
  error: 'pair_overlaps_work',
  start: '2026-11-04T07:00:00.000Z',
  end: '2026-11-04T09:00:00.000Z',
});

// A different person's save changes the same revision. Check again and keep both.
const independent = await Promise.all([manualPair(callerUser), manualPair(colleagueUser)]);
assert.ok(independent.every((answer) => answer.success));
assert.equal(entryIds().length, 6);
tables.time_entries = previousEntries ?? [];
setSystemTime();

// A manual entry names a job of its organization, and an employee's entry
// only a job the employee is assigned to, as the live clock requires. A
// refused job writes nothing; a failed job read is a load failure.
const quietDay = (hour: number): string => {
  const date = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};
const employeeClockIn = (jobId: string) =>
  addManualEntry({
    organizationId: ownOrganization,
    targetUserId: employeeUser,
    jobId,
    entries: [{ entryType: 'clock_in', timestamp: quietDay(9) }],
  });
const beforeJobChecks = entryIds();
assert.deepEqual(await employeeClockIn(foreignJob), { success: false, error: 'job_not_found' });
assert.deepEqual(await employeeClockIn(ownJob), { success: false, error: 'job_not_assigned' });
failingReadTable = 'jobs';
assert.deepEqual(await employeeClockIn(ownJob), { success: false, error: 'load_failed' });
failingReadTable = 'job_assignments';
assert.deepEqual(await employeeClockIn(ownJob), { success: false, error: 'load_failed' });
failingReadTable = null;
assert.deepEqual(entryIds(), beforeJobChecks);
// An Admin's own entry needs no assignment; an assigned employee's entry carries the job.
const adminEntry = await addManualEntry({
  organizationId: ownOrganization,
  targetUserId: callerUser,
  jobId: ownJob,
  entries: [{ entryType: 'clock_in', timestamp: quietDay(9) }],
});
assert.equal(adminEntry.success, true);
tables.job_assignments = [
  { id: crypto.randomUUID(), organization_id: ownOrganization, job_id: ownJob, user_id: employeeUser },
];
// An assignment removed after the action read it: the database refuses the
// insert, and the employee reads the same refusal.
rpcRefusal = 'manual_entry_job_not_assigned';
const beforeRefusedInsert = entryIds();
assert.deepEqual(await employeeClockIn(ownJob), { success: false, error: 'job_not_assigned' });
assert.deepEqual(entryIds(), beforeRefusedInsert);
rpcRefusal = null;
const assigned = await employeeClockIn(ownJob);
assert.ok(assigned.success);
assert.deepEqual(
  assigned.entries.map((created) => created.jobId),
  [ownJob],
);

// A Büro member changes their own time only through a Zeitkorrektur: a direct
// edit or deletion of an own entry is refused before any write.
callerRole = 'buero';
const callerMembership = (tables.organization_members ?? []).find((row) => row.user_id === callerUser);
if (callerMembership) callerMembership.role = 'buero';
const colleagueAudit = await getTimeEntryAuditEvents({ ...auditWindow, userId: colleagueUser });
assert.ok(colleagueAudit.success);
assert.deepEqual(
  colleagueAudit.events.map((event) => [event.userId, event.personName, event.actorId, event.actorName]),
  [[colleagueUser, 'Alex Test', callerUser, 'Robin Beispiel']],
  'Büro sees whose time the Admin changed and who changed it.',
);
rpcCalls.length = 0;
const ownEntriesBefore = structuredClone(tables.time_entries);
const notAuthorized = { success: false, error: 'not_authorized' };
assert.deepEqual(await changeJob(callerUser, callerIn, null), notAuthorized);
assert.deepEqual(await deleteBlock(callerUser, [callerIn]), notAuthorized);
assert.deepEqual(rpcCalls, []);
assert.deepEqual(tables.time_entries, ownEntriesBefore);
// An employee's entry stays theirs to change directly.
assert.equal((await changeJob(colleagueUser, colleagueIn, null)).success, true);
assert.equal(jobOf(colleagueIn), null);

// An employee cannot read the audit, even for their own time.
callerRole = 'employee';
assert.deepEqual(await getTimeEntryAuditEvents(auditWindow), notAuthorized);
assert.deepEqual(await getTimeEntryAuditEvents({ ...auditWindow, userId: callerUser }), notAuthorized);
// Nor does an employee delete recorded time, their own or another person's.
assert.deepEqual(await deleteBlock(callerUser, [callerIn]), notAuthorized);
assert.deepEqual(await deleteBlock(colleagueUser, [colleagueIn]), notAuthorized);

// „Zurückziehen“: only the author of a pending manual submission withdraws it.
// Another person's entry, another organization's entry and a decided entry
// are refused before the database function runs, and nothing changes.
rpcCalls.length = 0;
const beforeWithdrawals = entryIds();
assert.deepEqual(await withdrawPendingSubmission(colleaguePending), notAuthorized);
assert.deepEqual(await withdrawPendingSubmission(foreignPending), { success: false, error: 'not_a_member' });
assert.deepEqual(await withdrawPendingSubmission(callerIn), { success: false, error: 'entry_not_pending' });
assert.deepEqual(await withdrawPendingSubmission('caller-pending-in'), invalid);
failingReadTable = 'time_entries';
assert.deepEqual(await withdrawPendingSubmission(callerPendingIn), { success: false, error: 'load_failed' });
failingReadTable = null;
assert.deepEqual(rpcCalls, []);
assert.deepEqual(entryIds(), beforeWithdrawals);
// The author withdraws the whole submission in one call with server-resolved values.
assert.deepEqual(await withdrawPendingSubmission(callerPendingOut), { success: true, withdrawn: 2 });
assert.deepEqual(rpcCalls, [
  {
    name: 'withdraw_pending_time_entries',
    args: {
      p_actor_id: callerUser,
      p_organization_id: ownOrganization,
      p_entry_ids: [callerPendingIn, callerPendingOut],
    },
  },
]);
assert.deepEqual(
  entryIds(),
  beforeWithdrawals.filter((id) => id !== callerPendingIn && id !== callerPendingOut),
);
assert.equal(statusOf(colleaguePending), 'pending');

// Own time of an earlier day that waits for an approver needs a reason: a
// manual entry for it is refused, so it goes in as a Zeitkorrektur.
const beforePastDay = entryIds();
assert.deepEqual(
  await addManualEntry({
    organizationId: ownOrganization,
    targetUserId: callerUser,
    entries: [
      { entryType: 'clock_in', timestamp: yesterday(13) },
      { entryType: 'clock_out', timestamp: yesterday(14) },
    ],
  }),
  { success: false, error: 'past_day_needs_reason' },
);
assert.deepEqual(entryIds(), beforePastDay);

// A midnight end belongs to the day before. It cannot complete two starts.
setSystemTime(new Date('2026-11-04T12:00:00.000Z'));
callerRole = 'admin';
tables.time_entries = [entry(ownOut, ownOrganization, employeeUser, 'clock_out', '2026-11-04T23:00:00.000Z')];
const beforeStarts = structuredClone(tables.time_entries);
assert.deepEqual(
  await addManualEntry({
    organizationId: ownOrganization,
    targetUserId: employeeUser,
    entries: [
      { entryType: 'clock_in', timestamp: '2026-11-04T08:00:00.000Z' },
      { entryType: 'clock_in', timestamp: '2026-11-04T10:00:00.000Z' },
    ],
  }),
  invalid,
  'a pair needs one start and one end',
);
assert.deepEqual(tables.time_entries, beforeStarts);
