import { formatQuantity } from '@/lib/document-rendering/format';
import { centsToEuroInput, parseEuroCents } from '@/lib/price-catalog/money';
import {
  fitsRemaining,
  openThousandths,
  parseQuantityInput,
  positionAmountCents,
  quantityText,
  remainingThousandths,
  thousandthsOf,
} from './billing-quantities';
import {
  hasFixedPrice,
  isTimeKind,
  type BillingDecision,
  type BillingSource,
  type BillingStep,
  type BillingStepPosition,
  type SaveBillingStepInput,
} from './billing-types';

// The form of one billing step: per source what the office hands on now, how
// much of what remains, and for material, time and travel at which price. A
// correction step hands back parts of the positions of the step it names.

type StepPositionInput = SaveBillingStepInput['positions'][number];

/** „Nicht in diesem Schritt“, or a decision. */
export type RowChoice = 'skip' | BillingDecision;

export type RowForm = { choice: RowChoice; quantity: string; price: string; reason: string };

const IN_ORDER_REASON = 'Im Auftragsumfang enthalten';
const NOT_BILLABLE_REASON = 'Artikel nicht abrechenbar';
const TIME_CORRECTION_REASON = 'Zeitkorrektur';

/** A source's key in the form: kind and id. */
export function sourceKey(source: { kind: string; id: string }): string {
  return `${source.kind}-${source.id}`;
}

export function rowFieldId(key: string, field: 'choice' | 'quantity' | 'price' | 'reason'): string {
  return `billing-${key}-${field}`;
}

/** „7,5“ of thousandths, as the form takes a quantity. */
function quantityInputOf(thousandths: number): string {
  return quantityText(thousandths).replace('.', ',');
}

/** „7,5 m“. */
export function quantityLabel(thousandths: number, unitLabel: string): string {
  return `${formatQuantity(quantityText(thousandths))} ${unitLabel}`;
}

/**
 * What a new step may hand on of the source: for time and travel all that
 * remains, negative after a Zeitkorrektur lowered the approved time, as a
 * credit; for the others `openThousandths`.
 */
export function openOf(source: BillingSource): number {
  return isTimeKind(source.kind)
    ? remainingThousandths(source.available, source.handedOn)
    : openThousandths(source.available, source.handedOn);
}

/** Whether earlier steps handed on more of the source than its lowered use left. */
export function overReviewed(source: BillingSource): boolean {
  return remainingThousandths(source.available, source.handedOn) !== 0 && openOf(source) === 0;
}

/** Billable hours still held at the selected frozen price, in thousandths. */
function heldAtPrice(source: BillingSource, unitPriceCents: number): number {
  return source.heldAtPrices
    .filter(
      (price) =>
        price.unitPriceCents === unitPriceCents &&
        price.priceQuantity === (source.price?.priceQuantity ?? 1) &&
        price.taxRateBasisPoints === source.taxRateBasisPoints,
    )
    .reduce((sum, price) => sum + price.thousandths, 0);
}

function creditExceedsPrice(source: BillingSource, quantity: number, price: number): boolean {
  return isTimeKind(source.kind) && quantity < 0 && -quantity > heldAtPrice(source, price);
}

/**
 * A credit of time a Zeitkorrektur lowered: billed time is taken back first,
 * at most what the steps hold billed at the prefilled price, so the rest stays
 * open at its own; without billed time, excluded time as such.
 */
function creditForm(
  source: BillingSource,
  remaining: number,
): Pick<RowForm, 'choice' | 'quantity' | 'reason'> {
  const held = heldAtPrice(source, source.price?.unitPriceCents ?? 0);
  return held > 0
    ? { choice: 'billable', quantity: quantityInputOf(Math.max(remaining, -held)), reason: '' }
    : {
        choice: 'excluded',
        quantity: quantityInputOf(Math.max(remaining, -source.handedOn.excluded)),
        reason: TIME_CORRECTION_REASON,
      };
}

/**
 * What remains prefilled; material in the order's price or of an unbillable
 * article prefilled as excluded, time a Zeitkorrektur lowered as its credit. A
 * source with nothing open takes no part.
 */
