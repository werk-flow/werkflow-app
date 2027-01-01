import type { InvoiceAllowance } from '@/lib/invoicing/model';
import type { SkontoTier } from '@/lib/offers/skonto-tiers';
import type { InvoiceAllowanceEntry, InvoiceDeductionEntry, InvoiceDetail } from './types';

// „Skonto für Anzahlung“ on a Schlussrechnung (werk-flow/werkflow-planning#650).
// The work's order agreed tiers of a prepayment share and a Skonto (E2a,
// lib/offers/reads.ts). WerkFlow records no payments, so the share prepaid is
// the net of the Anzahlungsrechnungen the Schlussrechnung deducts over the
// whole work's net, and the highest tier at or below it applies. The office
// removes it when the Anzahlung was not paid in time. The percentage comes off
// the whole work's net per VAT rate before the instalments are deducted
// (lib/invoicing/calculate.ts); at issue the database checks that percentage
// against the tiers and the amounts against the lines, mirroring this rule
// (supabase/migrations/20271204110005_deduct_the_skonto_for_anzahlung_in_a_schlussrechnung.sql).

/** BT-98 and BT-97 of the allowance; the database admits only this pair. */
const PREPAYMENT_SKONTO_REASON = { reasonCode: '95', reason: 'Skonto für Anzahlung' } as const;

/** A Schlussrechnung draft's Skonto für Anzahlung: the terms, what was prepaid, and the tier it reached. */
export type PrepaymentSkonto = {
  /** The work's agreed tiers, ordered by share; empty when none were agreed. */
  tiers: SkontoTier[];
  /** The work's orders agreed different tiers, so nothing comes off. */
  conflict: boolean;
  /** The net of the deducted Anzahlungsrechnungen. */
  prepaidNetCents: number;
  /** The whole work's net, the lines of the Schlussrechnung. */
  workNetCents: number;
  /** The highest tier at or below the share prepaid; null when none is reached. */
  reached: SkontoTier | null;
  /** The office removed the Skonto from this Schlussrechnung. */
  removed: boolean;
};

/** The share prepaid in basis points, rounded down, so it never shows a tier it did not reach; 0 without work. */
export function prepaidShareBasisPoints({
  prepaidNetCents,
  workNetCents,
}: Pick<PrepaymentSkonto, 'prepaidNetCents' | 'workNetCents'>): number {
  if (workNetCents <= 0 || prepaidNetCents <= 0) return 0;
  return Number((BigInt(prepaidNetCents) * BigInt(10_000)) / BigInt(workNetCents));
}

/**
 * The Skonto für Anzahlung of a Schlussrechnung draft. `deductions` are the
 * instalments it deducts; only Anzahlungsrechnungen count as prepaid. The
 * tier compares exactly: prepaid × 10 000 ≥ share × work.
 */
export function prepaymentSkontoOf(input: {
  tiers: readonly SkontoTier[];
  conflict: boolean;
  removed: boolean;
  deductions: readonly InvoiceDeductionEntry[];
  workNetCents: number;
}): PrepaymentSkonto {
  const prepaidNetCents = input.deductions
    .filter((entry) => entry.kind === 'anzahlungsrechnung')
    .reduce((sum, entry) => sum + entry.netCents, 0);
  const { workNetCents } = input;
  const reached =
    input.conflict || workNetCents <= 0 || prepaidNetCents <= 0
      ? null
      : (input.tiers.findLast(
          (tier) =>
            BigInt(prepaidNetCents) * BigInt(10_000) >=
            BigInt(tier.prepaymentShareBasisPoints) * BigInt(workNetCents),
        ) ?? null);
  return {
    tiers: [...input.tiers],
    conflict: input.conflict,
    prepaidNetCents,
    workNetCents,
    reached,
    removed: input.removed,
  };
}

/** The percentage that comes off: the reached tier's Skonto, unless the office removed it. */
export function skontoBasisPointsOf(skonto: PrepaymentSkonto | null): number | null {
  return skonto?.reached && !skonto.removed ? skonto.reached.skontoBasisPoints : null;
}

/** The allowance as the invoice core takes it, from the percentage that comes off. */
export function coreAllowanceOf(percentBasisPoints: number | null): InvoiceAllowance | null {
  return percentBasisPoints === null ? null : { percentBasisPoints, ...PREPAYMENT_SKONTO_REASON };
}

/** The percentage frozen or computed rows take off; null for none. */
export function allowancePercentOf(allowances: readonly InvoiceAllowanceEntry[]): number | null {
  return allowances[0]?.percentBasisPoints ?? null;
}

/** The rows as issue_final_invoice_with_work_skonto copies them, each with its VAT category and reason. */
export function storedAllowances(
  allowances: readonly InvoiceAllowanceEntry[],
): Array<InvoiceAllowanceEntry & { taxCategory: 'S' | 'Z'; reasonCode: string; reason: string }> {
  return allowances.map((entry) => {
    const taxCategory: 'S' | 'Z' = entry.taxRateBasisPoints === 0 ? 'Z' : 'S';
    return { ...entry, taxCategory, ...PREPAYMENT_SKONTO_REASON };
  });
}

/**
 * Whether the Schlussrechnung's work agreed Skonto tiers, so its draft has something to say about them. The
 * draft's page asks on the server, so this stays out of the client modules.
 */
export function hasPrepaymentSkonto({
  kind,
  prepaymentSkonto,
}: Pick<InvoiceDetail, 'kind' | 'prepaymentSkonto'>): boolean {
  return (
    kind === 'schlussrechnung' &&
    prepaymentSkonto !== null &&
    (prepaymentSkonto.tiers.length > 0 || prepaymentSkonto.conflict)
  );
}
