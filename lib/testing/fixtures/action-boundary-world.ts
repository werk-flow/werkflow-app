// Shared setup for the Server Action boundary fixtures: the real actions run
// with only identity, cookies, cache invalidation, navigation and the database
// replaced. Each fixture is its own process, so these module mocks never reach
// another test file. Import the action under test only after `installActionWorld`.
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import { mock } from 'bun:test';
import { AuthApiError, type AuthError } from '@supabase/supabase-js';
import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { getAuftraegePreferencesFromJson } from '@/lib/jobs/auftraege-table-columns';
import { getMembershipAccessMode, type PersonnelAccessState } from '@/lib/personnel/lifecycle';
import { createInMemoryAdmin, type BeforeWrite, type InMemoryTables } from './in-memory-admin';

type FixtureRole = 'admin' | 'buero' | 'employee';
type FixtureRow = Record<string, unknown>;
type FixtureError = { code?: string; message: string };
/**
 * Functions that return a set, and that a fixture may leave unanswered. Without
 * a row PostgREST sends `[]`; `null` would be a missing page (readAllRows).
 */
const LIST_FUNCTIONS: ReadonlySet<string> = new Set([
  'list_installed_equipment_replacement_plans',
  'list_profile_references',
  'list_shortened_material_lines',
  'read_job_time_correction_applications',
  'read_time_correction_applications',
]);

export type RpcOutcome = { data: unknown; error: FixtureError | null };
/** A fixture returns this for a function it does not answer. Its own `{ data: null, error: null }` stays a missing page. */
export const UNANSWERED_RPC: RpcOutcome = { data: null, error: null };
type RpcCall = { name: string; args: FixtureRow };
type FunctionCall = { name: string; body: FixtureRow };
type InMemoryQuery = ReturnType<ReturnType<typeof createInMemoryAdmin>['from']>;

export const ORGANIZATION_A = '20000000-0000-4000-8000-00000000000a';
export const ORGANIZATION_B = '20000000-0000-4000-8000-00000000000b';
export const CALLER_ID = '30000000-0000-4000-8000-000000000001';

export type ActionWorld = {
  /** `null` is a signed-out caller. */
  callerId: string | null;
  /**
   * The caller's membership rows. The membership read keeps only those whose
   * access is operational by the real rule; a row without `accessState` is active.
   */
  memberships: Array<{
    orgId: string;
    role: FixtureRole;
    accessState?: PersonnelAccessState;
    /** The organization's name; 'Fixture company' without one. */
    name?: string;
  }>;
  /** Organizations where the caller is an employee whose access has not started yet. */
  prestartOrganizationIds: string[];
  /** Value of the active-organization cookie; `null` is a missing cookie. */
  activeOrganizationCookie: string | null;
  /**
   * Bearer access tokens Auth accepts, each naming its user; any other token is
   * rejected. `null` is a token Auth gives no answer about: it is unavailable.
   */
  accessTokens: Record<string, string | null>;
  /** Tokens Auth rejects for another reason than a wrong signature, each with Auth's error. */
  rejectedTokens: Record<string, AuthError>;
  /** The access token in the caller's session cookie. */
  sessionToken: string | undefined;
  tables: InMemoryTables;
  /** A database function's answer; a promise that never settles is a call that hangs. */
  rpc: (call: RpcCall) => RpcOutcome | Promise<RpcOutcome>;
  rpcCalls: RpcCall[];
  /** The field sync refusal record's calls, apart from `rpcCalls` so each kind's fixture counts only its own writer. */
  fieldSyncVerdictCalls: RpcCall[];
  /** The refusal record's answer; an error is a record that failed. */
  fieldSyncVerdictAnswer: RpcOutcome;
  invokeFunction: (call: FunctionCall) => { error: FixtureError | null };
  functionCalls: FunctionCall[];
  /** The Auth admin deletion of a user; it runs the database's cascades and guards. */
  deleteUser: (userId: string, softly: boolean) => { error: FixtureError | null };
  deletedUserIds: string[];
  /** The paths of the files in Storage, by bucket. */
  files: Record<string, string[]>;
  /** Storage answers every call with an error. */
  storageFails: boolean;
  /** How often an action asked for the service-role client. */
  adminClientRequests: number;
  /** Table rows every read returned, summed: what a measured flow cost the database. */
  rowsRead: number;
  /** The paths and tags the actions revalidated; each renders the open page again with the action's answer. */
  revalidations: string[];
  /** Tables whose every read answers with a connection error instead of rows. */
  failingTables: Set<string>;
  /** What a table's reads answer in place of its rows; a function that throws rejects the read. */
  readAnswers: Map<string, () => Pick<Awaited<InMemoryQuery>, 'data' | 'error'>>;
  /**
   * Runs once, right before the next update or delete selects its rows, and is
   * then cleared: the concurrent change that lands between an action's read and its write.
   */
  beforeNextWrite: BeforeWrite | null;
};

