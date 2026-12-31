import 'server-only';

import type { Database } from '@werkflow/database-types';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { mapInWindows } from '@/lib/supabase/query-batches';

// The daily deletion of photo cases on their periods (docs/features/automations.md). The database holds the periods and
// decides under its locks; this run only goes through the due cases of every organization, also one whose release ended.
// The result and the logs carry counts and codes, never a customer.

const RETENTION_PAGE_SIZE = 200;

type PhotoCaseRetentionResult = { ok: boolean; casesDeleted: number; photosDeleted: number; failed: number };

/**
 * Applies every due deletion in id order, wrapping once. A case whose call fails stays due for the next run and makes
 * the result fail; the run goes on with the next one. `photosDeleted` counts the cases whose unsent photos went.
 */
export async function runPhotoCaseRetention(): Promise<PhotoCaseRetentionResult> {
  const admin = createSupabaseAdminClient();
  const result: PhotoCaseRetentionResult = { ok: true, casesDeleted: 0, photosDeleted: 0, failed: 0 };
  // Case IDs are random UUIDs. Vary the starting point so a slow group cannot head every day's run.
  const start = crypto.randomUUID();
  let after: string | undefined = start;
  let wrapped = false;
  for (;;) {
    // tenant-scope: cross-organization-by-design — the scheduled run has no caller and spans every organization; each listed case names its organization, which the deletion call passes
    const { data: due, error } = await admin.rpc('list_photo_cases_due_for_retention', {
      p_limit: RETENTION_PAGE_SIZE,
      ...(after !== undefined && { p_after: after }),
    });
    if (error) {
      logError('runPhotoCaseRetention: due list failed', error);
      return { ...result, ok: false };
    }
    const page: Database['public']['Functions']['list_photo_cases_due_for_retention']['Returns'] = wrapped
      ? due.filter(({ id }) => id <= start)
      : due;
    // Independent transactions share the normal query concurrency bound.
    await mapInWindows(
      page,
      async ({ id, organization_id: organizationId }) => {
        try {
          const { data: step, error: applyError } = await admin.rpc('apply_photo_case_retention', {
            p_organization_id: organizationId,
            p_case_id: id,
          });
          if (applyError) throw applyError;
          if (step === 'case_deleted') result.casesDeleted += 1;
          else if (step === 'photos_deleted') result.photosDeleted += 1;
        } catch (failure) {
          logError('runPhotoCaseRetention: deletion failed', failure);
          result.failed += 1;
          result.ok = false;
        }
      },
      () => false,
    );
    if (page.length < RETENTION_PAGE_SIZE) {
      if (wrapped) return result;
      wrapped = true;
      after = undefined;
    } else after = page.at(-1)?.id;
  }
}
