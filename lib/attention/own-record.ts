import 'server-only';

import type { PostgrestSingleResponse } from '@supabase/supabase-js';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { ActionContext } from '@/lib/org/action-context';

// The viewer's own employee record, for the actions that mark their notices as read.
export async function readOwnEmployeeRecord(
  context: ActionContext,
): Promise<PostgrestSingleResponse<{ id: string } | null>> {
  return await createSupabaseAdminClient()
    .from('employee_records')
    .select('id')
    .eq('organization_id', context.orgId)
    .eq('user_id', context.userId)
    .maybeSingle();
}