export function signInAs(world: ActionWorld, role: FixtureRole | null, orgId: string = ORGANIZATION_A): void {
  world.callerId = CALLER_ID;
  world.memberships = role === null ? [] : [{ orgId, role }];
  world.prestartOrganizationIds = [];
  world.activeOrganizationCookie = role === null ? null : orgId;
}

export function tableRows(world: ActionWorld, table: string): FixtureRow[] {
  return world.tables[table] ?? [];
}

/** The service-role client: the world's tables, its database functions, edge functions and Auth admin. */
function createAdminStandIn(
  world: ActionWorld,
  database: () => {
    from: (table: string) => InMemoryQuery;
    visitsInPeriod: (args: FixtureRow) => InMemoryQuery;
  },
) {
  world.adminClientRequests += 1;
  return {
    from: (table: string) => database().from(table),
    rpc: (name: string, args: FixtureRow = {}) => {
      // A read of the visits table, selected and paged like it; no recorded call.
      if (name === 'list_planning_occurrences_in_period') return database().visitsInPeriod(args);
      const outcome = (async (): Promise<RpcOutcome> => {
        // A read function answers from the tables like a table read and is no recorded call.
        if (name === 'read_open_absences') return readOpenAbsencesInWorld(world, args);
        if (name === 'record_field_sync_verdicts') {
          world.fieldSyncVerdictCalls.push({ name, args });
          return world.fieldSyncVerdictAnswer;
        }
        world.rpcCalls.push({ name, args });
        const answer = await world.rpc({ name, args });
        return answer === UNANSWERED_RPC && LIST_FUNCTIONS.has(name) ? { data: [], error: null } : answer;
      })();
      // A paged read (readCompleteRows) asks a set-returning function for one range of its rows.
      return Object.assign(outcome, {
        order: () => outcome,
        range: async (from: number, to: number): Promise<RpcOutcome> => {
          const result = await outcome;
          return Array.isArray(result.data) ? { ...result, data: result.data.slice(from, to + 1) } : result;
        },
        // A function that returns one row, read as that row (PostgREST answers PGRST116 for any other count).
        single: async (): Promise<RpcOutcome> => {
          const result = await outcome;
          if (result.error || !Array.isArray(result.data)) return result;
          const rows: unknown[] = result.data;
          const [row, ...rest] = rows;
          return row !== undefined && rest.length === 0
            ? { ...result, data: row }
            : { data: null, error: { code: 'PGRST116', message: 'not exactly one row' } };
        },
        // An aborted request answers as PostgREST's client does: with the fetch's AbortError, never a throw.
        abortSignal: (signal: AbortSignal): Promise<RpcOutcome> =>
          Promise.race([
            outcome,
            new Promise<RpcOutcome>((resolve) => {
              const aborted = () => resolve({ data: null, error: { message: 'AbortError: aborted' } });
              if (signal.aborted) aborted();
              else signal.addEventListener('abort', aborted, { once: true });
            }),
          ]),
      });
    },
    functions: {
      invoke: async (name: string, options: { body: FixtureRow }) => {
        world.functionCalls.push({ name, body: options.body });
        return world.invokeFunction({ name, body: options.body });
      },
    },
    auth: {
      getUser: async (token: string) => {
        const userId = world.accessTokens[token];
        if (userId === null)
          return { data: { user: null }, error: new AuthApiError('unavailable', 503, undefined) };
        return userId === undefined
          ? {
              data: { user: null },
              error: world.rejectedTokens[token] ?? new AuthApiError('invalid JWT', 401, 'bad_jwt'),
            }
          : { data: { user: { id: userId, email: 'caller@example.test' } }, error: null };
      },
      admin: {
        deleteUser: async (userId: string, softly = false) => {
          world.deletedUserIds.push(userId);
          return world.deleteUser(userId, softly);
        },
      },
    },
    storage: { from: (bucket: string) => createBucketStandIn(world, bucket) },
  };
}

