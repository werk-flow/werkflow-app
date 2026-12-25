'use server';

// The office's step on a refused phone operation (decision record 0010, the
// refusal record amendment).

import type { ActionResult } from '@/lib/action-result';
import { resolveActionContext } from '@/lib/org/action-context';
import { uuidSchema } from '@/lib/validation/uuid';
import { settleFieldSyncRefusal } from './refusals';

/** Marks one refused phone operation of the caller's organization as settled. Admin and Büro only. */
export async function settleRefusedPhoneWork(refusalId: string): Promise<ActionResult> {
  const parsedId = uuidSchema.safeParse(refusalId);
  if (!parsedId.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContext();
  if (!auth.success) return auth;
  return settleFieldSyncRefusal(auth.context, parsedId.data);
}
