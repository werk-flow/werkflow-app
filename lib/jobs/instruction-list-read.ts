import { logReadFailure } from '@/lib/data/read-request-cache';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import 'server-only';
import { hydrateInstructionItems } from './instruction-item-hydration';
import type { GetJobInstructionItemsResult, JobInstructionItemRow } from './types';
/** The job or the project whose instruction list is read. */
export type InstructionListQuery = { column: 'job_id' | 'project_id'; id: string };

/** The list rows in display order, or null when the read fails. */
export async function readInstructionItemRows(
  admin: AdminClient,
  orgId: string,
  owner: InstructionListQuery,
): Promise<JobInstructionItemRow[] | null> {
  const { data: rows, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('job_instruction_items')
        .select('*')
        .eq('organization_id', orgId)
        .eq(owner.column, owner.id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) {
    logReadFailure('readInstructionItemRows: job_instruction_items read failed', error);
    return null;
  }
  return rows;
}

export async function getHydratedInstructionItems(
  admin: AdminClient,
  orgId: string,
  owner: InstructionListQuery,
): Promise<GetJobInstructionItemsResult> {
  const rows = await readInstructionItemRows(admin, orgId, owner);
  const items = rows ? await hydrateInstructionItems(admin, orgId, rows) : null;
  return items ? { success: true, items } : { success: false, error: 'fetch_failed' };
}
