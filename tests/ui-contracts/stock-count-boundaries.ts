import type { ActionResult } from '@/lib/action-result';

// The stock count's actions (lib/inventory/stock-count-actions.ts) for the UI
// fixture, which renders the Lager view with its „Zählen“ button: no contract
// here opens a count, so every action answers a refusal.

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
  return refused;
}

export async function bookInventoryStockCount(): Promise<
  ActionResult<{ status: 'booked' | 'changed'; corrections: number; changedItemIds: string[] }>
> {
  return refused;
}

export async function discardInventoryStockCount(): Promise<ActionResult> {
  return refused;
}
