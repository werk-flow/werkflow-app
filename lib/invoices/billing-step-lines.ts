import { isInventoryUnitCode } from '@/lib/inventory/units';
import { positionAmountCents, quantityText, thousandthsOf } from '@/lib/orders/billing-quantities';
import { uuidSchema } from '@/lib/validation/uuid';
import type { BillingReview, BillingStep, ReviewedPosition } from '@/lib/orders/billing-types';
import { z } from '@/lib/zod';
import type { InvoiceDraftLine } from './line-sources';
import { INVOICE_KINDS, INVOICE_TAX_RATES, type InvoiceKind } from './types';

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
  /** A draft submitted for the Admin's release. */
  submitted: boolean;
};

/** What a work's invoices leave a new draft. */
export type InvoicedWork = {
  positions: readonly HeldBillingPosition[];
  /**
   * The work's Schlussrechnung is issued, also one written by hand, which holds no position. While it
   * stands, the database issues only a plain Rechnung for the work (app_private.guard_final_invoice).
   */
  finalIssued: boolean;
};

/** Correction links keep time sources private while matching each original position exactly. */
export const billingPositionCorrectionsSchema = z
  .array(
    z.object({
      positionId: uuidSchema,
      correctsPositionId: uuidSchema,
      quantity: z.string().regex(/^-?\d{1,9}(\.\d{1,3})?$/),
    }),
  )
  .max(100_000);
type BillingPositionCorrection = z.infer<typeof billingPositionCorrectionsSchema>[number];

/**
 * The billable positions a draft of `kind` takes, in step order: the step's
 * own, or for a Schlussrechnung every step's of the work, without those an
 * invoice holds in conflict, a draft included. `nothing_billable` when
 * the step bills nothing, `final_issued` when the work's Schlussrechnung
 * leaves only a plain Rechnung, `all_held` when invoices hold all of it.
 */
export function positionsToDraft(
  positions: readonly ReviewedPosition[],
  { positions: held, finalIssued }: InvoicedWork,
  stepId: string,
  kind: StepInvoiceKind,
  corrections: readonly BillingPositionCorrection[],
): ReviewedPosition[] | 'nothing_billable' | 'final_issued' | 'all_held' {
  const taken = new Set(
    held.filter((entry) => billingConflict(kind, entry.kind)).map((entry) => entry.positionId),
  );
  const handedBack = new Map<string, number>();
  const correctionIds = new Set(corrections.map((correction) => correction.positionId));
  for (const correction of corrections) {
    handedBack.set(
      correction.correctsPositionId,
      (handedBack.get(correction.correctsPositionId) ?? 0) + thousandthsOf(correction.quantity),
    );
  }
  const netPositions = positions.flatMap((position) => {
    if (correctionIds.has(position.id)) return [];
    const returned = handedBack.get(position.id);
    if (returned === undefined) return [position];
    const remaining = thousandthsOf(position.quantity) + returned;
    if (remaining === 0) return [];
    return [
      {
        ...position,
        quantity: quantityText(remaining),
        amountCents: positionAmountCents(remaining, {
          amountCents: position.unitPriceCents,
          priceQuantity: position.priceQuantity,
        }),
      },
    ];
  });
  const billable = netPositions.filter(
    (position) =>
      position.decision === 'billable' && (kind === 'schlussrechnung' || position.stepId === stepId),
  );
  if (billable.length === 0) return 'nothing_billable';
  if (kind !== 'rechnung' && finalIssued) return 'final_issued';
  const free = billable.filter((position) => !taken.has(position.id));
  return free.length ? free : 'all_held';
}

/** An invoice a step stands on. */
export type StepInvoice = Omit<HeldBillingPosition, 'positionId'>;

/** The kinds that bill one step; the Schlussrechnung bills every step of the work. */
const OWN_STEP_KINDS = ['rechnung', 'abschlagsrechnung'] as const satisfies readonly StepInvoiceKind[];
export type OwnStepInvoiceKind = (typeof OWN_STEP_KINDS)[number];

/** A step with the invoices that hold its positions, and the kinds of draft that would take one. */
export type InvoicedBillingStep = BillingStep & { invoices: StepInvoice[]; draftKinds: OwnStepInvoiceKind[] };
export type InvoicedBillingReview = Omit<BillingReview, 'steps'> & {
  steps: InvoicedBillingStep[];
  /** The step a Schlussrechnung is drafted through, the first; null while a draft would take no position. */
  finalInvoiceStepId: string | null;
};

/** Each correction position with the one it hands back, as get_work_billing_position_corrections answers them. */
function correctionsOf(steps: readonly BillingStep[]): BillingPositionCorrection[] {
  return steps.flatMap((step) => {
    const corrected = steps.find(({ id }) => id === step.correctsStepId);
    return step.positions.flatMap((position) => {
      const original = corrected?.positions.find(
        (candidate) =>
          candidate.sourceKind === position.sourceKind &&
          candidate.sourceId === position.sourceId &&
          candidate.decision === position.decision,
      );
      return original
        ? [{ positionId: position.id, correctsPositionId: original.id, quantity: position.quantity }]
        : [];
    });
  });
}

/**
 * The review with each step's invoices, the Schlussrechnung after the
 * Abschlagsrechnung it deducts and an issued one before a draft, and the kinds
 * a draft takes positions for (positionsToDraft). The database still refuses a
 * Schlussrechnung when an Abschlagsrechnung went to another Rechnungsempfänger:
 * the positions do not name it. A Schlussrechnung is the same through every step, which only
 * names its work.
 */
export function withStepInvoices(review: BillingReview, invoiced: InvoicedWork): InvoicedBillingReview {
  const positions = review.steps.flatMap((step) =>
    step.positions.map((position) => ({ ...position, stepId: step.id, stepNumber: step.number })),
  );
  const corrections = correctionsOf(review.steps);
  const drafts = (stepId: string, kind: StepInvoiceKind) =>
    typeof positionsToDraft(positions, invoiced, stepId, kind, corrections) !== 'string';
  const steps = review.steps.map((step) => {
    const own = new Set(step.positions.map(({ id }) => id));
    const invoices = new Map(
      invoiced.positions
        .filter(({ positionId }) => own.has(positionId))
        .map(({ invoiceId, invoiceNumber, kind, status, submitted }) => [
          invoiceId,
          { invoiceId, invoiceNumber, kind, status, submitted },
        ]),
    );
    return {
      ...step,
      invoices: [...invoices.values()].sort(
        (a, b) =>
          INVOICE_KINDS.indexOf(a.kind) - INVOICE_KINDS.indexOf(b.kind) ||
          (a.invoiceNumber ?? '\uffff').localeCompare(b.invoiceNumber ?? '\uffff'),
      ),
      draftKinds: OWN_STEP_KINDS.filter((kind) => drafts(step.id, kind)),
    };
  });
  const first = steps[0]?.id ?? null;
  return { ...review, steps, finalInvoiceStepId: first && drafts(first, 'schlussrechnung') ? first : null };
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
