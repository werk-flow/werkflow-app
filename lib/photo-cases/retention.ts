import 'server-only';

import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

// The daily deletion of photo cases on their periods (docs/features/automations.md). The database holds the periods and
// decides under its locks; this run only goes through the due cases of every organization, also one whose release ended.
// The result and the logs carry counts and codes, never a customer.

const RETENTION_PAGE_SIZE = 200;

type PhotoCaseRetentionResult = { ok: boolean; casesDeleted: number; photosDeleted: number; failed: number };

/**
 * Applies every due deletion, page by page in id order. A case whose call fails stays due for the next run and makes
 * the result fail; the run goes on with the next one. `photosDeleted` counts the cases whose unsent photos went.
 */
export async function runPhotoCaseRetention(): Promise<PhotoCaseRetentionResult> {
  const admin = createSupabaseAdminClient();
  const result: PhotoCaseRetentionResult = { ok: true, casesDeleted: 0, photosDeleted: 0, failed: 0 };
  let after: string | undefined;
  for (;;) {
    const { data: due, error } = await admin.rpc('list_photo_cases_due_for_retention', {
      p_limit: RETENTION_PAGE_SIZE,
      ...(after !== undefined && { p_after: after }),
    });
    if (error) {
      logError('runPhotoCaseRetention: due list failed', error);
      return { ...result, ok: false };
    }
    for (const { id, organization_id: organizationId } of due) {
      const { data: step, error: applyError } = await admin.rpc('apply_photo_case_retention', {
        p_organization_id: organizationId,
        p_case_id: id,
      });
      if (applyError) {
        logError('runPhotoCaseRetention: deletion failed', applyError);
        result.failed += 1;
        result.ok = false;
      } else if (step === 'case_deleted') result.casesDeleted += 1;
      else if (step === 'photos_deleted') result.photosDeleted += 1;
    }
    after = due.at(-1)?.id;
    if (after === undefined || due.length < RETENTION_PAGE_SIZE) return result;
  }
}
