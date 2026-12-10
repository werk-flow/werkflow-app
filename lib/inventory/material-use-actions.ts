'use server';

import type { ActionResult } from '@/lib/action-result';
import { authenticateAndAuthorize } from '@/lib/jobs/auth';
import type { RecordJobMaterialUseInput } from './action-inputs';
import { recordJobMaterialUseSchema } from './action-schemas';
import { recordJobMaterialUseAs, webMaterialError } from './job-material-booking';

// The material use action beside the take and return actions in `./actions`.

/**
 * Records that taken material of a line was used (`verbraucht`), through the
 * core that field sync's `material.booking` kind shares. The use event
 * snapshots the article's purchase cost, which this action never returns.
 */
export async function recordJobMaterialUse(
  rawInput: RecordJobMaterialUseInput,
): Promise<ActionResult<{ usedQuantity: number }>> {
  const parsedInput = recordJobMaterialUseSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };

  const result = await recordJobMaterialUseAs(auth.context, parsedInput.data);
  if (!result.success) return { success: false, error: webMaterialError(result.error) };
  return { success: true, usedQuantity: result.usedQuantity };
}
