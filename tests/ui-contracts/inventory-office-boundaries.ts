import { unexpectedWrite } from './held-write-boundary';

// Stand-ins of the office's /inventar: realtime stays quiet, the spec answers
// each read itself, and no contract of the page writes.
export function useRealtimeRouterRefresh(): void {}
export const addArticlePrice = unexpectedWrite;
export const adjustInventoryStock = unexpectedWrite;
export const createInventoryLocation = unexpectedWrite;
export const cancelPurchaseOrder = unexpectedWrite;
export const createPurchaseOrder = unexpectedWrite;
export const removeArticleSupplier = unexpectedWrite;
export const saveArticleSupplier = unexpectedWrite;
export const upsertInventoryItem = unexpectedWrite;
