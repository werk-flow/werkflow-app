import type { PurchaseOrderTargetLabel } from './order-schemas';

/** What an order or a basket can be for. */
export const ORDER_TARGET_WORDS = { job: 'Auftrag', project: 'Projekt', location: 'Lager' } as const;

/** The word before what an order or a basket is for; null where a place's own name already says „Lager“. */
export function orderTargetKindWord({
  kind,
  label,
}: Pick<PurchaseOrderTargetLabel, 'kind' | 'label'>): string | null {
  const word = ORDER_TARGET_WORDS[kind];
  return kind === 'location' && label.toLowerCase().startsWith(word.toLowerCase()) ? null : word;
}

/** An order's own page. */
export const orderHref = (id: string): string => `/inventar/bestellungen/${id}`;
