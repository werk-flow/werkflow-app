import type { PurchaseOrderTargetLabel } from './order-schemas';

const KIND_WORDS = { job: 'Auftrag', project: 'Projekt', location: 'Lager' } as const;

/** The word before what an order or a basket is for; null where a place's own name already says „Lager“. */
export function orderTargetKindWord({
  kind,
  label,
}: Pick<PurchaseOrderTargetLabel, 'kind' | 'label'>): string | null {
  const word = KIND_WORDS[kind];
  return kind === 'location' && label.toLowerCase().startsWith(word.toLowerCase()) ? null : word;
}
