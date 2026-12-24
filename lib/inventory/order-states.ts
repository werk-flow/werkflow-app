// Apart from the order schemas, so the filter of `/inventar` loads no input schema for five words.

export const PURCHASE_ORDER_STATES = [
  'warenkorb',
  'bestellt',
  'teilweise_geliefert',
  'geliefert',
  'storniert',
] as const;
export type PurchaseOrderState = (typeof PURCHASE_ORDER_STATES)[number];

export const PURCHASE_ORDER_STATE_LABELS: Record<PurchaseOrderState, string> = {
  warenkorb: 'Warenkorb',
  bestellt: 'Bestellt',
  teilweise_geliefert: 'Teilweise geliefert',
  geliefert: 'Geliefert',
  storniert: 'Storniert',
};
