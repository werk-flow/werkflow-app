// saveEntryBlock saves a recorded block whole or not at all, and deleteEntry deletes one
// (docs/features/time-tracking.md, "Calendar edits"). The real actions run; only identity,
// membership, the settings and the database are replaced. What the database function refuses on
// its own runs in SQL: supabase/tests/time_entry_block_saves.sql. The file spawns itself: module
// mocks stay in the child.
import assert from 'node:assert/strict';
import { expect, mock, setSystemTime, test } from 'bun:test';
import { checkApprovalDetails } from '@/lib/testing/fixtures/approval-details';
import { checkMidnightBlock } from '@/lib/testing/fixtures/entry-block-midnight';
import { createInMemoryAdmin, type InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import { jobActivityIntervals } from './activity-intervals';
import type { BreakPolicyHistoryEntry } from './settings';
import { type TimeEntry, type TimeEntryType, toTimeEntries } from './types';
import { calculateWorkSessions } from './work-sessions';

const FIXTURE_FLAG = 'ENTRY_BLOCK_ACTIONS_FIXTURE';

const uuid = (kind: number, index: number) => `${kind}0000000-0000-4000-8000-00000000000${index}`;
const organization = uuid(1, 1);
const otherOrganization = uuid(1, 2);
const caller = uuid(2, 1);
const employee = uuid(2, 2);
const colleague = uuid(2, 3);
const stranger = uuid(2, 4);
const ownJob = uuid(3, 1);
const foreignJob = uuid(3, 2);
const clockIn = uuid(4, 1);
const breakStart = uuid(4, 2);
const breakEnd = uuid(4, 3);
const clockOut = uuid(4, 4);
const foreignEntry = uuid(4, 5);
const callerEntry = uuid(4, 6);
const VERSION = '2026-07-15T18:00:00.123456+00:00';

const entry = (id: string, userId: string, entryType: TimeEntryType, timestamp: string) => ({
  id,
  organization_id: userId === stranger ? otherOrganization : organization,
  user_id: userId,
  entry_type: entryType,
  timestamp,
  job_id: null,
  is_manual: true,
  status: 'approved',
  reviewed_by: null,
  reviewed_at: null,
  created_at: timestamp,
  updated_at: VERSION,
});
const recordedEntries = () => [
  entry(clockIn, employee, 'clock_in', '2026-07-15T05:00:00.000Z'),
  entry(breakStart, employee, 'break_start', '2026-07-15T10:00:00.000Z'),
  entry(breakEnd, employee, 'break_end', '2026-07-15T10:30:00.000Z'),
  entry(clockOut, employee, 'clock_out', '2026-07-15T14:00:00.000Z'),
  entry(foreignEntry, stranger, 'clock_in', '2026-07-15T05:00:00.000Z'),
  entry(callerEntry, caller, 'clock_in', '2026-07-15T05:00:00.000Z'),
];
/** Stamped time of the employee, work unless `kind` says otherwise. */
const segment = (startedAt: string, endedAt: string, index = 1, kind: 'work' | 'break' = 'work') => ({
  id: uuid(5, index),
  session_id: uuid(6, 1),
  organization_id: organization,
  employee_record_id: uuid(7, 1),
  kind,
  allocation_kind: kind === 'break' ? 'none' : 'unallocated',
  job_id: null,
  internal_type: null,
  travel_route: null,
  travel_role: null,
  standby_context: null,
  started_at: startedAt,
  ended_at: endedAt,
  created_at: startedAt,
  updated_at: endedAt,
});

async function runFixture(): Promise<void> {
  const tables: InMemoryTables = {};
  let callerRole: 'admin' | 'buero' | 'employee' = 'admin';
  let breakMode: 'manual' | 'automatic' = 'manual';
  let breakPolicyHistory: BreakPolicyHistoryEntry[] = [];
  let calls = 0;
  /** Other time of the organization is written before each of this many saves reaches the database. */
  let writesInBetween = 0;
  /** When the stored correction's time was recorded and where it put it. */
  let correctionTimes: string[] = [];
  const reset = (role: typeof callerRole = 'admin') => {
    callerRole = role;
    breakMode = 'manual';
    breakPolicyHistory = [];
    calls = 0;
    writesInBetween = 0;
    Object.assign(tables, {
      organization_members: [
        { user_id: caller, organization_id: organization, role },
        { user_id: employee, organization_id: organization, role: 'employee' },
        { user_id: colleague, organization_id: organization, role: 'buero' },
        { user_id: stranger, organization_id: otherOrganization, role: 'employee' },
      ],
      employee_records: [{ id: uuid(7, 1), user_id: employee, organization_id: organization }],
      personnel_access_lifecycles: [],
      time_entries: recordedEntries(),
      time_segments: [],
      'rpc:read_time_correction_applications': [],
      time_correction_request_sources: [],
      time_correction_applied_sources: [],
      time_timeline_revisions: [{ organization_id: organization, revision: 7 }],
      time_periods: [
        {
          id: uuid(8, 1),
          organization_id: organization,
          period_start_date: '2026-06-01',
          period_end_date: '2026-06-30',
          state: 'closed',
        },
      ],
      jobs: [
        { id: ownJob, organization_id: organization },
        { id: foreignJob, organization_id: otherOrganization },
      ],
    });
  };
  mock.module('server-only', () => ({}));
  mock.module('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: organization }) }) }));
  mock.module('next/cache', () => ({ revalidatePath: () => {}, updateTag: () => {} }));
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => {
      const admin = createInMemoryAdmin(tables);
      return {
        ...admin,
        rpc: (name: string, args: Record<string, unknown> = {}) => {
          if (name === 'save_time_entry_block') {
            calls += 1;
            const revision = tables.time_timeline_revisions?.[0];
            if (calls <= writesInBetween && revision) revision.revision = Number(revision.revision) + 1;
          }
          // As the database function: a correction whose recorded or corrected time lies in the window.
          const isRead = (time: string) =>
            Date.parse(time) >= Date.parse(String(args.p_from)) &&
            Date.parse(time) <= Date.parse(String(args.p_to));
          return name === 'read_time_correction_applications' && !correctionTimes.some(isRead)
            ? createInMemoryAdmin({}).rpc(name)
            : admin.rpc(name, args);
        },
      };
    },
  }));
  mock.module('@/lib/data/cached', () => ({
    CACHE_TAGS: {},
    getAuthenticatedUser: async () => ({ id: caller }),
    getUserWithMemberships: async () => ({ user: { id: caller }, memberships: null }),
    getCachedMemberships: async () => [{ orgId: organization, role: callerRole }],
    getCachedOrganizationSettings: async () => ({
      breakMode,
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      secondStep: null,
      breakPolicyHistory,
      standbyRules: [],
    }),
    getCachedOrganizationCalendar: async () => null,
  }));
  const { deleteEntry, saveEntryBlock } = await import('./entry-block-actions');
  const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
  const { readCorrectedJobTime } = await import('./job-entry-read');
  const { approvedTimeOfJob } = await import('@/lib/orders/billing-time');
  type Edit = Parameters<typeof saveEntryBlock>[0];

  const blockIds = [clockIn, breakStart, breakEnd, clockOut];
  const save = (edit: Partial<Edit>) =>
    saveEntryBlock({
      organizationId: organization,
      userId: employee,
      entries: blockIds.map((id) => ({ id, version: VERSION })),
      changes: [],
      addedBreaks: [],
      removedIds: [],
      ...edit,
    });
  const moved = (day: string): Edit['changes'] =>
    recordedEntries()
      .slice(0, 4)
      .map(({ id, timestamp }) => ({ id, timestamp: `${day}${timestamp.slice(10)}` }));
  const recorded = () =>
    (tables.time_entries ?? [])
      .filter((row) => row.user_id === employee)
      .map((row) => `${String(row.entry_type)} ${String(row.timestamp).slice(0, 16)}`)
      .sort((left, right) => (left.slice(-16) < right.slice(-16) ? -1 : 1));
  /** The save is refused with the code, and every entry stays as it was. */
  const expectRefusal = async (edit: Partial<Edit>, error: string) => {
    const before = structuredClone(tables.time_entries);
    const result = await save(edit);
    assert.equal(result.success ? 'saved' : result.error, error);
    assert.deepEqual(tables.time_entries, before);
  };

  // Admin and Büro move an employee's block with its break to the day after and the day before.
  for (const role of ['admin', 'buero'] as const) {
    for (const day of ['2026-07-16', '2026-07-14']) {
      reset(role);
      assert.deepEqual(await save({ changes: moved(day) }), { success: true });
      assert.deepEqual(recorded(), [
        `clock_in ${day}T05:00`,
        `break_start ${day}T10:00`,
        `break_end ${day}T10:30`,
        `clock_out ${day}T14:00`,
      ]);
    }
  }

  // An employee, a Büro member's own block and another Büro member's block.
  reset('employee');
  await expectRefusal({ changes: moved('2026-07-16') }, 'not_authorized');
  reset('buero');
  const callerBlock = { entries: [{ id: callerEntry, version: VERSION }], userId: caller };
  await expectRefusal(
    { ...callerBlock, changes: [{ id: callerEntry, timestamp: '2026-07-15T06:00:00.000Z' }] },
    'not_authorized',
  );
  await expectRefusal({ userId: colleague, changes: moved('2026-07-16') }, 'not_authorized');

  // The own block of a suspended Büro member or Admin, who keeps the membership row and its role.
  const suspendColleague = (role: 'admin' | 'buero' | 'employee') => {
    reset('buero');
    for (const member of tables.organization_members ?? [])
      if (member.user_id === colleague) member.role = role;
    tables.employee_records?.push({ id: uuid(7, 2), user_id: colleague, organization_id: organization });
    tables.personnel_access_lifecycles = [
      { organization_id: organization, employee_record_id: uuid(7, 2), state: 'suspended' },
    ];
    tables.time_entries = recordedEntries().map((row) =>
      row.user_id === employee ? { ...row, user_id: colleague } : row,
    );
  };
  for (const role of ['buero', 'admin'] as const) {
    suspendColleague(role);
    await expectRefusal({ userId: colleague, changes: moved('2026-07-16') }, 'not_authorized');
    assert.equal(calls, 0);
  }
  // The same block of a suspended employee stays correctable.
  suspendColleague('employee');
  assert.deepEqual(await save({ userId: colleague, changes: moved('2026-07-16') }), { success: true });

  // Ids of another organization or another person: the organization, the person, an entry of the block, the job.
  reset();
  await expectRefusal({ organizationId: otherOrganization, userId: stranger }, 'not_a_member');
  await expectRefusal({ userId: stranger, changes: moved('2026-07-16') }, 'target_not_found');
  for (const id of [foreignEntry, callerEntry]) {
    await expectRefusal(
      {
        entries: [...blockIds, id].map((blockId) => ({ id: blockId, version: VERSION })),
        changes: [{ id, timestamp: '2026-07-15T06:00:00.000Z' }],
      },
      'entry_not_found',
    );
    // An entry the save writes without naming it in the block.
    await expectRefusal({ removedIds: [id] }, 'invalid_input');
  }
  await expectRefusal({ changes: [{ id: clockIn, jobId: foreignJob }] }, 'job_not_found');
  assert.equal(calls, 0);
  assert.deepEqual(await save({ changes: [{ id: clockIn, jobId: ownJob }] }), { success: true });

  // A time that is none.
  await expectRefusal({ changes: [{ id: clockIn, timestamp: 'gestern' }] }, 'invalid_input');

  // A closed month, whether the block moves into it or out of it.
  reset();
  await expectRefusal({ changes: moved('2026-06-30') }, 'period_closed');
  for (const row of tables.time_entries ?? [])
    row.timestamp = String(row.timestamp).replace('2026-07-15', '2026-06-15');
  await expectRefusal({ changes: moved('2026-07-15') }, 'period_closed');

  // An entry someone else changed since, although this save does not touch it.
  reset();
  const [, , changedBreakEnd] = tables.time_entries ?? [];
  if (changedBreakEnd) changedBreakEnd.updated_at = '2026-07-15T18:00:00.123457+00:00';
  await expectRefusal({ changes: [{ id: clockIn, timestamp: '2026-07-15T04:00:00.000Z' }] }, 'stale_version');

  // An approved correction replaced the clock-in after the person opened the block. Its version still
  // matches, and the save that names it is refused, also when it changes only the clock-out.
  for (const changes of [moved('2026-07-16'), [{ id: clockOut, timestamp: '2026-07-15T13:00:00.000Z' }]]) {
    reset();
    tables.time_correction_applied_sources = [
      { organization_id: organization, source_kind: 'legacy_entry', source_id: clockIn },
    ];
    await expectRefusal({ changes }, 'stale_version');
  }

  // Other time written between the check and the write: the save checks again, a few times at most.
  reset();
  writesInBetween = 2;
  assert.deepEqual(await save({ changes: moved('2026-07-16') }), { success: true });
  assert.equal(calls, 3);
  reset();
  writesInBetween = Number.POSITIVE_INFINITY;
  await expectRefusal({ changes: moved('2026-07-16') }, 'update_failed');

  // The day rules hold for the block as it will be.
  reset();
  await expectRefusal(
    { changes: [{ id: clockOut, timestamp: '2026-07-15T10:15:00.000Z' }] },
    'sequence_break_end_not_on_break',
  );
  await expectRefusal({ changes: moved('2999-07-15') }, 'edited_timestamp_in_future');
  tables.time_entries?.push(entry(uuid(4, 7), employee, 'clock_in', '2026-07-16T05:00:00.000Z'));
  await expectRefusal({ changes: moved('2026-07-16') }, 'entry_minute_taken');

  // A removed and a new break save with a moved time, and only a manual break may be new.
  reset();
  const newBreak = { start: '2026-07-15T11:00:00.000Z', end: '2026-07-15T11:20:00.000Z' };
  const swapsBreak: Partial<Edit> = {
    changes: [{ id: clockOut, timestamp: '2026-07-15T13:00:00.000Z' }],
    addedBreaks: [newBreak],
    removedIds: [breakStart, breakEnd],
  };
  assert.deepEqual(await save(swapsBreak), { success: true });
  assert.deepEqual(recorded(), [
    'clock_in 2026-07-15T05:00',
    'break_start 2026-07-15T11:00',
    'break_end 2026-07-15T11:20',
    'clock_out 2026-07-15T13:00',
  ]);
  reset();
  await expectRefusal(
    { addedBreaks: [{ start: '2026-07-15T10:15:00.000Z', end: '2026-07-15T10:20:00.000Z' }] },
    'sequence_break_start_not_working',
  );
  breakMode = 'automatic';
  await expectRefusal(swapsBreak, 'break_mode_automatic');

  type Fact = { entryType: TimeEntryType; timestamp: string };
  const snapshotOf = (facts: readonly Fact[]) => ({
    schemaVersion: 1,
    facts: facts.map((fact) => ({
      factId: 'fact',
      employeeRecordId: uuid(7, 1),
      userId: employee,
      ...fact,
      jobId: null,
      activityKind: 'work',
      isManual: true,
    })),
  });
  /**
   * An approved correction with one fact, or without one a deletion; without a source it adds a
   * missed time. `recorded` is the time it replaced, as the request read it.
   */
  const storeCorrection = (fact: Fact | null, source?: Record<string, unknown>, recorded?: Fact) => {
    correctionTimes = [recorded, fact].flatMap((time) => (time ? [time.timestamp] : []));
    tables['rpc:read_time_correction_applications'] = [
      {
        id: uuid(9, 1),
        request_id: uuid(9, 2),
        revision: 1,
        applied_at: '2026-07-17T08:00:00.000Z',
        applied_by: colleague,
        source_fingerprint: '',
        before_snapshot: snapshotOf(recorded ? [recorded] : []),
        applied_snapshot: snapshotOf(fact ? [fact] : []),
      },
    ];
    tables.time_correction_request_sources = source
      ? [
          {
            organization_id: organization,
            request_id: uuid(9, 2),
            revision: 1,
            ordinal: 0,
            source_version: 'v1',
            ...source,
          },
        ]
      : [];
  };

  // A new break follows the rule its day counts by: the version in force at the day's last entry
  // as the save leaves it, never the rule of today.
  const switchRule = (from: typeof breakMode, to: typeof breakMode, switchedAt: string) => {
    reset();
    breakMode = to;
    breakPolicyHistory = [
      { breakMode: from, effectiveFrom: '2026-01-01T00:00:00.000Z' },
      { breakMode: to, effectiveFrom: switchedAt },
    ].map((version) => ({
      ...version,
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      secondStep: null,
    }));
  };
  const expectSaved = async (edit: Partial<Edit>) => assert.deepEqual(await save(edit), { success: true });
  /** The block on another day, its recorded break swapped for a new one there. */
  const movedWithNewBreak = (day: string): Partial<Edit> => ({
    changes: moved(day).filter(({ id }) => id === clockIn || id === clockOut),
    addedBreaks: [{ start: `${day}T11:00:00.000Z`, end: `${day}T11:20:00.000Z` }],
    removedIds: [breakStart, breakEnd],
  });
  // The rule changes between the block's day and the next one.
  switchRule('manual', 'automatic', '2026-07-15T20:00:00.000Z');
  await expectSaved(swapsBreak);
  switchRule('manual', 'automatic', '2026-07-15T20:00:00.000Z');
  await expectRefusal(movedWithNewBreak('2026-07-16'), 'break_mode_automatic');
  await expectSaved(movedWithNewBreak('2026-07-14'));
  switchRule('automatic', 'manual', '2026-07-15T20:00:00.000Z');
  await expectRefusal(swapsBreak, 'break_mode_automatic');
  await expectRefusal(movedWithNewBreak('2026-07-14'), 'break_mode_automatic');
  await expectSaved(movedWithNewBreak('2026-07-16'));
  // A block whose recorded break moves with it adds none.
  switchRule('manual', 'automatic', '2026-07-15T20:00:00.000Z');
  await expectSaved({ changes: moved('2026-07-16') });

  // The rule changes at 13:30 UTC of the block's day, which the block leaves at 14:00: the whole
  // day counts by the new rule, unless the save ends its last entry before the change.
  const endsAt = (time: string): Partial<Edit> => ({
    ...swapsBreak,
    changes: [{ id: clockOut, timestamp: `2026-07-15T${time}:00.000Z` }],
  });
  switchRule('manual', 'automatic', '2026-07-15T13:30:00.000Z');
  await expectRefusal({ addedBreaks: [newBreak] }, 'break_mode_automatic');
  await expectSaved(endsAt('13:00'));
  switchRule('automatic', 'manual', '2026-07-15T13:30:00.000Z');
  await expectRefusal(endsAt('13:00'), 'break_mode_automatic');
  await expectSaved({ addedBreaks: [newBreak] });
  // Clocked time after the change is the day's last entry, and so is a clock that still runs.
  const clockedLater = segment('2026-07-15T14:30:00.000Z', '2026-07-15T15:00:00.000Z');
  switchRule('manual', 'automatic', '2026-07-15T14:15:00.000Z');
  await expectSaved({ addedBreaks: [newBreak] });
  switchRule('manual', 'automatic', '2026-07-15T14:15:00.000Z');
  tables.time_segments = [clockedLater];
  await expectRefusal({ addedBreaks: [newBreak] }, 'break_mode_automatic');
  setSystemTime(new Date('2026-07-15T17:00:00.000Z'));
  switchRule('manual', 'automatic', '2026-07-15T16:00:00.000Z');
  tables.time_segments = [clockedLater];
  await expectSaved({ addedBreaks: [newBreak] });
  switchRule('manual', 'automatic', '2026-07-15T16:00:00.000Z');
  tables.time_segments = [{ ...clockedLater, ended_at: null }];
  await expectRefusal({ addedBreaks: [newBreak] }, 'break_mode_automatic');
  // The member display follows the live activity. A save still checks the rule at the 14:00 clock-out.
  switchRule('manual', 'automatic', '2026-07-15T13:15:00.000Z');
  const [manual] = breakPolicyHistory;
  assert.ok(manual);
  breakMode = 'manual';
  breakPolicyHistory.push({ ...manual, effectiveFrom: '2026-07-15T16:00:00.000Z' });
  const work = segment('2026-07-15T12:00:00.000Z', '2026-07-15T13:00:00.000Z');
  const pause = segment(work.ended_at, '2026-07-15T17:00:00.000Z', 2, 'break');
  for (const live of [[{ ...work, ended_at: null }], [work, { ...pause, ended_at: null }]]) {
    tables.time_segments = live;
    await expectRefusal({ addedBreaks: [newBreak] }, 'break_mode_automatic');
    assert.equal(calls, 0);
  }
  setSystemTime();
  // An approved correction that adds a clock-out after the change moves the day to the new rule.
  switchRule('manual', 'automatic', '2026-07-15T14:15:00.000Z');
  tables.time_entries = (tables.time_entries ?? []).filter(({ id }) => id !== clockOut);
  storeCorrection({ entryType: 'clock_out', timestamp: '2026-07-15T15:00:00.000Z' });
  await expectRefusal(
    {
      entries: [clockIn, breakStart, breakEnd].map((id) => ({ id, version: VERSION })),
      addedBreaks: [newBreak],
    },
    'break_mode_automatic',
  );
  // Work clocked from the evening before to 14:30 UTC, corrected while it still ran that evening.
  const correctedOvernight = (fact: Fact | null) => {
    tables.time_segments = [segment('2026-07-14T20:00:00.000Z', '2026-07-15T14:30:00.000Z')];
    storeCorrection(
      fact,
      { source_kind: 'canonical_segment', time_segment_id: uuid(5, 1) },
      { entryType: 'clock_in', timestamp: '2026-07-14T20:00:00.000Z' },
    );
  };
  // A deletion takes the work after midnight too, so its clock-out is no last entry of the day.
  switchRule('manual', 'automatic', '2026-07-15T14:15:00.000Z');
  correctedOvernight(null);
  await expectSaved({ addedBreaks: [newBreak] });
  switchRule('automatic', 'manual', '2026-07-15T14:15:00.000Z');
  correctedOvernight(null);
  await expectRefusal({ addedBreaks: [newBreak] }, 'break_mode_automatic');
  // Nor is the deleted work time that a longer block could overlap; with a new start it stays such time.
  const endsLater: Partial<Edit> = { changes: [{ id: clockOut, timestamp: '2026-07-15T14:10:00.000Z' }] };
  reset();
  correctedOvernight({ entryType: 'clock_in', timestamp: '2026-07-14T19:00:00.000Z' });
  await expectRefusal(endsLater, 'overlapping_time_block');
  correctedOvernight(null);
  await expectSaved(endsLater);

  // The work after a new break stays on its job: the week, the job's hours and its billing
  // proposal lose the 20 minutes of the break and nothing else.
  reset();
  for (const row of tables.time_entries ?? [])
    if (row.id === clockIn || row.id === breakEnd) row.job_id = ownJob;
  const countedMinutes = async () => {
    const now = new Date('2026-07-16T12:00:00.000Z');
    const admin = createSupabaseAdminClient();
    const { data: rows } = await admin.from('time_entries').select('*').eq('user_id', employee);
    const read = await readCorrectedJobTime(admin, {
      organizationId: organization,
      jobIds: [ownJob],
      onlyUserId: null,
    });
    const jobEntries = read?.[0]?.entries ?? [];
    const minutes = (entries: TimeEntry[]) =>
      calculateWorkSessions(entries).reduce((sum, { durationMinutes }) => sum + (durationMinutes ?? 0), 0);
    return {
      week: minutes(toTimeEntries(rows ?? [])),
      job: jobActivityIntervals(jobEntries, ownJob, now).reduce(
        (sum, { start, end }) =>
          start && end ? sum + (Date.parse(end.timestamp) - Date.parse(start.timestamp)) / 60_000 : sum,
        0,
      ),
      billed: approvedTimeOfJob(ownJob, jobEntries, now).map(({ kind, thousandths }) => [kind, thousandths]),
    };
  };
  assert.deepEqual(await countedMinutes(), { week: 510, job: 510, billed: [['time', 8500]] });
  assert.deepEqual(await save({ addedBreaks: [newBreak] }), { success: true });
  assert.deepEqual(await countedMinutes(), { week: 490, job: 490, billed: [['time', 8167]] });

  // Work that starts on another job in the minute a break ends is the work a later break interrupts,
  // whichever of the two entries was stored first.
  const resumedJob = uuid(3, 3);
  for (const storedFirst of [true, false]) {
    reset();
    const rows: InMemoryTables[string] = tables.time_entries ?? [];
    for (const row of rows) if (row.id === breakEnd) row.job_id = ownJob;
    const resumed = {
      ...entry(uuid(4, 7), employee, 'clock_in', '2026-07-15T10:30:00.000Z'),
      job_id: resumedJob,
    };
    tables.time_entries = storedFirst ? [resumed, ...rows] : [...rows, resumed];
    assert.deepEqual(await save({ addedBreaks: [newBreak] }), { success: true });
    const newEnd = tables.time_entries.find((row) => row.timestamp === newBreak.end);
    assert.equal(newEnd?.job_id, resumedJob, storedFirst ? 'work stored first' : 'break end stored first');
  }

  // A day whose order was already broken still lets a break go, but takes no new time.
  reset();
  tables.time_entries?.push(entry(uuid(4, 7), employee, 'clock_out', '2026-07-15T15:00:00.000Z'));
  await expectRefusal(
    { changes: [{ id: clockIn, timestamp: '2026-07-15T04:00:00.000Z' }] },
    'sequence_clock_out_while_clocked_out',
  );
  // A save removes whole breaks and nothing else.
  for (const removedIds of [[breakStart], [breakEnd], [clockOut], [clockIn], [clockIn, clockOut]])
    await expectRefusal({ removedIds }, 'invalid_input');
  assert.deepEqual(await save({ removedIds: [breakStart, breakEnd] }), { success: true });
  // A break start and the break end of the next day are no whole break.
  reset();
  for (const row of tables.time_entries ?? [])
    if (row.id === breakEnd || row.id === clockOut)
      row.timestamp = String(row.timestamp).replace('2026-07-15', '2026-07-16');
  await expectRefusal({ removedIds: [breakStart, breakEnd] }, 'invalid_input');
  // A break without an end can go while it runs. Later its start is the only end of the work before it.
  const inBreak: Partial<Edit> = {
    entries: [clockIn, breakStart].map((id) => ({ id, version: VERSION })),
    removedIds: [breakStart],
  };
  reset();
  tables.time_entries = recordedEntries().slice(0, 2);
  setSystemTime(new Date('2026-07-16T10:20:00.000Z'));
  await expectRefusal(inBreak, 'invalid_input');
  setSystemTime(new Date('2026-07-15T10:20:00.000Z'));
  assert.deepEqual(await save(inBreak), { success: true });
  setSystemTime();

  // Stamped time on the day: no save adds work on it, and an overlap from before may stay or shrink.
  reset();
  tables.time_segments = [segment('2026-07-16T12:00:00.000Z', '2026-07-16T15:00:00.000Z')];
  await expectRefusal({ changes: moved('2026-07-16') }, 'overlapping_time_block');
  tables.time_segments = [segment('2026-07-15T13:00:00.000Z', '2026-07-15T15:00:00.000Z')];
  const endAt = (time: string) => ({ changes: [{ id: clockOut, timestamp: `2026-07-15T${time}:00.000Z` }] });
  await expectRefusal(endAt('14:01'), 'overlapping_time_block');
  assert.deepEqual(await save({ changes: [{ id: clockIn, jobId: ownJob }] }), { success: true });
  const earlier = { id: clockIn, timestamp: '2026-07-15T04:00:00.000Z' };
  assert.deepEqual(await save({ changes: [earlier] }), { success: true });
  // This clock-out ends the stamped work in the week. Moving it would take half an hour from it.
  await expectRefusal(endAt('13:30'), 'block_changes_other_time');

  // A block that ends at Berlin midnight is a whole block, although its end lies on the next day.
  reset();
  tables.time_entries = [
    entry(clockIn, employee, 'clock_in', '2026-07-15T05:00:00.000Z'),
    entry(clockOut, employee, 'clock_out', '2026-07-15T22:00:00.000Z'),
  ];
  tables.time_segments = [segment('2026-07-15T04:30:00.000Z', '2026-07-15T05:00:00.000Z')];
  const startAt = (time: string): Partial<Edit> => ({
    entries: [clockIn, clockOut].map((id) => ({ id, version: VERSION })),
    changes: [{ id: clockIn, timestamp: `2026-07-15T${time}:00.000Z` }],
  });
  await expectRefusal(startAt('04:00'), 'overlapping_time_block');
  assert.deepEqual(await save(startAt('06:00')), { success: true });

  // An approved correction moved the start of the stamped work before a break from 08:00 to 09:00
  // UTC and stores only that start; the work ends where the break starts.
  const correctedStart = () => {
    reset();
    tables.time_segments = [
      segment('2026-07-16T08:00:00.000Z', '2026-07-16T12:00:00.000Z'),
      segment('2026-07-16T12:00:00.000Z', '2026-07-16T12:30:00.000Z', 2, 'break'),
      segment('2026-07-16T12:30:00.000Z', '2026-07-16T15:00:00.000Z', 3),
    ];
    correctStart({ source_kind: 'canonical_segment', time_segment_id: uuid(5, 1) });
  };
  /** The stored correction of one source, whose only fact is a clock-in at 09:00 UTC. */
  const correctStart = (source: Record<string, unknown>) =>
    storeCorrection({ entryType: 'clock_in', timestamp: '2026-07-16T09:00:00.000Z' }, source);
  /** The block without its break, on the corrected day from `start` to `end`. */
  const onCorrectedDay = (start: string, end: string): Partial<Edit> => ({
    changes: [
      { id: clockIn, timestamp: `2026-07-16T${start}:00.000Z` },
      { id: clockOut, timestamp: `2026-07-16T${end}:00.000Z` },
    ],
    removedIds: [breakStart, breakEnd],
  });
  // The hour the correction freed takes the block up to the corrected start, and no minute more.
  correctedStart();
  await expectRefusal(onCorrectedDay('07:00', '09:01'), 'overlapping_time_block');
  await expectRefusal(onCorrectedDay('11:00', '11:30'), 'overlapping_time_block');
  assert.deepEqual(await save(onCorrectedDay('07:00', '09:00')), { success: true });

  // The same correction of another entered block, recorded from 10:00 to 12:00 UTC: its corrected
  // start still belongs to its recorded end.
  const correctedEnteredStart = () => {
    reset();
    tables.time_entries?.push(
      entry(uuid(4, 7), employee, 'clock_in', '2026-07-16T10:00:00.000Z'),
      entry(uuid(4, 8), employee, 'clock_out', '2026-07-16T12:00:00.000Z'),
    );
    correctStart({ source_kind: 'legacy_entry', time_entry_id: uuid(4, 7) });
  };
  correctedEnteredStart();
  await expectRefusal(onCorrectedDay('09:15', '09:30'), 'overlapping_time_block');
  assert.deepEqual(await save(onCorrectedDay('07:00', '09:00')), { success: true });

  // Without its clock-out that block is still running at 17:00 UTC, from its corrected start on.
  correctedEnteredStart();
  tables.time_entries?.pop();
  setSystemTime(new Date('2026-07-16T17:00:00.000Z'));
  await expectRefusal(onCorrectedDay('09:15', '09:30'), 'overlapping_time_block');
  assert.deepEqual(await save(onCorrectedDay('07:00', '09:00')), { success: true });
  setSystemTime();

  // Work of today that a clock-in resumed at the break's end is one block, whose end can move.
  reset();
  setSystemTime(new Date('2026-07-15T17:00:00.000Z'));
  tables.time_entries?.push(entry(uuid(4, 7), employee, 'clock_in', '2026-07-15T10:30:00.000Z'));
  await expectSaved(endsLater);
  setSystemTime();

  // Work that started again later than its break ended lacks an end. The block stays correctable, and
  // no save leaves another end out.
  const resumedAt = (time: string) => {
    reset();
    tables.time_entries?.push(entry(uuid(4, 7), employee, 'clock_in', `2026-07-15T${time}:00.000Z`));
  };
  resumedAt('11:00');
  await expectSaved(endsLater);
  resumedAt('10:30');
  await expectRefusal(
    {
      entries: [...blockIds, uuid(4, 7)].map((id) => ({ id, version: VERSION })),
      changes: [{ id: uuid(4, 7), timestamp: '2026-07-15T10:31:00.000Z' }],
    },
    'sequence_clock_in_while_open',
  );

  // A clock-in at the break start comes first in the week and leaves the stamped start without an end.
  reset();
  tables.time_segments = [
    segment('2026-07-16T08:00:00.000Z', '2026-07-16T10:00:00.000Z'),
    segment('2026-07-16T10:00:00.000Z', '2026-07-16T10:30:00.000Z', 2, 'break'),
  ];
  await expectRefusal(onCorrectedDay('09:59', '11:00'), 'overlapping_time_block');
  await expectRefusal(onCorrectedDay('10:00', '11:00'), 'block_changes_other_time');
  assert.deepEqual(await save(onCorrectedDay('10:30', '11:00')), { success: true });

  // A correction that adds the missed clock-out of the changed block itself.
  reset();
  tables.time_entries = [entry(clockIn, employee, 'clock_in', '2026-07-16T10:00:00.000Z')];
  tables.time_segments = [segment('2026-07-16T08:00:00.000Z', '2026-07-16T09:00:00.000Z')];
  storeCorrection({ entryType: 'clock_out', timestamp: '2026-07-16T12:00:00.000Z' });
  const startsAt = (time: string): Partial<Edit> => ({
    entries: [{ id: clockIn, version: VERSION }],
    changes: [{ id: clockIn, timestamp: `2026-07-16T${time}:00.000Z` }],
  });
  await expectRefusal(startsAt('08:30'), 'overlapping_time_block');
  assert.deepEqual(await save(startsAt('09:00')), { success: true });

  // A correction that adds the missed clock-in of the changed block itself. The recorded day has no
  // start, so only whole breaks can go; the work then covers the break, and no clocked time in it.
  reset();
  tables.time_entries = recordedEntries().slice(1, 4);
  storeCorrection({ entryType: 'clock_in', timestamp: '2026-07-15T05:00:00.000Z' });
  const withoutBreak: Partial<Edit> = {
    entries: [breakStart, breakEnd, clockOut].map((id) => ({ id, version: VERSION })),
    removedIds: [breakStart, breakEnd],
  };
  tables.time_segments = [segment('2026-07-15T10:10:00.000Z', '2026-07-15T10:20:00.000Z')];
  await expectRefusal(withoutBreak, 'overlapping_time_block');
  tables.time_segments = [segment('2026-07-15T14:00:00.000Z', '2026-07-15T15:00:00.000Z')];
  assert.deepEqual(await save(withoutBreak), { success: true });

  // A deletion takes the block as the person saw it, by the same people as a save.
  type Named = Parameters<typeof deleteEntry>[0];
  const remove = (named: Partial<Named> = {}) =>
    deleteEntry({
      organizationId: organization,
      userId: employee,
      entries: blockIds.map((id) => ({ id, version: VERSION })),
      ...named,
    });
  await checkApprovalDetails(tables, reset, save);
  await checkMidnightBlock({ tables, reset, segment, switchRule, save, remove, calls: () => calls });
  const expectNotDeleted = async (error: string, named: Partial<Named> = {}, facts = {}) => {
    const before = structuredClone(tables.time_entries);
    assert.deepEqual(await remove(named), { success: false, error, ...facts });
    assert.deepEqual(tables.time_entries, before);
  };
  for (const role of ['admin', 'buero'] as const) {
    reset(role);
    assert.deepEqual(await remove(), { success: true });
    assert.deepEqual(recorded(), []);
    assert.equal(tables.time_entries?.length, 2);
  }
  reset('employee');
  await expectNotDeleted('not_authorized');
  reset('buero');
  await expectNotDeleted('not_authorized', callerBlock);
  await expectNotDeleted('not_authorized', { userId: colleague });
  for (const role of ['buero', 'admin'] as const) {
    suspendColleague(role);
    await expectNotDeleted('not_authorized', { userId: colleague });
  }

  // The block changed between opening and deleting it: a time of it, a break that came or went, or
  // work that starts inside it. Nothing is deleted.
  reset();
  for (const row of tables.time_entries ?? [])
    if (row.id === breakEnd) row.updated_at = '2026-07-15T18:00:00.123457+00:00';
  await expectNotDeleted('stale_version');
  reset();
  await expectNotDeleted('stale_version', {
    entries: [clockIn, clockOut].map((id) => ({ id, version: VERSION })),
  });
  reset();
  tables.time_entries = (tables.time_entries ?? []).filter(({ id }) => id !== breakStart);
  await expectNotDeleted('entry_not_found');
  reset();
  tables.time_entries?.push(entry(uuid(4, 7), employee, 'clock_in', '2026-07-15T12:00:00.000Z'));
  await expectNotDeleted('stale_version');
  assert.equal(calls, 0);
  // Or between the check and the write, which also sees time of other people. It is not tried again.
  reset();
  writesInBetween = 1;
  await expectNotDeleted('delete_failed');
  assert.equal(calls, 1);

  // Today's work after a break without an end: without it the person would be on that break again.
  // A live shift after both hides the break only in the calendar: the clock reads the entries as recorded.
  const laterBlock = [uuid(4, 7), uuid(4, 8)].map((id) => ({ id, version: VERSION }));
  const afterOpenBreak = () => {
    reset();
    tables.time_entries = [
      ...recordedEntries().slice(0, 2),
      entry(uuid(4, 7), employee, 'clock_in', '2026-07-15T11:00:00.000Z'),
      entry(uuid(4, 8), employee, 'clock_out', '2026-07-15T13:00:00.000Z'),
    ];
  };
  setSystemTime(new Date('2026-07-15T17:00:00.000Z'));
  afterOpenBreak();
  const runsSince = { at: '2026-07-15T05:00:00.000Z' };
  await expectNotDeleted('earlier_block_without_end', { entries: laterBlock }, runsSince);
  tables.time_segments = [segment('2026-07-15T14:00:00.000Z', '2026-07-15T15:00:00.000Z')];
  await expectNotDeleted('earlier_block_without_end', { entries: laterBlock }, runsSince);
  setSystemTime();

  // A correction replaced a time of the block since.
  reset();
  storeCorrection(
    { entryType: 'clock_in', timestamp: '2026-07-15T06:00:00.000Z' },
    { source_kind: 'legacy_entry', time_entry_id: clockIn },
  );
  await expectNotDeleted('stale_version');
}

if (process.env[FIXTURE_FLAG] === '1') {
  test('fixture', runFixture);
} else {
  test('a recorded block saves whole through the real action, or stays as it was', async () => {
    const child = Bun.spawn([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
