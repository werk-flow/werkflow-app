import { percentInput } from '@/lib/invoices/draft-form';
import { parsePercentHundredths } from './content-form';
import type { SkontoTier } from './skonto-tiers';

/** A tier as its two fields hold it, „20“ and „2“ or „2,5“ percent. */
export type SkontoTierForm = { share: string; skonto: string };

export function skontoTierForms(tiers: readonly SkontoTier[]): SkontoTierForm[] {
  return tiers.map((tier) => ({
    share: percentInput(tier.prepaymentShareBasisPoints),
    skonto: percentInput(tier.skontoBasisPoints),
  }));
}

/** The element ids of a tier's two fields, by its place in the form. */
export const skontoTierFieldIds = (index: number): Record<keyof SkontoTierForm, string> => ({
  share: `offer-skonto-share-${index}`,
  skonto: `offer-skonto-rate-${index}`,
});

const PERCENT_ERROR = 'Gib einen Prozentsatz von 0,01 bis 100 an, zum Beispiel 20 oder 2,5.';

/**
 * The tiers as typed, ordered by share, or a sentence on each field at
 * fault, keyed by its element id in the form's order.
 */
export function parseSkontoTierForms(forms: readonly SkontoTierForm[]): {
  tiers: SkontoTier[];
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};
  const tiers: SkontoTier[] = [];
  const seen = new Set<number>();
  forms.forEach((form, index) => {
    const ids = skontoTierFieldIds(index);
    const share = parsePercentHundredths(form.share);
    const skonto = parsePercentHundredths(form.skonto);
    const repeated = share !== null && seen.has(share);
    if (share === null) errors[ids.share] = PERCENT_ERROR;
    else if (repeated) errors[ids.share] = 'Für diese Anzahlung gibt es schon eine Stufe.';
    if (skonto === null) errors[ids.skonto] = PERCENT_ERROR;
    if (share === null) return;
    seen.add(share);
    if (!repeated && skonto !== null)
      tiers.push({ prepaymentShareBasisPoints: share, skontoBasisPoints: skonto });
  });
  return {
    tiers: tiers.toSorted((a, b) => a.prepaymentShareBasisPoints - b.prepaymentShareBasisPoints),
    errors,
  };
}
