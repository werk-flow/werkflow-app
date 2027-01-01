import { holdWrite, unexpectedWrite } from './held-write-boundary';

// Stand-ins of the office's /inventar: realtime stays quiet, the spec answers
// each read itself, and the spec controls both writes.
export function useRealtimeRouterRefresh(): void {}
export const addArticlePrice = unexpectedWrite;
export async function adjustInventoryStock(input: unknown) {
  const refusal = await holdWrite('adjust-stock', input);
  if (refusal === 'answer_lost') throw new Error('Failed to fetch');
  return refusal ? { success: false, error: refusal } : { success: true };
}
export const createInventoryLocation = unexpectedWrite;
export const cancelPurchaseOrder = unexpectedWrite;
export const createPurchaseOrder = unexpectedWrite;
export async function removeArticleSupplier(input: unknown) {
  const refusal = await holdWrite('remove-supplier', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}
export async function saveArticleSupplier(input: unknown) {
  const refusal = await holdWrite('save-supplier', input);
  return refusal ? { success: false, error: refusal } : { success: true, referenceId: 'reference' };
}
export async function createInventoryItem(input: unknown) {
  const refusal = await holdWrite('create-article', input);
  if (refusal === 'answer_lost') throw new Error('Failed to fetch');
  return refusal ? { success: false, error: refusal } : { success: true, item: { id: 'pipe' } };
}
export async function updateInventoryItem(input: unknown) {
  const refusal = await holdWrite('update-article', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}
