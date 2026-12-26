'use server';
import { revalidatePath } from 'next/cache';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import type { ActionResult } from '@/lib/action-result';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { logError } from '@/lib/logging';
import { accountingDraft, accountingFieldErrors } from './accounting';
import { prepareAccountingWrite } from './accounting-read';

const inputSchema = z.object({
  organizationId: uuidSchema,
  attemptKey: uuidSchema,
  version: z.number().int().min(0).max(2147483647),
  draft: accountingDraft,
});
const refusal = writeRefusalFor(new Set(['not_authorized', 'invalid_input', 'stale_version']));

export async function saveAccounting(
  input: z.infer<typeof inputSchema>,
): Promise<ActionResult<{ version: number }>> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, version, attemptKey, draft } = parsed.data;
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success) return auth;
  if (!canDoOfficeWork(auth.context.role)) return { success: false, error: 'not_authorized' };
  if (Object.keys(accountingFieldErrors(draft)).length) return { success: false, error: 'invalid_input' };
  const { orgId, userId } = auth.context;
  try {
    const write = await prepareAccountingWrite(orgId, version, draft);
    if (!write) return { success: false, error: 'stale_version' };
    const { data, error } = await createSupabaseAdminClient().rpc(
      'save_accounting_mapping',
      rpcArgs('save_accounting_mapping', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_expected_version: version,
        p_attempt_key: attemptKey,
        p_settings: write.settings,
        p_accounts: write.accounts,
      }),
    );
    if (error || data !== version + 1) return refusal(error, 'update_failed', 'saveAccounting: write failed');
    revalidatePath('/einstellungen/buchhaltung');
    return { success: true, version: data };
  } catch (error) {
    logError('saveAccounting: mapping failed', error);
    return { success: false, error: 'update_failed' };
  }
}
