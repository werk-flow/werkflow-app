import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, type CompleteRead } from '@/lib/supabase/query-batches';
import type { Database } from '@werkflow/database-types';

import type { PersonnelAccessTransitionKind, PersonnelEmploymentTransitionKind } from './lifecycle';
import type { PersonnelDocumentWithReleases } from './lifecycle-rows';
import { allowedAccessSteps, allowedEmploymentSteps, OPEN_REQUIREMENT_STATES } from './lifecycle-steps';

// The reads behind the lifecycle view and its steps: the view offers the steps
// that fit, and the transition actions refuse any other step before the database call.

type Tables = Database['public']['Tables'];
type AccessLifecycleRow = Tables['personnel_access_lifecycles']['Row'];
type EmploymentLifecycleRow = Tables['personnel_employment_lifecycles']['Row'];

type ReadResult<Row> = { data: Row | null; error: { code?: string } | null };

/** Whether the person is a member, and whether they deleted their login. */
type LoginState = { isMember: boolean; loginDeleted: boolean };

export type PersonnelLifecycleSteps = {
  access: PersonnelAccessTransitionKind[];
  employment: PersonnelEmploymentTransitionKind[];
};

/** The person's record as the steps read it: the login and the entry and exit dates. */
type StepRecord = {
  admin: AdminClient;
  organizationId: string;
  userId: string | null;
  entryDate: string | null;
  exitDate: string | null;
};

export async function readAccessLifecycle(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
): Promise<ReadResult<AccessLifecycleRow>> {
  return admin
    .from('personnel_access_lifecycles')
    .select('*')
    .eq('employee_record_id', employeeRecordId)
    .eq('organization_id', organizationId)
    .maybeSingle();
}

export async function readEmploymentLifecycle(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
): Promise<ReadResult<EmploymentLifecycleRow>> {
  return admin
    .from('personnel_employment_lifecycles')
    .select('*')
    .eq('employee_record_id', employeeRecordId)
    .eq('organization_id', organizationId)
    .maybeSingle();
}

/** The person's onboarding plans, the newest first. */
export function readOnboardingPlans(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
): CompleteRead<Tables['personnel_onboarding_plans']['Row']> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('personnel_onboarding_plans')
        .select('*')
        .eq('employee_record_id', employeeRecordId)
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

/** Every item of the person's onboarding plans. A template limits a plan to 50 items, and nothing limits the plans. */
export function readOnboardingRequirements(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
): CompleteRead<Tables['personnel_onboarding_requirements']['Row']> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('personnel_onboarding_requirements')
        .select('*')
        .eq('employee_record_id', employeeRecordId)
        .eq('organization_id', organizationId)
        .order('sort_order')
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

