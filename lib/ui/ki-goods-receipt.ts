import type { AiReceiptLine, AiReceiptUnit } from '@/lib/ai/thread-types';
import { parseBoundedDecimalInput } from '@/lib/ui/decimal';

// The person's correction of a goods receipt WerkFlow KI proposed (werk-flow/werkflow-planning#544):
// only quantity and unit of the card's own lines, in their order. The server and the database
// check the same again.

/** A quantity as the card shows and prefills it: German, up to three decimals, no grouping. */
export const receiptQuantity = (value: number): string =>
  new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3, useGrouping: false }).format(value);

/** One line as the person set it: the typed quantity and the chosen unit. */
export type ReceiptLineInput = { quantity: string; unit: AiReceiptUnit };

/**
 * What the person changed on each waiting goods receipt, by approval and order line. Its holder keeps it
 * outside the card, which unmounts while the timeline scrolls it out of view.
 */
export type ReceiptEdits = Readonly<Record<string, Readonly<Record<string, ReceiptLineInput>>>>;

/** The lines as proposed, before the person changed anything. */
export function proposedInputs(lines: readonly AiReceiptLine[]): Record<string, ReceiptLineInput> {
  return Object.fromEntries(
    lines.map((line) => [line.orderLineId, { quantity: receiptQuantity(line.quantity), unit: line.unit }]),
  );
}

/**
 * What the decision sends: null when nothing changed, the whole line set with
 * the person's quantities and units when something did, or 'invalid' when a
 * quantity is no positive number with at most three decimals, below a billion.
 */
export function receiptCorrection(
  lines: readonly AiReceiptLine[],
  inputs: Readonly<Record<string, ReceiptLineInput>>,
): Array<{ bestellpositionId: string; menge: number; einheit: AiReceiptUnit }> | null | 'invalid' {
  const corrected = lines.map((line) => {
    const input = inputs[line.orderLineId];
    const menge = input ? parseBoundedDecimalInput(input.quantity, 3) : line.quantity;
    return { bestellpositionId: line.orderLineId, menge, einheit: input?.unit ?? line.unit };
  });
  const valid = corrected.flatMap((line) =>
    typeof line.menge === 'number' && line.menge > 0 && line.menge < 1_000_000_000
      ? [{ ...line, menge: line.menge }]
      : [],
  );
  if (valid.length !== lines.length) return 'invalid';
  const changed = valid.some(
    (line, index) => line.menge !== lines[index]?.quantity || line.einheit !== lines[index]?.unit,
  );
  return changed ? valid : null;
}
