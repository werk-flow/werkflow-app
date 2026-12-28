import type { ActionResult } from '@/lib/action-result';

// Hold a review across a gesture. A booking attempt records its revision, then refuses the write.
declare global {
  interface Window {
    uiContractFinishCountReview?: () => void;
    uiContractCountBookings?: number[];
    uiContractChangedItemId?: string;
  }
}

const refused = { success: false, error: 'not_authorized' } as const;

export async function startInventoryStockCount(): Promise<ActionResult<{ countId: string }>> {
  return refused;
}

export async function saveInventoryStockCountLine(): Promise<ActionResult> {
  return refused;
}

export async function addInventoryStockCountArticle(): Promise<ActionResult> {
  return refused;
}

export async function reviewInventoryStockCount(): Promise<ActionResult<{ revision: number }>> {
  if (window.uiContractChangedItemId) return { success: true, revision: 1 };
  if (!window.uiContractCountBookings) return refused;
  await new Promise<void>((resolve) => {
    window.uiContractFinishCountReview = resolve;
  });
  return { success: true, revision: 1 };
}

export async function bookInventoryStockCount({
  revision,
}: {
  revision: number;
}): Promise<ActionResult<{ status: 'booked' | 'changed'; corrections: number; changedItemIds: string[] }>> {
  if (window.uiContractChangedItemId)
    return {
      success: true,
      status: 'changed',
      changedItemIds: [window.uiContractChangedItemId],
      corrections: 0,
    };
  window.uiContractCountBookings?.push(revision);
  return refused;
}

export async function discardInventoryStockCount(): Promise<ActionResult> {
  return refused;
}