export function initialRowForm(source: BillingSource): RowForm {
  const remaining = openOf(source);
  const price = source.price ? centsToEuroInput(source.price.unitPriceCents) : '';
  if (remaining < 0 && isTimeKind(source.kind)) return { ...creditForm(source, remaining), price };
  const reason =
    remaining === 0
      ? ''
      : source.kind === 'material' && source.inOrder
        ? IN_ORDER_REASON
        : source.notBillable
          ? NOT_BILLABLE_REASON
          : '';
  return {
    choice: reason ? 'excluded' : 'skip',
    quantity: quantityInputOf(remaining),
    price,
    reason,
  };
}

type Parsed<Value> = { ok: true; value: Value } | { ok: false; errors: Record<string, string> };

function rowPriceCents(source: BillingSource, form: RowForm): number | null | undefined {
  return hasFixedPrice(source.kind) ? source.price?.unitPriceCents : parseEuroCents(form.price);
}

/**
 * The net amount a billable row adds to the step, time's against what `steps`
 * hold at its price as the save values it; null while the save would refuse
 * its quantity or price.
 */
export function rowAmountCents(
  source: BillingSource,
  form: RowForm,
  steps: readonly BillingStep[] = [],
): number | null {
  const quantity = parseQuantityInput(form.quantity);
  const price = rowPriceCents(source, form);
  if (
    form.choice !== 'billable' ||
    quantity === null ||
    !fitsRemaining(quantity, openOf(source)) ||
    price === null ||
    price === undefined ||
    creditExceedsPrice(source, quantity, price)
  )
    return null;
  const priceQuantity = source.price?.priceQuantity ?? 1;
  if (isTimeKind(source.kind))
    return timePositionAmountCents(
      steps,
      { sourceKind: source.kind, sourceId: source.id, decision: 'billable' },
      quantity,
      { unitPriceCents: price, priceQuantity },
    );
  return positionAmountCents(quantity, { amountCents: price, priceQuantity });
}

/** The step's positions, or each field's sentence. */
export function parseStepForm(
  sources: readonly BillingSource[],
  forms: Readonly<Record<string, RowForm>>,
): Parsed<StepPositionInput[]> {
  const errors: Record<string, string> = {};
  const positions: StepPositionInput[] = [];
  for (const source of sources) {
    const key = sourceKey(source);
    const form = forms[key];
    const remaining = openOf(source);
    // A source with nothing open shows no controls and takes no part, whatever its form holds.
    if (!form || form.choice === 'skip' || remaining === 0) continue;
    const quantity = parseQuantityInput(form.quantity);
    const price = rowPriceCents(source, form);
    if (quantity === null || !fitsRemaining(quantity, remaining)) {
      errors[rowFieldId(key, 'quantity')] =
        `Gib eine Menge bis ${quantityLabel(remaining, source.unitLabel)} an.`;
    }
    if (price === null || price === undefined) errors[rowFieldId(key, 'price')] = 'Gib einen Preis an.';
    if (
      form.choice === 'billable' &&
      quantity !== null &&
      price !== null &&
      price !== undefined &&
      creditExceedsPrice(source, quantity, price)
    )
      errors[rowFieldId(key, 'quantity')] =
        `Zu diesem Preis kannst du höchstens ${quantityLabel(heldAtPrice(source, price), source.unitLabel)} zurücknehmen.`;
    if (form.choice === 'excluded' && !form.reason.trim())
      errors[rowFieldId(key, 'reason')] = 'Gib einen Grund an.';
    if (quantity === null || price === null || price === undefined) continue;
    positions.push({
      sourceKind: source.kind,
      sourceId: source.id,
      quantity: quantityText(quantity),
      decision: form.choice,
      reason: form.choice === 'excluded' ? form.reason.trim() : null,
      unitPriceCents: price,
      priceQuantity: source.price?.priceQuantity ?? 1,
    });
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: positions };
}

/**
 * „Alles Offene abrechnen“ on a work: a new step of everything that remains,
 * each source as the review page prefills it, and a source the page leaves to
 * the office („Nicht in diesem Schritt“) handed on as billable at its
 * prefilled price. Refused where the page would refuse the prefill: for a
 * missing price, or for another field the office has to settle there.
 */