/** One Storage bucket as its API answers: a listing holds 100 entries, and a subfolder has no id. */
function createBucketStandIn(world: ActionWorld, bucket: string) {
  const failure = { data: null, error: { message: 'storage unavailable' } };
  return {
    list: async (folder: string) => {
      if (world.storageFails) return failure;
      const names = (world.files[bucket] ?? [])
        .filter((path) => path.startsWith(folder))
        .map((path) => path.slice(folder.length));
      const entries = new Map(
        names.map((name) => {
          const [entry = name, ...rest] = name.split('/');
          return [entry, { name: entry, id: rest.length > 0 ? null : `${folder}${entry}` }];
        }),
      );
      return { data: [...entries.values()].slice(0, 100), error: null };
    },
    remove: async (paths: string[]) => {
      if (world.storageFails) return failure;
      const files = world.files[bucket] ?? [];
      world.files[bucket] = files.filter((path) => !paths.includes(path));
      return { data: files.filter((path) => paths.includes(path)).map((name) => ({ name })), error: null };
    },
  };
}

/** The columns of a vacation request a fixture leaves out, as the table defaults them. */
const VACATION_ROW_DEFAULTS = {
  approved_days_by_year: null,
  cancellation_reason: null,
  cancelled_at: null,
  cancelled_by: null,
  comment: null,
  created_at: '2026-01-01T00:00:00.000Z',
  day_portion: 'full',
  decided_at: null,
  decided_by: null,
  decision_comment: null,
  requested_by: null,
  updated_at: '2026-01-01T00:00:00.000Z',
};

/**
 * The database function `read_open_absences`, answered from the world's tables:
 * the open vacation requests by start date, and each person who left with a
 * scheduled visit after the exit that has not started, from the day after the
 * exit. `supabase/tests/job_plan_bridge.sql` proves the function itself.
 */
function readOpenAbsencesInWorld(world: ActionWorld, args: FixtureRow): RpcOutcome {
  // The function reads these tables; a failing one fails the whole call.
  const readTables = [
    'vacation_requests',
    'employee_records',
    'planning_occurrences',
    'planning_occurrence_assignments',
  ];
  if (readTables.some((table) => world.failingTables.has(table))) {
    return { data: null, error: { code: '08006', message: 'connection failure' } };
  }
  const organizationId = args.p_organization_id;
  const today = String(args.p_today);
  const inOrganization = (table: string) =>
    tableRows(world, table).filter((row) => row.organization_id === organizationId);
  // The function returns whole rows; a fixture row names only the columns its test needs.
  const vacations = inOrganization('vacation_requests')
    .filter((row) => row.status === 'pending' || (row.status === 'approved' && String(row.end_date) >= today))
    .map((row): FixtureRow => ({ ...VACATION_ROW_DEFAULTS, ...row }))
    .toSorted((left, right) =>
      `${String(left.start_date)} ${String(left.id)}`.localeCompare(
        `${String(right.start_date)} ${String(right.id)}`,
      ),
    );
  const occurrences = new Map(inOrganization('planning_occurrences').map((row) => [row.id, row]));
  const startDateOf = (occurrence: FixtureRow) =>
    typeof occurrence.start_at === 'string'
      ? formatBerlinLocalDate(occurrence.start_at)
      : String(occurrence.start_date);
  const hasStarted = (occurrence: FixtureRow) =>
    typeof occurrence.start_at === 'string'
      ? Date.parse(occurrence.start_at) <= Date.now()
      : String(occurrence.start_date) <= today;
  const leaverWindows = inOrganization('employee_records').flatMap((record) => {
    const exitDate = record.exit_date;
    if (typeof exitDate !== 'string') return [];
    const holdsLaterVisit = inOrganization('planning_occurrence_assignments').some((assignment) => {
      const occurrence = occurrences.get(assignment.occurrence_id);
      return (
        assignment.employee_record_id === record.id &&
        occurrence?.status === 'scheduled' &&
        !hasStarted(occurrence) &&
        startDateOf(occurrence) > exitDate
      );
    });
    const from = addLocalDays(exitDate, 1);
    return holdsLaterVisit ? [{ employeeRecordId: record.id, from: from > today ? from : today }] : [];
  });
  return { data: structuredClone({ vacations, leaverWindows }), error: null };
}

