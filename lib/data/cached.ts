import { readOrganizationCalendar } from '@/lib/personnel/calendar-reader';
import { cache } from 'react';
import { z } from '@/lib/zod';
import { memoizeRequestRead } from './read-request-cache';
import { unstable_cache } from 'next/cache';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getProfileAvatarUrl } from '@/lib/profile-avatar';
import type { UserProfile } from '@/lib/profile-reference';
import { isAuthError, type User } from '@supabase/supabase-js';
import { confirmCaller, type AuthenticatedUser } from '@/lib/auth/caller-confirmation';
import { AuthUnavailableError, isRejectedIdentity } from '@/lib/auth/identity-errors';
import { logReadFailure } from './read-request-cache';
import { CachedReadError, failCachedRead } from './cached-read-failure';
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

/**
 * Asks Supabase Auth who the caller is: the full check. Returns null when Auth
 * rejects the identity and throws `AuthUnavailableError` when the check could
 * not be completed. An unreachable, rate-limited or misconfigured Auth service
 * must surface as a failure, never as a login redirect for a valid user and
 * never as access.
 *
 * Use it directly where a rare change to the account itself rests on the
 * identity alone, such as a new email address. Everything else uses
 * `getAuthenticatedUser`.
 */
export async function getUserFromAuth(
  client?: Awaited<ReturnType<typeof createSupabaseServerClient>>,
): Promise<User | null> {
  const supabase = client ?? (await createSupabaseServerClient());
  let response: Awaited<ReturnType<typeof supabase.auth.getUser>>;
  try {
    response = await supabase.auth.getUser();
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

/**
 * The memberships that came with this request's confirmed identity, by user id.
 * Outside a render or GET scope every call gets its own empty map.
 */
const confirmedInRequest = memoizeRequestRead(async () => new Map<string, MembershipCandidate[]>());

/** The same rows for a Server Action, which has no request memory. They live as long as the identity object. */
const confirmedWithUser = new WeakMap<AuthenticatedUser, MembershipCandidate[]>();

/**
 * The verified caller, or null when signed out. The database confirms the
 * caller and their memberships in one call (`confirmCaller`); whenever it does
 * not, Supabase Auth decides (`getUserFromAuth`).
 *
 * This MUST be one of the two, never getSession(): server actions use the
 * returned user ID with the admin client (which bypasses RLS). It is no proof
 * of current organization permission. Callers must also enforce current
 * membership and lifecycle access.
 *
 * Deduplicates in a React render or an explicit GET read-request scope.
 */
export const getAuthenticatedUser = memoizeRequestRead(async (): Promise<AuthenticatedUser | null> => {
  const supabase = await createSupabaseServerClient();
  const caller = await confirmCaller(supabase, readMembershipRows);
  if (caller.outcome === 'confirmed') {
    (await confirmedInRequest()).set(caller.user.id, caller.memberships);
    confirmedWithUser.set(caller.user, caller.memberships);
    return caller.user;
  }
  const user = await getUserFromAuth(supabase);
  // The function is stricter only for callers this app never creates, so this means the two drifted apart.
  if (user && caller.outcome === 'unconfirmed')
    logReadFailure('Auth accepts a caller confirm_caller does not', { code: 'not_confirmed' });
  return user;
});

/**
 * Page-rendering shape of the same verified identity. It delegates to
 * getAuthenticatedUser so a render that also runs Server-Action readers pays
 * one round trip, not two.
 */
export async function getCachedUser(): Promise<{ data: { user: AuthenticatedUser | null } }> {
  return { data: { user: await getAuthenticatedUser() } };
}

/**
 * Membership facts must be fresh on each request. A stale candidate list can
 * overwrite a newly selected organization or retain revoked role/access facts.
 * Share the read only within a GET scope or React render.
 */
type MembershipCandidate = UserOrg & {
  employeeRecordId: string | null;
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

/** The rows of the membership read below or of `confirm_caller`. Throws when a row is not the user's own. */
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
      organizations (id, name, unique_code,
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

/** Memberships with operational access: those confirmed with this request's identity, otherwise a fresh read. */
const loadOperationalMemberships = memoizeRequestRead(
  async (userId: string): Promise<MembershipCandidate[]> =>
    operationalOnly((await confirmedInRequest()).get(userId) ?? (await loadMembershipCandidates(userId))),
);

function operationalOnly(candidates: MembershipCandidate[]): MembershipCandidate[] {
  const now = Date.now();
  return candidates.filter((membership) => getMembershipAccessMode(membership, now) === 'operational');
}

const loadOperationalOrganizations = memoizeRequestRead(
  async (userId: string): Promise<UserOrg[]> => (await loadOperationalMemberships(userId)).map(toUserOrg),
);

/**
 * The person's current memberships with operational access. A Server Action has
 * no request memory, so one that just called `getAuthenticatedUser` passes its
 * result as `caller` and gets the rows confirmed in that same call.
 */
export async function getCachedMemberships(userId: string, caller?: AuthenticatedUser): Promise<UserOrg[]> {
  const confirmed = caller?.id === userId ? confirmedWithUser.get(caller) : undefined;
  return confirmed ? operationalOnly(confirmed).map(toUserOrg) : loadOperationalOrganizations(userId);
}

/**
 * The caller's employee record in an organization where their access is
 * operational, from the same membership read; null without one. A removed
 * member has no membership and a leaver no operational access, so neither
 * names a record (docs/technical/security.md, "Revocation boundaries").
 */
export async function getOwnEmployeeRecordId(userId: string, organizationId: string): Promise<string | null> {
  const memberships = await loadOperationalMemberships(userId);
  return memberships.find((membership) => membership.orgId === organizationId)?.employeeRecordId ?? null;
}

/** Always a fresh read: `confirm_caller` returns no organization where the person's access has not begun. */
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
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', oid);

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
