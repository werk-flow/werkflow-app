import type { ActionResult } from '@/lib/action-result';

// The goods receipt contract exercises client validation without a backend: a booking is refused.
export async function bookGoodsReceipt(): Promise<ActionResult<{ receiptId: string }>> {
  return { success: false, error: 'not_authorized' };
}
