import type { ActionResult } from '@/lib/action-result';
import { omdBasketLookupSchema, type OmdBasketLookup } from '@/lib/inventory/omd-schemas';
import { z } from '@/lib/zod';

// The browser side of `POST /api/inventar/warenkoerbe/[basketId]/nachschlagen`
// (werk-flow/werkflow-planning#961): a route, not a Server Action, so a slow
// wholesaler never holds up the takeover's action behind it.

const answerSchema = z.union([
  z.object({ lookup: omdBasketLookupSchema }),
  z.object({ error: z.string().min(1).max(100) }),
]);

/** Asks for the next part after `after`; null when no answer arrived. */
export async function requestBasketLookup(
  basketId: string,
  after: string | null,
): Promise<ActionResult<{ lookup: OmdBasketLookup }> | null> {
  try {
    const response = await fetch(`/api/inventar/warenkoerbe/${encodeURIComponent(basketId)}/nachschlagen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ after }),
    });
    const answer = answerSchema.safeParse(await response.json());
    if (!answer.success) return null;
    return 'lookup' in answer.data
      ? { success: true, lookup: answer.data.lookup }
      : { success: false, error: answer.data.error };
  } catch {
    // best-effort: a lost answer shows the lookup's failure, and the button asks again.
    return null;
  }
}
