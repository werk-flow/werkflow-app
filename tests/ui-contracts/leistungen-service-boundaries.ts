import type { ActionResult } from '@/lib/action-result';

// The Leistungen list's writes: each records its input and answers what the spec set.
declare global {
  interface Window {
    uiContractLeistungen: { refuse: boolean; writes: { action: string; input: unknown }[] };
  }
}
window.uiContractLeistungen = { refuse: false, writes: [] };

async function answer(action: string, input: unknown): Promise<ActionResult> {
  const { refuse, writes } = window.uiContractLeistungen;
  if (refuse) return { success: false, error: 'save_failed' };
  writes.push({ action, input });
  return { success: true };
}
export const createLeistung = (input: unknown) => answer('create', input);
export const updateLeistung = (input: unknown) => answer('update', input);
export const addLeistungPrice = (input: unknown) => answer('price', input);
export const setLeistungArchived = (input: unknown) => answer('archive', input);
