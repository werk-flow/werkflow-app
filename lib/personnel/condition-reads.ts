import 'server-only';

import type { AdminClient } from '@/lib/supabase/admin';
import type { Database } from '@werkflow/database-types';
import { LIST_ROW_CAP, readCompleteRows, type CompleteRead } from '@/lib/supabase/query-batches';

type Tables = Database['public']['Tables'];

// One person's employment conditions and work schedules, each complete and the
// newest first. Every change adds a row, and nothing limits their number.

export function readEmploymentConditions(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
): CompleteRead<Tables['employment_conditions']['Row']> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('employment_conditions')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('employee_record_id', employeeRecordId)
        .order('valid_from', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

export function readWorkSchedules(
  admin: AdminClient,
  organizationId: string,
  employeeRecordId: string,
): CompleteRead<Tables['work_schedules']['Row']> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('work_schedules')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('employee_record_id', employeeRecordId)
        .order('valid_from', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}
