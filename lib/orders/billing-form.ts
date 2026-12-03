import { formatQuantity } from '@/lib/document-rendering/format';
import { centsToEuroInput, parseEuroCents } from '@/lib/price-catalog/money';
import {
  fitsRemaining,
  parseQuantityInput,
  positionAmountCents,
  quantityText,
  remainingThousandths,
  thousandthsOf,
} from './billing-quantities';
import type {
  BillingDecision,
  BillingSource,
  BillingStep,
  BillingStepPosition,
  SaveBillingStepInput,
} from './billing-types';

// The form of one billing step: per source what the office hands on now, how
// much of what remains, and for material at which price. A correction step
// hands back parts of the positions of the step it names.

type StepPositionInput = SaveBillingStepInput['positions'][number];

/** „Nicht in diesem Schritt“, or a decision. */
export type RowChoice = 'skip' | BillingDecision;

export type RowForm = { choice: RowChoice; quantity: string; price: string; reason: string };

const IN_ORDER_REASON = 'Im Auftragsumfang enthalten';
const NOT_BILLABLE_REASON = 'Artikel nicht abrechenbar';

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
 * What remains prefilled; material in the order's price or of an unbillable
 * article prefilled as excluded. A source with nothing left takes no part.
 */
export function initialRowForm(source: BillingSource): RowForm {
  const remaining = remainingThousandths(source.available, source.handedOn);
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
    price: source.price ? centsToEuroInput(source.price.unitPriceCents) : '',
    reason,
  };
}

type Parsed<Value> = { ok: true; value: Value } | { ok: false; errors: Record<string, string> };

function rowPriceCents(source: BillingSource, form: RowForm): number | null | undefined {
  return source.kind === 'material' ? parseEuroCents(form.price) : source.price?.unitPriceCents;
}

/** The net amount a billable row adds to the step; null while it does not read or nothing of it remains. */
export function rowAmountCents(source: BillingSource, form: RowForm): number | null {
  const quantity = parseQuantityInput(form.quantity);
  const price = rowPriceCents(source, form);
  if (
    form.choice !== 'billable' ||
    remainingThousandths(source.available, source.handedOn) === 0 ||
    quantity === null ||
    price === null ||
    price === undefined
  )
    return null;
  return positionAmountCents(quantity, {
    amountCents: price,
    priceQuantity: source.price?.priceQuantity ?? 1,
  });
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
    const remaining = remainingThousandths(source.available, source.handedOn);
    // A source with nothing left shows no controls and takes no part, whatever its form holds.
    if (!form || form.choice === 'skip' || remaining === 0) continue;
    const quantity = parseQuantityInput(form.quantity);
    const price = rowPriceCents(source, form);
    if (quantity === null || !fitsRemaining(quantity, remaining)) {
      errors[rowFieldId(key, 'quantity')] =
        `Gib eine Menge bis ${quantityLabel(remaining, source.unitLabel)} an.`;
    }
    if (price === null || price === undefined) errors[rowFieldId(key, 'price')] = 'Gib einen Preis an.';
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

/** What a position still holds after the corrections of its step: quantity in thousandths, amount and cost. */
export function heldBalance(
  steps: readonly BillingStep[],
  step: BillingStep,
  position: BillingStepPosition,
): { thousandths: number; amountCents: number; costCents: number | null } {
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
    costCents:
      position.costCents === null
        ? null
        : corrections.reduce((sum, part) => sum + (part.costCents ?? 0), position.costCents),
  };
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
