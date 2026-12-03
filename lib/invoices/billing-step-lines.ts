import { isInventoryUnitCode } from '@/lib/inventory/units';
import type { ReviewedPosition } from '@/lib/orders/billing-types';
import { z } from '@/lib/zod';
import type { InvoiceDraftLine } from './line-sources';
import { INVOICE_TAX_RATES, type InvoiceKind } from './types';

// An invoice draft from a frozen billing step
// (supabase/migrations/20271003100000_draft_an_invoice_from_a_billing_step.sql):
// which reviewed positions it takes, and each as a draft line with its frozen
// name, quantity, unit, net price per price quantity and VAT rate.

/** The kinds a draft from a step takes; an Anzahlungsrechnung bills no reviewed work. */
const STEP_INVOICE_KINDS = ['rechnung', 'abschlagsrechnung', 'schlussrechnung'] as const;
export const stepInvoiceKindSchema = z.enum(STEP_INVOICE_KINDS);
export type StepInvoiceKind = z.infer<typeof stepInvoiceKindSchema>;

/**
 * Whether a draft of `kind` may not take a position an invoice of `other`
 * holds, as app_private.invoice_billing_conflict: no two of a plain Rechnung,
 * an Abschlags- and a Schlussrechnung bill one position, except a
 * Schlussrechnung beside an Abschlagsrechnung, which it deducts. The database
 * also requires that Abschlagsrechnung's customer and Rechnungsempfänger.
 */
function billingConflict(kind: StepInvoiceKind, other: InvoiceKind): boolean {
  if (other === 'anzahlungsrechnung') return false;
  const kinds = new Set([kind, other]);
  return !(kinds.size === 2 && kinds.has('schlussrechnung') && kinds.has('abschlagsrechnung'));
}

/** A position an invoice holds, as get_work_invoiced_billing_positions answers it. */
export type HeldBillingPosition = {
  positionId: string;
  invoiceId: string;
  invoiceNumber: string | null;
  kind: InvoiceKind;
  status: 'entwurf' | 'ausgestellt';
};

/**
 * The billable positions a draft of `kind` takes, in step order: the step's
 * own, or for a Schlussrechnung every step's of the work, without those an
 * invoice holds in conflict, a draft included. `nothing_billable` when
 * the step bills nothing, `all_held` when invoices hold all of it.
 */
export function positionsToDraft(
  positions: readonly ReviewedPosition[],
  held: readonly HeldBillingPosition[],
  stepId: string,
  kind: StepInvoiceKind,
): ReviewedPosition[] | 'nothing_billable' | 'all_held' {
  const taken = new Set(
    held.filter((entry) => billingConflict(kind, entry.kind)).map((entry) => entry.positionId),
  );
  const billable = positions.filter(
    (position) =>
      position.decision === 'billable' && (kind === 'schlussrechnung' || position.stepId === stepId),
  );
  if (billable.length === 0) return 'nothing_billable';
  const free = billable.filter((position) => !taken.has(position.id));
  return free.length ? free : 'all_held';
}

/** The longest name a line keeps (the invoice_lines check). */
const NAME_MAX = 200;

/**
 * A position as a draft line: its frozen values, no description and no cost;
 * null when its unit or VAT rate is one an invoice line does not take.
 */
export function invoiceLineOfPosition(position: ReviewedPosition): InvoiceDraftLine | null {
  const taxRateBasisPoints = INVOICE_TAX_RATES.find((rate) => rate === position.taxRateBasisPoints);
  if (taxRateBasisPoints === undefined || !isInventoryUnitCode(position.unit)) return null;
  return {
    name: position.name.trim().slice(0, NAME_MAX),
    description: '',
    quantity: position.quantity,
    unit: position.unit,
    unitPriceCents: position.unitPriceCents,
    priceQuantity: position.priceQuantity,
    taxRateBasisPoints,
    source: { kind: 'billing_position', id: position.id },
  };
}