export function remainingStepPositions(
  sources: readonly BillingSource[],
):
  | { ok: true; value: StepPositionInput[] }
  | { ok: false; reason: 'billing_price_missing' | 'billing_needs_review' } {
  const forms: Record<string, RowForm> = {};
  for (const source of sources) {
    const form = initialRowForm(source);
    forms[sourceKey(source)] = form.choice === 'skip' ? { ...form, choice: 'billable' } : form;
  }
  const parsed = parseStepForm(sources, forms);
  if (parsed.ok) return parsed;
  const priceMissing = sources.some((source) =>
    Boolean(parsed.errors[rowFieldId(sourceKey(source), 'price')]),
  );
  return { ok: false, reason: priceMissing ? 'billing_price_missing' : 'billing_needs_review' };
}

/** What a position still holds after the corrections of its step: quantity in thousandths and amount. */
export function heldBalance(
  steps: readonly BillingStep[],
  step: BillingStep,
  position: BillingStepPosition,
): { thousandths: number; amountCents: number } {
  const corrections = steps
    .filter((candidate) => candidate.correctsStepId === step.id)
    .flatMap((correction) => correction.positions)
    .filter(
      (candidate) =>
        candidate.sourceKind === position.sourceKind &&
        candidate.sourceId === position.sourceId &&
        candidate.decision === position.decision,
    );
  return {
    thousandths: corrections.reduce(
      (sum, part) => sum + thousandthsOf(part.quantity),
      thousandthsOf(position.quantity),
    ),
    amountCents: corrections.reduce((sum, part) => sum + part.amountCents, position.amountCents),
  };
}

/**
 * What a time or travel position of `thousandths` at `price` amounts to, new,
 * a credit or a correction alike:
 * what the work's steps then hold of its source and decision at that price,
 * valued once by the line rule, less what they held. Credits and additions in
 * parts add up to the amount of their total: 0,05 h at 1 € bill 5 ct, and two
 * credits of 0,025 h take back 2 and 3 ct, not 3 and 3.
 */
export function timePositionAmountCents(
  steps: readonly BillingStep[],
  position: { sourceKind: string; sourceId: string; decision: string },
  thousandths: number,
  price: { unitPriceCents: number; priceQuantity: BillingStepPosition['priceQuantity'] },
): number {
  const held = steps
    .flatMap((step) => step.positions)
    .filter(
      (candidate) =>
        candidate.sourceKind === position.sourceKind &&
        candidate.sourceId === position.sourceId &&
        candidate.decision === position.decision &&
        candidate.unitPriceCents === price.unitPriceCents &&
        candidate.priceQuantity === price.priceQuantity,
    );
  const value = (total: number) =>
    positionAmountCents(total, { amountCents: price.unitPriceCents, priceQuantity: price.priceQuantity });
  const heldThousandths = held.reduce((sum, candidate) => sum + thousandthsOf(candidate.quantity), 0);
  const heldCents = held.reduce((sum, candidate) => sum + candidate.amountCents, 0);
  return value(heldThousandths + thousandths) - heldCents;
}

/** What a correction hands back of each position of the corrected step, as negative quantities. */
export function parseCorrectionForm(
  steps: readonly BillingStep[],
  step: BillingStep,
  handBack: Readonly<Record<string, string>>,
): Parsed<{ positionId: string; quantity: string }[]> {
  const errors: Record<string, string> = {};
  const parsed: { positionId: string; quantity: string }[] = [];
  for (const position of step.positions) {
    const text = handBack[position.id]?.trim() ?? '';
    if (!text) continue;
    const held = heldBalance(steps, step, position).thousandths;
    const quantity = parseQuantityInput(text);
    // A hand-back moves toward zero, at most by what the position still holds.
    if (quantity === null || !fitsRemaining(quantity, held)) {
      errors[rowFieldId(position.id, 'quantity')] =
        `Gib eine Menge bis ${quantityLabel(held, position.unitLabel)} an.`;
      continue;
    }
    parsed.push({ positionId: position.id, quantity: quantityText(-quantity) });
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: parsed };
}