/** A read the fixtures never reach; calling it fails the fixture. */
function unusedRead(name: string) {
  return (): never => {
    throw new Error(`${name} is outside this fixture`);
  };
}

/** The cached identity and organization reads, answered from the world. */
function mockCachedReads(world: ActionWorld): void {
  const asMembership = (membership: { orgId: string; role: FixtureRole; name?: string | undefined }) => ({
    ...membership,
    name: membership.name ?? 'Fixture company',
    uniqueCode: 'ABCDEF',
    joinedAt: '2026-01-01T00:00:00.000Z',
  });
  const caller = () =>
    world.callerId === null ? null : { id: world.callerId, email: 'caller@example.test' };
  const operational = () =>
    world.memberships.filter(
      ({ accessState }) =>
        getMembershipAccessMode(
          {
            hasAccessBlocker: false,
            accessLifecycle: accessState
              ? { state: accessState, scheduledState: null, scheduledFor: null }
              : null,
          },
          Date.now(),
        ) === 'operational',
    );
  mock.module('@/lib/data/cached', () => ({
    // Any tag name resolves to a string; `installActionWorld` replaces invalidation itself.
    CACHE_TAGS: new Proxy({}, { get: (_target, tag) => () => String(tag) }),
    getAuthenticatedUser: async () => caller(),
    readSessionToken: async () => ({ token: world.sessionToken, error: null }),
    getUserWithMemberships: async () => {
      const user = caller();
      return user && { user, memberships: null };
    },
    getCachedMemberships: async () =>
      operational().map(({ orgId, role, name }) => asMembership({ orgId, role, name })),
    // The caller's record in an organization where their access is operational.
    getOwnEmployeeRecordId: async (userId: string, organizationId: string) => {
      if (!operational().some(({ orgId }) => orgId === organizationId)) return null;
      const record = tableRows(world, 'employee_records').find(
        (row) => row.organization_id === organizationId && row.user_id === userId,
      );
      return typeof record?.id === 'string' ? record.id : null;
    },
    getCachedUser: async () => ({ data: { user: caller() } }),
    getCachedPrestartMemberships: async () =>
      world.prestartOrganizationIds.map((orgId) => asMembership({ orgId, role: 'employee' })),
    getCachedMemberCount: unusedRead('getCachedMemberCount'),
    getCachedOrganizationSettings: unusedRead('getCachedOrganizationSettings'),
    getCachedOrganizationBreakRule: unusedRead('getCachedOrganizationBreakRule'),
    getCachedOrganizationCalendar: unusedRead('getCachedOrganizationCalendar'),
    getCachedOrganizationUserPreferences: unusedRead('getCachedOrganizationUserPreferences'),
    // A page reads the caller's column choice; the defaults stand in.
    getOrganizationUserPreferencesForView: async () => ({
      visibleColumns: getAuftraegePreferencesFromJson(null),
      preferences: null,
    }),
    // The real read answers null without a row and throws when it fails.
    getCachedUserProfile: async (userId: string, email: string) => {
      if (world.failingTables.has('profiles')) throw new Error('profile_read_failed');
      const row = tableRows(world, 'profiles').find(({ id }) => id === userId);
      return row
        ? { id: userId, firstName: row.first_name ?? '', lastName: row.last_name ?? '', email }
        : null;
    },
  }));
}

function countRows<Result extends { data: unknown }>(world: ActionWorld, result: Result): Result {
  world.rowsRead += Array.isArray(result.data) ? result.data.length : result.data ? 1 : 0;
  return result;
}

