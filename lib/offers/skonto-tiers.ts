import { formatTaxRate } from '@/lib/document-rendering/format';
import { percentInput } from '@/lib/invoices/draft-form';
import { z } from '@/lib/zod';
import { parsePercentHundredths } from './content-form';

// „Skonto für Anzahlung“: the tiers an offer's terms carry, each a share of
// the order paid in advance and the Skonto that share earns, both in basis
// points (hundredths of a percent). The sent revision freezes them, and the
// accepted revision's are the work's Skonto terms
// (supabase/migrations/20271001140000_agree_skonto_for_anzahlung_on_offer_terms.sql,
// whose app_private.skonto_tiers_are_valid holds the same shape). The Annahme
// records the tier the customer ticked (20271204110000), or that they ticked
// none (20271211120000). WerkFlow deducts
// nothing here: the Schlussrechnung does.

/** At most this many tiers per offer. */
export const MAX_SKONTO_TIERS = 5;

export const SKONTO_NONE_TICKED_LABEL = 'Keine Stufe angekreuzt';

/** A prepayment share and the Skonto it earns, each from 1 (0,01 %) to 10.000 (100 %) basis points. */
export type SkontoTier = { prepaymentShareBasisPoints: number; skontoBasisPoints: number };

const basisPointsSchema = z.number().int().min(1).max(10_000);

/** One tier, as the Annahme records the one the customer ticked. */
export const skontoTierSchema = z.strictObject({
  prepaymentShareBasisPoints: basisPointsSchema,
  skontoBasisPoints: basisPointsSchema,
});

/** The tiers as stored and saved: ordered by share, each share once. */
export const skontoTiersSchema = z
  .array(skontoTierSchema)
  .max(MAX_SKONTO_TIERS)
  .refine((tiers) =>
    tiers.every(
      (tier, index) =>
        index === 0 || tier.prepaymentShareBasisPoints > (tiers[index - 1]?.prepaymentShareBasisPoints ?? 0),
    ),
  );

/** `2 % Skonto bei 20 % Anzahlung`. */
export function skontoTierText(tier: SkontoTier): string {
  return `${formatTaxRate(tier.skontoBasisPoints)} Skonto bei ${formatTaxRate(tier.prepaymentShareBasisPoints)} Anzahlung`;
}

/** The term the offer prints, `Skonto für Anzahlung: 2 % Skonto bei 20 % Anzahlung, 5 % …`; empty without tiers. */
export function skontoTermText(tiers: readonly SkontoTier[]): string {
  return tiers.length === 0 ? '' : `Skonto für Anzahlung: ${tiers.map(skontoTierText).join(', ')}.`;
}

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
