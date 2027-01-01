import type { Tables } from '@werkflow/database-types';
import { getMembershipAccessMode } from '@/lib/personnel/lifecycle';
import type { AdminClient } from '@/lib/supabase/admin';
import {
  LIST_ROW_CAP,
  readCompleteRows,
  readInBatches,
  type CompleteRead,
} from '@/lib/supabase/query-batches';

type EmployeeWithAccess = Pick<
  Tables<'employee_records'>,
  'id' | 'user_id' | 'first_name' | 'last_name' | 'exit_date'
> & {
  personnel_access_lifecycles: Pick<
    Tables<'personnel_access_lifecycles'>,
    'state' | 'scheduled_state' | 'scheduled_for'
  >[];
  personnel_onboarding_requirements: Pick<Tables<'personnel_onboarding_requirements'>, 'id'>[];
};

/** Read the lifecycle and at most one open blocker for each requested person. */
export function readEmployeeRecordsWithAccess(
  admin: AdminClient,
  organizationId: string,
  userIds?: readonly string[],
): CompleteRead<EmployeeWithAccess> {
  const query = () =>
    admin
      .from('employee_records')
      .select(
        `id, user_id, first_name, last_name, exit_date,
          personnel_access_lifecycles!personnel_access_lifecycles_employee_org_fkey (state, scheduled_state, scheduled_for),
          personnel_onboarding_requirements!personnel_onboarding_requirements_employee_org_fkey (id)`,
      )
      .eq('organization_id', organizationId)
      // Only the existence of an open access blocker matters (getMembershipAccessMode).
      .eq('personnel_onboarding_requirements.blocks_access', true)
      .not('personnel_onboarding_requirements.state', 'in', '(fulfilled,waived,cancelled)')
      .limit(1, { referencedTable: 'personnel_onboarding_requirements' });
  if (userIds) return readInBatches(userIds, (batch) => query().in('user_id', [...batch]));
  return readCompleteRows((from, to) => query().order('id').range(from, to), LIST_ROW_CAP);
}

/** Operational access now, the rule of app_private.p1_24_has_effective_access. */
export function hasOperationalAccess(record: EmployeeWithAccess, now: number): boolean {
  const lifecycle = record.personnel_access_lifecycles[0];
  const accessLifecycle = lifecycle
    ? {
        state: lifecycle.state,
        scheduledState: lifecycle.scheduled_state,
        scheduledFor: lifecycle.scheduled_for,
      }
    : null;
  const hasAccessBlocker = record.personnel_onboarding_requirements.length > 0;
  return getMembershipAccessMode({ hasAccessBlocker, accessLifecycle }, now) === 'operational';
}
