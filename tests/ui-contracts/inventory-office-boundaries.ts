import { holdWrite, unexpectedWrite } from './held-write-boundary';

// Stand-ins of the office's /inventar: realtime stays quiet, the spec answers
// each read itself, and the create contract holds its write.
export function useRealtimeRouterRefresh(): void {}
export const addArticlePrice = unexpectedWrite;
export const adjustInventoryStock = unexpectedWrite;
export const createInventoryLocation = unexpectedWrite;
export const cancelPurchaseOrder = unexpectedWrite;
export const createPurchaseOrder = unexpectedWrite;
export const removeArticleSupplier = unexpectedWrite;
export const saveArticleSupplier = unexpectedWrite;
export async function upsertInventoryItem(input: unknown) {
  const refusal = await holdWrite('create-article', input);
  return refusal ? { success: false, error: refusal } : { success: true, item: { id: 'pipe' } };
}
