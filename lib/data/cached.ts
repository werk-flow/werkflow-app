import { readOrganizationCalendar } from '@/lib/personnel/calendar-reader';
import { cache } from 'react';
import { z } from '@/lib/zod';
import { memoizeRequestRead } from './read-request-cache';
import { unstable_cache } from 'next/cache';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getProfileAvatarUrl } from '@/lib/profile-avatar';
import type { UserProfile } from '@/lib/profile-reference';
import { isAuthError, isAuthSessionMissingError, type AuthError, type User } from '@supabase/supabase-js';
import { AuthUnavailableError, isRejectedIdentity } from '@/lib/auth/identity-errors';
import { logReadFailure } from './read-request-cache';
import { CachedReadError, failCachedRead } from './cached-read-failure';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { UserOrg } from '@/lib/org/types';
import { Constants, type Database, type Json } from '@werkflow/database-types';
import { getAuftraegePreferencesFromJson, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import {
  breakStepOf,
  normalizeTimeTrackingSettings,
  parseBreakPolicyHistory,
  type OrganizationBreakRule,
  type OrganizationTimeTrackingSettings,
} from '@/lib/time-tracking/settings';
import { toStandbyRuleVersions, type StandbyRuleVersion } from '@/lib/time-tracking/standby-rule';
import { type OrganizationHolidayCalendar } from '@/lib/personnel/targets';
import { getMembershipAccessMode } from '@/lib/personnel/lifecycle';

// Tag helpers for cache invalidation in server actions
export const CACHE_TAGS = {
  profile: (userId: string) => `profile-${userId}`,
  memberCount: (orgId: string) => `member-count-${orgId}`,
  organizationSettings: (orgId: string) => `organization-settings-${orgId}`,
  organizationUserPreferences: (orgId: string, userId: string) =>
    `organization-user-preferences-${orgId}-${userId}`,
  organizationCalendar: (orgId: string) => `organization-calendar-${orgId}`,
  workTemplates: (orgId: string) => `work-templates-${orgId}`,
} as const;

const REVALIDATE_SECONDS = 300; // 5 minutes safety net

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** The stored session's access token, refreshed when it has expired; no token when the session cannot be refreshed. */
export async function readSessionToken(
  supabase: ServerClient,
): Promise<{ token: string | undefined; error: AuthError | null }> {
  try {
    const { data, error } = await supabase.auth.getSession();
    return { token: data.session?.access_token, error };
  } catch (error) {
    // auth-js throws this for an expired session without a refresh token.
    if (isAuthSessionMissingError(error)) return { token: undefined, error: null };
    throw error;
  }
}

/**
 * Validates the JWT against Supabase Auth servers and returns the
 * authenticated User, null when Auth rejects the identity, and throws
 * `AuthUnavailableError` when the check could not be completed. An
 * unreachable, rate-limited or misconfigured Auth service must surface as a
 * failure, never as a login redirect for a valid user and never as access.
 *
 * This MUST use getUser() (network roundtrip) rather than getSession()
 * because server actions use the returned user ID with the admin client
 * (which bypasses RLS). The token of getSession() is only sent on, never
 * trusted. This is not proof of current organization permission or immediate
 * session revocation: issued JWTs can survive sign-out until expiry. Callers
 * must also enforce current membership and lifecycle access.
 *
 * `beside` starts a read with the same token at the same time. Its result means
 * nothing until this function has returned the user.
 */
async function verifyUser(
  supabase: ServerClient,
  beside?: (token: string) => Promise<void>,
): Promise<User | null> {
  let response: Awaited<ReturnType<typeof supabase.auth.getUser>>;
  try {
    const { token, error } = await readSessionToken(supabase);
    if (error) response = { data: { user: null }, error };
    // getUser() clears what is left of a session without a usable token.
    else if (!token) response = await supabase.auth.getUser();
    // Without its argument, getUser() holds the client's lock until Auth
    // answers, and the read beside it would wait.
    else [response] = await Promise.all([supabase.auth.getUser(token), beside?.(token)]);
  } catch (error) {
    // Only name and status leave this scope: a thrown failure can carry the request.
    logReadFailure('Auth identity check threw', {
      name: error instanceof Error ? error.name : typeof error,
      status: isAuthError(error) ? error.status : undefined,
    });
    throw new AuthUnavailableError();
  }
  const {
    data: { user },
    error,
  } = response;
  if (error) {
    if (isRejectedIdentity(error)) return null;
    logReadFailure('Auth identity check failed', {
      name: error.name,
      status: error.status,
      code: error.code,
    });
    throw new AuthUnavailableError();
  }
  return user;
}

export type VerifiedCaller = {
  user: User;
  /** The memberships that came with the check; null when nobody asked for them or they were dropped. */
  memberships: CallerMemberships | null;
};

/** The one identity check of a render or GET scope, whichever function below starts it. A Server Action gets a new object per call. */
const requestMemory = memoizeRequestRead(
  async (): Promise<{ check: Promise<VerifiedCaller | null> | null }> => ({ check: null }),
);

/** The verified caller, or null when signed out (`verifyUser`). Deduplicates in a React render or a GET read-request scope. */
export async function getAuthenticatedUser(): Promise<User | null> {
  const memory = await requestMemory();
  memory.check ??= createSupabaseServerClient()
    .then((supabase) => verifyUser(supabase))
    .then((user) => user && { user, memberships: null });
  return (await memory.check)?.user ?? null;
}

/**
 * `getAuthenticatedUser` for whoever reads the caller's memberships next: both
 * are asked for at the same time. A Server Action passes the result to
 * `getCachedMemberships`.
 */
export async function getUserWithMemberships(): Promise<VerifiedCaller | null> {
  const memory = await requestMemory();
  memory.check ??= verifyUserWithMemberships();
  return memory.check;
}

async function verifyUserWithMemberships(): Promise<VerifiedCaller | null> {
  const supabase = await createSupabaseServerClient();
  const answer: { memberships: CallerMemberships | null; failure: unknown } = {
    memberships: null,
    failure: null,
  };
  const user = await verifyUser(supabase, async (token) => {
    try {
      const { data, error } = await supabase
        .rpc('get_caller_memberships')
        .setHeader('Authorization', `Bearer ${token}`);
      if (error) throw error;
      answer.memberships = parseCallerMemberships(data);
    } catch (error) {
      answer.failure = error;
    }
  });
  // A refused caller's token fails both questions; that is no failure to report.
  if (!user) return null;
  const { memberships, failure } = answer;
  if (memberships?.userId === user.id) return { user, memberships };
  // The memberships are read again after the check (loadMembershipCandidates).
  logReadFailure('Caller memberships dropped', memberships ? { code: 'other_user' } : failure);
  return { user, memberships: null };
}

/**
 * Page-rendering shape of the same verified identity. It delegates to
 * getUserWithMemberships so a render that also runs Server-Action readers pays
 * one Auth round trip, not two.
 */
export async function getCachedUser(): Promise<{ data: { user: User | null } }> {
  return { data: { user: (await getUserWithMemberships())?.user ?? null } };
}

/**
 * Membership facts must be fresh on each request. A stale candidate list can
 * overwrite a newly selected organization or retain revoked role/access facts.
 * Share the read only within a GET scope or React render.
 */
type MembershipCandidate = UserOrg & {
  employeeRecordId: string | null;
  /** WerkFlow released the automations to the organization, and the person does its office work. */
  hasAutomations: boolean;
  hasAccessBlocker: boolean;
  accessLifecycle: {
    state: Database['public']['Enums']['personnel_access_state'];
    scheduledState: Database['public']['Enums']['personnel_access_state'] | null;
    scheduledFor: string | null;
  } | null;
};

const membershipRowsSchema = z.array(
  z.object({
    organization_id: z.string(),
    role: z.enum(Constants.public.Enums.org_role),
    joined_at: z.string(),
    organizations: z
      .object({
        id: z.string(),
        name: z.string(),
        unique_code: z.string(),
        automation_releases: z.object({ organization_id: z.string() }).nullish(),
        employee_records: z
          .array(
            z.object({
              id: z.string(),
              user_id: z.string(),
              personnel_access_lifecycles: z
                .array(
                  z.object({
                    state: z.enum(Constants.public.Enums.personnel_access_state),
                    scheduled_state: z.enum(Constants.public.Enums.personnel_access_state).nullable(),
                    scheduled_for: z.string().nullable(),
                  }),
                )
                .max(1),
              personnel_onboarding_requirements: z.array(z.object({ id: z.string() })),
            }),
          )
          .max(1),
      })
      .nullable(),
  }),
);

/** The rows of either membership read. Throws when a row is not the user's own. */
function readMembershipRows(userId: string, rows: unknown): MembershipCandidate[] {
  const memberships = membershipRowsSchema.parse(rows);
  return memberships.flatMap((membership) => {
    const organization = membership.organizations;
    if (!organization) return [];
    const employee = organization.employee_records[0];
    if (organization.id !== membership.organization_id || (employee && employee.user_id !== userId)) {
      throw new Error('Membership response crossed its requested scope');
    }
    const lifecycle = employee?.personnel_access_lifecycles[0];
    return [
      {
        orgId: organization.id,
        name: organization.name,
        uniqueCode: organization.unique_code,
        role: membership.role,
        joinedAt: membership.joined_at,
        employeeRecordId: employee?.id ?? null,
        hasAutomations: canDoOfficeWork(membership.role) && Boolean(organization.automation_releases),
        hasAccessBlocker: (employee?.personnel_onboarding_requirements.length ?? 0) > 0,
        accessLifecycle: lifecycle
          ? {
              state: lifecycle.state,
              scheduledState: lifecycle.scheduled_state,
              scheduledFor: lifecycle.scheduled_for,
            }
          : null,
      },
    ];
  });
}

type CallerMemberships = { userId: string; candidates: MembershipCandidate[] };

const callerMembershipsSchema = z.object({ user_id: z.string(), memberships: z.array(z.unknown()) });

/** The answer of `get_caller_memberships`: the memberships of whoever the token names, still unverified. */
function parseCallerMemberships(answer: unknown): CallerMemberships {
  const { user_id: userId, memberships } = callerMembershipsSchema.parse(answer);
  const candidates = readMembershipRows(userId, memberships);
  if (new Set(candidates.map(({ orgId }) => orgId)).size !== memberships.length) {
    throw new Error('Caller memberships need one organization per row');
  }
  return { userId, candidates };
}

const loadMembershipCandidates = memoizeRequestRead(
  async (userId: string): Promise<MembershipCandidate[]> => {
    const admin = createSupabaseAdminClient();
    // One current database snapshot, with composite foreign keys keeping each
    // lifecycle/blocker attached to the employee in this organization.
    const { data, error } = await admin
      // tenant-scope: cross-organization-by-design — the signed-in user's own memberships in every organization, checked against the requested scope below
      .from('organization_members')
      .select(
        `
      organization_id, role, joined_at,
      organizations (id, name, unique_code, automation_releases (organization_id),
        employee_records (id, user_id,
          personnel_access_lifecycles!personnel_access_lifecycles_employee_org_fkey (state, scheduled_state, scheduled_for),
          personnel_onboarding_requirements!personnel_onboarding_requirements_employee_org_fkey (id)
        )
      )
    `,
      )
      .eq('user_id', userId)
      .eq('organizations.employee_records.user_id', userId)
      .eq('organizations.employee_records.personnel_onboarding_requirements.blocks_access', true)
      .not(
        'organizations.employee_records.personnel_onboarding_requirements.state',
        'in',
        '(fulfilled,waived,cancelled)',
      )
      // The order of get_caller_memberships: without a chosen organization, the first one counts.
      .order('joined_at')
      .order('organization_id')
      // Only blocker existence matters; fetching its full history is unnecessary.
      .limit(1, { referencedTable: 'organizations.employee_records.personnel_onboarding_requirements' });
    if (error) throw error;
    return readMembershipRows(userId, data);
  },
);

function toUserOrg(membership: MembershipCandidate): UserOrg {
  return {
    orgId: membership.orgId,
    name: membership.name,
    uniqueCode: membership.uniqueCode,
    role: membership.role,
    joinedAt: membership.joinedAt,
  };
}

/** Those that came with this request's identity check, otherwise a fresh read. Access counts at the time of the call. */
async function readOperationalMemberships(
  userId: string,
  caller?: VerifiedCaller,
): Promise<MembershipCandidate[]> {
  const known = (caller ?? (await (await requestMemory()).check))?.memberships;
  const candidates = known?.userId === userId ? known.candidates : await loadMembershipCandidates(userId);
  const now = Date.now();
  return candidates.filter((membership) => getMembershipAccessMode(membership, now) === 'operational');
}

const loadOperationalOrganizations = memoizeRequestRead(
  async (userId: string): Promise<UserOrg[]> => (await readOperationalMemberships(userId)).map(toUserOrg),
);

/**
 * The person's current memberships with operational access. A Server Action
 * passes the result of `getUserWithMemberships` as `caller`.
 */
export async function getCachedMemberships(userId: string, caller?: VerifiedCaller): Promise<UserOrg[]> {
  if (!caller) return loadOperationalOrganizations(userId);
  return (await readOperationalMemberships(userId, caller)).map(toUserOrg);
}

/**
 * The caller's employee record in an organization where their access is
 * operational, from the same membership read; null without one. A removed
 * member has no membership and a leaver no operational access, so neither
 * names a record (docs/technical/security.md, "Revocation boundaries").
 */
export async function getOwnEmployeeRecordId(userId: string, organizationId: string): Promise<string | null> {
  const memberships = await readOperationalMemberships(userId);
  return memberships.find((membership) => membership.orgId === organizationId)?.employeeRecordId ?? null;
}

/**
 * The organizations whose „Automationen“ the person's office sidebar shows, from the same membership read, so the
 * layout asks the database nothing more. The page and every action check the release themselves.
 */
export async function getAutomationOrganizationIds(userId: string): Promise<string[]> {
  const memberships = await readOperationalMemberships(userId);
  return memberships.filter(({ hasAutomations }) => hasAutomations).map(({ orgId }) => orgId);
}

/** Always a fresh read: `get_caller_memberships` returns no organization where the person's access has not begun. */
export const getCachedPrestartMemberships = memoizeRequestRead(async (userId: string): Promise<UserOrg[]> => {
  const candidates = await loadMembershipCandidates(userId);
  const now = Date.now();
  return candidates
    .filter((membership) => getMembershipAccessMode(membership, now) === 'prestart')
    .map(toUserOrg);
});

/**
 * Cross-request cached member count. A failed read throws `CachedReadError`;
 * a consumer that can render without the number catches it per request.
 */
export const getCachedMemberCount = cache(async (orgId: string): Promise<number> => {
  const fetchMemberCount = unstable_cache(
    async (oid: string): Promise<number> => {
      const admin = createSupabaseAdminClient();

      const { count, error } = await admin
        .from('organization_members')
        .select('user_id', { count: 'exact' })
        .eq('organization_id', oid)
        .limit(1);

      if (error || count === null) failCachedRead('member_count_read_failed', error);

      return count;
    },
    [`member-count-${orgId}`],
    { tags: [CACHE_TAGS.memberCount(orgId)], revalidate: REVALIDATE_SECONDS },
  );

  return fetchMemberCount(orgId);
});

/**
 * The organization's stored break rule. Only a missing settings row means the
 * defaults; a failed read throws `CachedReadError`. The time-tracking settings
 * page reads it alone, so a failed standby-rule read leaves the break rule on
 * screen and fails only the standby card.
 */
export const getCachedOrganizationBreakRule = cache(async (orgId: string): Promise<OrganizationBreakRule> => {
  const fetchBreakRule = unstable_cache(
    async (oid: string): Promise<OrganizationBreakRule> => {
      const { data, error } = await createSupabaseAdminClient()
        .from('organization_settings')
        .select(
          'organization_id, break_mode, auto_break_threshold_minutes, auto_break_duration_minutes, auto_break_second_threshold_minutes, auto_break_second_duration_minutes, break_policy_history',
        )
        .eq('organization_id', oid)
        .maybeSingle();

      if (error) failCachedRead('organization_settings_read_failed', error);
      // Only an organization created before the settings existed has no row: the defaults, one step.
      if (!data) return normalizeTimeTrackingSettings({ organizationId: oid, breakPolicyHistory: [] });

      return normalizeTimeTrackingSettings({
        organizationId: data.organization_id,
        breakMode: data.break_mode,
        autoBreakThresholdMinutes: data.auto_break_threshold_minutes,
        autoBreakDurationMinutes: data.auto_break_duration_minutes,
        secondStep: breakStepOf(
          data.auto_break_second_threshold_minutes,
          data.auto_break_second_duration_minutes,
        ),
        breakPolicyHistory: parseBreakPolicyHistory(data.break_policy_history),
      });
    },
    // The key names the value's shape: the break rule alone, with its second step.
    [`organization-break-rule-${orgId}`],
    { tags: [CACHE_TAGS.organizationSettings(orgId)], revalidate: REVALIDATE_SECONDS },
  );

  return fetchBreakRule(orgId);
});

/** Every switch of the organization's standby rule; a failed read throws `CachedReadError`. */
const getCachedStandbyRules = cache(async (orgId: string): Promise<StandbyRuleVersion[]> => {
  const fetchStandbyRules = unstable_cache(
    async (oid: string): Promise<StandbyRuleVersion[]> => {
      const { data, error } = await createSupabaseAdminClient()
        .from('standby_working_time_rules')
        .select('effective_from, counts_as_working_time, recorded_at, carried_over')
        .eq('organization_id', oid)
        .order('effective_from')
        .order('recorded_at')
        .order('id');

      if (error) failCachedRead('organization_settings_read_failed', error);
      return toStandbyRuleVersions(data);
    },
    [`organization-standby-rules-${orgId}`],
    { tags: [CACHE_TAGS.organizationSettings(orgId)], revalidate: REVALIDATE_SECONDS },
  );

  return fetchStandbyRules(orgId);
});

/**
 * Break and standby rules of the organization. Only a missing settings row
 * means the break defaults, and no standby rule row the standby default. A
 * failed read of either throws `CachedReadError`, so no time computation runs
 * on rules the organization may not have.
 */
export const getCachedOrganizationSettings = cache(
  async (orgId: string): Promise<OrganizationTimeTrackingSettings> => {
    const [breakRule, standbyRules] = await Promise.all([
      getCachedOrganizationBreakRule(orgId),
      getCachedStandbyRules(orgId),
    ]);
    return { ...breakRule, standbyRules };
  },
);

/**
 * Cross-request cached holiday/closure context (P1-04): the selected holiday
 * region with its effective-from history plus the organization's closure days.
 * Tagged with both the settings tag (region lives on organization_settings)
 * and its own calendar tag (closure-day mutations). A failed read throws
 * `CachedReadError`; it never claims there are no closure days.
 */
export const getCachedOrganizationCalendar = cache(
  async (orgId: string): Promise<OrganizationHolidayCalendar> => {
    const fetchCalendar = unstable_cache(
      async (oid: string): Promise<OrganizationHolidayCalendar> => {
        try {
          return await readOrganizationCalendar(oid);
        } catch (error) {
          return failCachedRead('organization_calendar_read_failed', error);
        }
      },
      [`organization-calendar-${orgId}`],
      {
        tags: [CACHE_TAGS.organizationSettings(orgId), CACHE_TAGS.organizationCalendar(orgId)],
        revalidate: REVALIDATE_SECONDS,
      },
    );

    return fetchCalendar(orgId);
  },
);

type OrganizationUserPreferences = {
  visibleColumns: AuftraegeColumnId[];
  preferences: Json | null;
};

/**
 * The caller's column and view preferences. A missing row means the defaults;
 * a failed read throws `CachedReadError`, so an editor never offers the
 * defaults as the saved choice.
 */
export const getCachedOrganizationUserPreferences = cache(
  async (orgId: string, userId: string): Promise<OrganizationUserPreferences> => {
    const fetchPreferences = unstable_cache(
      async (oid: string, uid: string): Promise<OrganizationUserPreferences> => {
        const admin = createSupabaseAdminClient();

        const { data, error } = await admin
          .from('organization_user_preferences')
          .select('preferences')
          .eq('organization_id', oid)
          .eq('user_id', uid)
          .maybeSingle();

        if (error) failCachedRead('organization_user_preferences_read_failed', error);

        return {
          visibleColumns: getAuftraegePreferencesFromJson(data?.preferences ?? null),
          preferences: data?.preferences ?? null,
        };
      },
      [`organization-user-preferences-${orgId}-${userId}`],
      {
        tags: [CACHE_TAGS.organizationUserPreferences(orgId, userId)],
        revalidate: REVALIDATE_SECONDS,
      },
    );

    return fetchPreferences(orgId, userId);
  },
);

/**
 * Read-only views show the default columns for this one request when the
 * preference read failed: the column choice changes no data, and nothing is
 * cached, so the next render reads the saved choice again. The editor uses
 * `getCachedOrganizationUserPreferences` and shows the failure instead.
 */
export async function getOrganizationUserPreferencesForView(
  orgId: string,
  userId: string,
): Promise<OrganizationUserPreferences> {
  try {
    return await getCachedOrganizationUserPreferences(orgId, userId);
  } catch (error) {
    if (!(error instanceof CachedReadError)) throw error;
    return { visibleColumns: getAuftraegePreferencesFromJson(null), preferences: null };
  }
}

/**
 * Cross-request cached user profile. Email is passed in since it comes from
 * auth.users. A missing row is `null`; a failed read throws `CachedReadError`.
 */
export const getCachedUserProfile = cache(
  async (userId: string, email: string): Promise<UserProfile | null> => {
    const fetchProfile = unstable_cache(
      async (uid: string, em: string): Promise<UserProfile | null> => {
        const admin = createSupabaseAdminClient();

        const { data, error } = await admin
          .from('profiles')
          .select('id, first_name, last_name, avatar_path')
          .eq('id', uid)
          .maybeSingle();

        if (error) failCachedRead('profile_read_failed', error);
        if (!data) return null;

        return {
          id: data.id,
          firstName: data.first_name ?? '',
          lastName: data.last_name ?? '',
          email: em,
          avatarPath: data.avatar_path,
          avatarUrl: getProfileAvatarUrl(data.avatar_path),
        };
      },
      [`profile-${userId}`],
      { tags: [CACHE_TAGS.profile(userId)], revalidate: REVALIDATE_SECONDS },
    );

    return fetchProfile(userId, email);
  },
);
