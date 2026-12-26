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
  if (request.selectedEmployeeRecordIds) {
    const recordIds = [...new Set(request.selectedEmployeeRecordIds)];
    const { data: records, error: recordsError } = await readInBatches(recordIds, (batch) =>
      admin
        .from('employee_records')
        .select(ASSESSED_RECORD_SELECT)
        .eq('organization_id', orgId)
        .in('id', [...batch]),
    );
    if (recordsError) logError('Failed to load selected employee records', recordsError);
    if (recordsError || records.length !== recordIds.length) {
      return { success: false as const, error: 'employee_not_found' };
    }
    return {
      success: true as const,
      selected: {
        assignments: recordIds.map((employeeRecordId) => ({ employeeRecordId, teamSourceId: null })),
        records,
      },
    };
  }
  if (request.selectedUserIds) {
    const userIds = [...new Set(request.selectedUserIds)];
    const { data: records, error: recordsError } = await readInBatches(userIds, (batch) =>
      admin
        .from('employee_records')
        .select(ASSESSED_RECORD_SELECT)
        .eq('organization_id', orgId)
        .in('user_id', [...batch]),
    );
    if (recordsError) logError('Failed to load selected member records', recordsError);
    if (recordsError || records.length !== userIds.length) {
      return { success: false as const, error: 'member_not_found' };
    }
    return {
      success: true as const,
      selected: {
        assignments: records.map((record) => ({ employeeRecordId: record.id, teamSourceId: null })),
        records,
      },
    };
  }
  return { success: true as const, selected: null };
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
