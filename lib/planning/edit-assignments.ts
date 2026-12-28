import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import type { ParsedPlanningCalendarInput } from './schemas';
import { ASSESSED_RECORD_SELECT, type AssessedRecord } from './server';
import type { Tables } from '@werkflow/database-types';
import type { PlanningAssignmentDraft } from './types';

export type SourceAssignmentRow = Pick<
  Tables<'planning_occurrence_assignments'>,
  'employee_record_id' | 'team_source_id'
>;

export type PlanningSelection = { assignments: PlanningAssignmentDraft[]; records: AssessedRecord[] };

/**
 * The direct assignments an edit selects, by employee record or by member user id, checked against
 * the organization, with the records its assessment uses. `selected` is null when the edit keeps
 * the current assignments.
 */
export async function resolveSelectedPlanningAssignments(
  admin: AdminClient,
  orgId: string,
  request: ParsedPlanningCalendarInput,
): Promise<ActionResult<{ selected: PlanningSelection | null }>> {
  const byRecord = request.selectedEmployeeRecordIds;
  const selectedIds = byRecord ?? request.selectedUserIds;
  if (!selectedIds) return { success: true, selected: null };
  const ids = [...new Set(selectedIds)];
  const { data: records, error } = await readInBatches(ids, (batch) =>
    admin
      .from('employee_records')
      .select(ASSESSED_RECORD_SELECT)
      .eq('organization_id', orgId)
      .in(byRecord ? 'id' : 'user_id', [...batch]),
  );
  if (error) {
    logError('Failed to load selected employee records', error);
    return { success: false, error: 'load_failed' };
  }
  if (records.length !== ids.length) {
    return { success: false, error: byRecord ? 'employee_not_found' : 'member_not_found' };
  }
  const recordIds = byRecord ? ids : records.map((record) => record.id);
  const assignments = recordIds.map((employeeRecordId) => ({ employeeRecordId, teamSourceId: null }));
  return { success: true, selected: { assignments, records } };
}

export function visitAssignments(rows: SourceAssignmentRow[]): PlanningAssignmentDraft[] {
  return rows.map(({ employee_record_id, team_source_id }) => ({
    employeeRecordId: employee_record_id,
    teamSourceId: team_source_id,
  }));
}

/** A team edit can change the people without changing the visit version. */
export function expectedPeople(rows: readonly { employee_record_id: string }[]): {
  expectedEmployeeRecordIds: string[];
} {
  return { expectedEmployeeRecordIds: rows.map((row) => row.employee_record_id) };
}