function trackWorldRead(world: ActionWorld, table: string, query: InMemoryQuery): void {
  let withTeam = false;
  if (table === 'jobs') {
    const select = query.select.bind(query);
    query.select = (columns, options) => {
      withTeam = columns?.includes('detail_team:job_assignments(*)') ?? false;
      return select(columns, options);
    };
  }
  const read = query.then.bind(query);
  query.then = (onFulfilled, onRejected) =>
    read((result) => {
      if (world.failingTables.has(table) || (withTeam && world.failingTables.has('job_assignments')))
        return { ...result, data: null, error: { code: '08006', message: 'connection failure' } };
      const answer = world.readAnswers.get(table);
      if (answer) return { ...result, ...answer() };
      const data = result.data;
      if (withTeam && data && typeof data === 'object' && 'id' in data && 'organization_id' in data) {
        const team = tableRows(world, 'job_assignments')
          .filter((row) => row.job_id === data.id && row.organization_id === data.organization_id)
          .slice(0, ROW_PAGE_SIZE);
        world.rowsRead += team.length;
        return countRows(world, { ...result, data: structuredClone({ ...data, detail_team: team }) });
      }
      return countRows(world, { ...result, data: structuredClone(data) });
    }).then(onFulfilled, onRejected);
}

export function installActionWorld(
  tables: InMemoryTables,
  columnDefaults: Record<string, () => FixtureRow> = {},
): ActionWorld {
  const world: ActionWorld = {
    callerId: CALLER_ID,
    memberships: [],
    prestartOrganizationIds: [],
    activeOrganizationCookie: null,
    accessTokens: {},
    rejectedTokens: {},
    sessionToken: undefined,
    tables,
    rpc: () => UNANSWERED_RPC,
    rpcCalls: [],
    fieldSyncVerdictCalls: [],
    fieldSyncVerdictAnswer: { data: null, error: null },
    invokeFunction: () => ({ error: null }),
    functionCalls: [],
    deleteUser: () => ({ error: null }),
    deletedUserIds: [],
    files: {},
    storageFails: false,
    adminClientRequests: 0,
    rowsRead: 0,
    revalidations: [],
    failingTables: new Set(),
    readAnswers: new Map(),
    beforeNextWrite: null,
  };
  const beforeWrite: BeforeWrite = (table) => {
    const interleave = world.beforeNextWrite;
    world.beforeNextWrite = null;
    return interleave?.(table);
  };
  // Results are copies, as over the network: a later write must not change a row an action read earlier.
  const database = () => {
    const admin = createInMemoryAdmin(world.tables, columnDefaults, beforeWrite);
    const tracked = (table: string, query: InMemoryQuery) => {
      trackWorldRead(world, table, query);
      return query;
    };
    return {
      from: (table: string) => tracked(table, admin.from(table)),
      visitsInPeriod: (args: FixtureRow) => tracked('planning_occurrences', admin.visitsInPeriod(args)),
    };
  };
  mock.module('server-only', () => ({}));
  mock.module('next/headers', () => ({
    cookies: async () => ({
      get: (name: string) =>
        name === 'current_org_id' && world.activeOrganizationCookie !== null
          ? { name, value: world.activeOrganizationCookie }
          : undefined,
    }),
    headers: async () => ({ get: () => null }),
  }));
  mock.module('next/cache', () => ({
    updateTag: (tag: string) => void world.revalidations.push(tag),
    revalidatePath: (path: string) => void world.revalidations.push(path),
    revalidateTag: () => {},
    cacheTag: () => {},
    cacheLife: () => {},
    unstable_cache: unusedRead('unstable_cache'),
  }));
  mock.module('next/navigation', () => ({
    redirect: (path: string): never => {
      throw new Error(`redirect:${path}`);
    },
  }));
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => createAdminStandIn(world, database),
  }));
  // The caller-scoped client reads the same rows; row-level security is SQL-tested.
  mock.module('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => database() }));
  mockCachedReads(world);
  return world;
}

/**
 * The database function `list_profile_references`, answered from the world's tables:
 * each named profile and whether that person is a member of the organization asked
 * about. `supabase/tests/organization_member_reads.sql` proves the function itself.
 */
export function listProfileReferencesInWorld(world: ActionWorld, args: FixtureRow): RpcOutcome {
  const userIds = args.p_user_ids;
  if (!Array.isArray(userIds)) throw new Error('list_profile_references needs p_user_ids');
  const members = tableRows(world, 'organization_members').filter(
    (member) => member.organization_id === args.p_organization_id,
  );
  return {
    data: tableRows(world, 'profiles')
      .filter((profile) => userIds.includes(profile.id))
      .map((profile) => ({ ...profile, is_member: members.some((member) => member.user_id === profile.id) })),
    error: null,
  };
}