/** The person's open onboarding items, the earliest due date first. */
export function readOpenRequirements(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
): CompleteRead<Tables['personnel_onboarding_requirements']['Row']> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('personnel_onboarding_requirements')
        .select('*')
        .eq('employee_record_id', employeeRecordId)
        .eq('organization_id', organizationId)
        .in('state', OPEN_REQUIREMENT_STATES)
        .order('due_date', { ascending: true, nullsFirst: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

/** The person's documents, the last changed first; the protected classes only for an Admin. */
export function readPersonnelDocuments(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
  { protectedClasses }: { protectedClasses: boolean },
): CompleteRead<PersonnelDocumentWithReleases> {
  return readCompleteRows((from, to) => {
    const documents = admin
      .from('personnel_documents')
      .select(
        '*, documents!inner(id, display_name, current_version_number, deleted_at), personnel_document_releases(document_version_number, revoked_at)',
      )
      .eq('employee_record_id', employeeRecordId)
      .eq('organization_id', organizationId);
    const authorized = protectedClasses ? documents : documents.eq('access_class', 'personnel_standard');
    return authorized.order('updated_at', { ascending: false }).order('id').range(from, to);
  }, LIST_ROW_CAP);
}

/** The person's documents that have a release, each with its releases. */
export function readReleasedPersonnelDocuments(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
): CompleteRead<PersonnelDocumentWithReleases> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('personnel_documents')
        .select(
          '*, documents!inner(id, display_name, current_version_number, deleted_at), personnel_document_releases!inner(document_version_number, revoked_at)',
        )
        .eq('employee_record_id', employeeRecordId)
        .eq('organization_id', organizationId)
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

/** The person's membership in the organization and their login; a record without a login has neither. */
export async function readLoginState(
  admin: AdminClient,
  organizationId: string,
  userId: string | null,
): Promise<{ data: LoginState; error: null } | { data: null; error: { code?: string } }> {
  if (!userId) return { data: { isMember: false, loginDeleted: false }, error: null };
  const [membership, profile] = await Promise.all([
    admin
      .from('organization_members')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('user_id', userId)
      .maybeSingle(),
    admin.from('profiles').select('login_deleted_at').eq('id', userId).maybeSingle(),
  ]);
  const error = membership.error ?? profile.error;
  if (error) return { data: null, error };
  return {
    data: {
      isMember: membership.data !== null,
      loginDeleted: (profile.data?.login_deleted_at ?? null) !== null,
    },
    error: null,
  };
}

const toScheduled = <State extends string>(
  row: { state: State; scheduled_state: State | null; scheduled_for: string | null } | null,
) =>
  row ? { state: row.state, scheduledState: row.scheduled_state, scheduledFor: row.scheduled_for } : null;

/** The access and employment steps that fit the person's lifecycle rows now. */
export function lifecycleSteps(input: {
  access: AccessLifecycleRow | null;
  employment: EmploymentLifecycleRow | null;
  login: LoginState;
  hasAccessBlocker: boolean;
  entryDate: string | null;
  exitDate: string | null;
}): PersonnelLifecycleSteps {
  return {
    access: allowedAccessSteps({
      lifecycle: toScheduled(input.access),
      ...input.login,
      hasAccessBlocker: input.hasAccessBlocker,
      now: Date.now(),
    }),
    employment: allowedEmploymentSteps({
      lifecycle: toScheduled(input.employment),
      entryDate: input.entryDate,
      exitDate: input.exitDate,
      today: getBusinessTodayIso(),
    }),
  };
}

/**
 * Whether the organization already recorded this operation. A retry of a
 * recorded transition goes straight to the database function, which answers
 * with the stored result or refuses a changed request (`operation_id_conflict`);
 * the state has moved on since, so the step checks would wrongly refuse it.
 */
async function readRecordedOperation(
  admin: AdminClient,
  organizationId: string,
  operationId: string,
): Promise<ReadResult<{ operation_id: string }>> {
  return admin
    .from('personnel_lifecycle_operations')
    .select('operation_id')
    .eq('organization_id', organizationId)
    .eq('operation_id', operationId)
    .maybeSingle();
}

const loadFailed: ActionFailure = { success: false, error: 'load_failed' };
const staleVersion: ActionFailure = { success: false, error: 'stale_version' };
const notAllowed: ActionFailure = { success: false, error: 'transition_not_allowed' };

/**
 * Refuses a new access step that does not fit the person's access at the
 * version the caller saw. The database function locks the lifecycle and
 * checks that version again, so the state read here is the one it changes.
 * A recorded operation passes to the function's replay check.
 */
export async function refuseUnfitAccessStep(
  record: StepRecord,
  request: {
    employeeRecordId: string;
    expectedVersion: number;
    transitionKind: PersonnelAccessTransitionKind;
    operationId: string;
  },
): Promise<ActionFailure | null> {
  const { admin, organizationId } = record;
  const [recorded, lifecycle, login, blocker] = await Promise.all([
    loggedRead(
      'refuseUnfitAccessStep: operation read failed',
      readRecordedOperation(admin, organizationId, request.operationId),
    ),
    loggedRead(
      'refuseUnfitAccessStep: access lifecycle read failed',
      readAccessLifecycle(admin, organizationId, request.employeeRecordId),
    ),
    loggedRead(
      'refuseUnfitAccessStep: login read failed',
      readLoginState(admin, organizationId, record.userId),
    ),
    loggedRead(
      'refuseUnfitAccessStep: access blocker read failed',
      admin
        .from('personnel_onboarding_requirements')
        .select('id')
        .eq('organization_id', organizationId)
        .eq('employee_record_id', request.employeeRecordId)
        .eq('blocks_access', true)
        .in('state', OPEN_REQUIREMENT_STATES)
        .limit(1),
    ),
  ]);
  if (recorded.error || lifecycle.error || login.error || blocker.error) return loadFailed;
  if (recorded.data) return null;
  if ((lifecycle.data?.version ?? 0) !== request.expectedVersion) return staleVersion;
  const steps = allowedAccessSteps({
    lifecycle: toScheduled(lifecycle.data),
    ...login.data,
    hasAccessBlocker: (blocker.data ?? []).length > 0,
    now: Date.now(),
  });
  return steps.includes(request.transitionKind) ? null : notAllowed;
}

/**
 * Refuses a new employment step that does not fit the person's employment at
 * the version the caller saw. A recorded operation passes to the function's
 * replay check.
 */
export async function refuseUnfitEmploymentStep(
  record: StepRecord,
  request: {
    employeeRecordId: string;
    expectedVersion: number;
    transitionKind: PersonnelEmploymentTransitionKind;
    operationId: string;
  },
): Promise<ActionFailure | null> {
  const [recorded, lifecycle] = await Promise.all([
    loggedRead(
      'refuseUnfitEmploymentStep: operation read failed',
      readRecordedOperation(record.admin, record.organizationId, request.operationId),
    ),
    loggedRead(
      'refuseUnfitEmploymentStep: employment lifecycle read failed',
      readEmploymentLifecycle(record.admin, record.organizationId, request.employeeRecordId),
    ),
  ]);
  if (recorded.error || lifecycle.error) return loadFailed;
  if (recorded.data) return null;
  if ((lifecycle.data?.version ?? 0) !== request.expectedVersion) return staleVersion;
  const steps = allowedEmploymentSteps({
    lifecycle: toScheduled(lifecycle.data),
    entryDate: record.entryDate,
    exitDate: record.exitDate,
    today: getBusinessTodayIso(),
  });
  return steps.includes(request.transitionKind) ? null : notAllowed;
}
