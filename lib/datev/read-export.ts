import 'server-only';

import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { accountingExportFiles } from './export-files';

const refusal = writeRefusalFor(new Set(['not_authorized', 'accounting_export_not_found']));

/** The files of one batch of the caller's organization. The database checks the caller's role again. */
export async function readAccountingExportFiles(
  context: ActionContext,
  exportId: string,
): Promise<ReturnType<typeof accountingExportFiles> | ReturnType<typeof refusal>> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_accounting_export', {
    p_actor_id: context.userId,
    p_organization_id: context.orgId,
    p_export_id: exportId,
  });
  if (error) return refusal(error, 'load_failed', 'readAccountingExportFiles: batch read failed');
  const result = accountingExportFiles(data);
  // The database checked every value and sum when the batch closed, so these two are a fault of the server.
  if (!result.success && result.error !== 'accounting_export_kind_not_supported')
    logError(`readAccountingExportFiles: ${result.error}`);
  return result;
}
