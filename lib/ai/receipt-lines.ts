import { type PdfTextRow, printedQuantities } from '@/lib/ai/files/pdf-text';
import { AI_RECEIPT_TEXT_MAX, type AiReceiptLine } from '@/lib/ai/thread-types';
import type { PurchaseOrderLine } from '@/lib/inventory/order-schemas';
import { toStoredQuantity } from '@/lib/inventory/stock-facts';
import { getInventoryUnitLabel } from '@/lib/inventory/types';
import { normalizeInventoryUnitInput } from '@/lib/inventory/units';

// The lines of a goods receipt WerkFlow KI proposes (wareneingang_vorschlagen,
// werk-flow/werkflow-planning#544): each Lieferschein position on its order line, in the order's
// unit or the base unit, with every doubt the person should check on the card.

const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

/** One Lieferschein position as the model passes it on from lieferschein_lesen. */
type Position = {
  artikelnummer: string;
  menge: number;
  einheit: string;
  packungsinhalt?: number | undefined;
};

/** An order line's number and text, up to the card's 300 characters: a longer one would make the card unreadable. */
const shortened = (label: string): string =>
  label.length > AI_RECEIPT_TEXT_MAX ? `${label.slice(0, AI_RECEIPT_TEXT_MAX - 1)}…` : label;

/** How many printed quantities a mark names before „und weitere“: a mark stays within the card's 300 characters. */
const PRINTED_SHOWN = 3;

/** Decision 48: where the PDF's text layer prints the position's quantity otherwise, or not at all. */
function printedMarks(rows: readonly PdfTextRow[], position: Position): string[] {
  const printed = printedQuantities(rows, position.artikelnummer, position.einheit);
  const marks =
    printed.rows > 1
      ? ['Die Artikelnummer steht mehrmals im Text des PDFs. Prüf die Menge am Lieferschein.']
      : [];
  if (printed.values.length === 0)
    return [...marks, 'Diese Menge steht nicht im Text des PDFs. Prüf sie am Lieferschein.'];
  if (printed.values.every((value) => value === position.menge)) return marks;
  const shown = printed.values.slice(0, PRINTED_SHOWN).map((value) => number.format(value));
  if (printed.values.length > PRINTED_SHOWN) shown.push('weitere');
  const named = `Im Text des PDFs steht ${shown.join(' und ')} ${position.einheit}, nicht ${number.format(position.menge)}.`;
  // A printed number can be any length: past the card's limit, the mark names only the difference.
  return [
    ...marks,
    named.length <= AI_RECEIPT_TEXT_MAX
      ? named
      : `Im Text des PDFs steht eine andere Menge als ${number.format(position.menge)} ${position.einheit}. Prüf sie am Lieferschein.`,
  ];
}

/** One position as the card proposes it, with its doubts; null with a note when it books nothing. */
export function proposedLine(
  position: Position,
  line: PurchaseOrderLine,
  rows: readonly PdfTextRow[] | null,
): AiReceiptLine | null {
  const { baseUnit, baseQuantity } = line;
  if (!baseUnit || baseQuantity === null || line.quantity <= 0) return null;
  const open = toStoredQuantity(baseQuantity - line.receivedBaseQuantity);
  if (open <= 0) return null;
  const marks: string[] = [];
  const code = normalizeInventoryUnitInput(position.einheit);
  const orderUnit =
    line.unit && line.unit !== baseUnit
      ? { label: line.unitText, factor: toStoredQuantity(baseQuantity / line.quantity) }
      : null;
  let unit: AiReceiptLine['unit'] = orderUnit ? 'bestellt' : 'basis';
  let menge = toStoredQuantity(position.menge);
  if (code !== null && code === baseUnit) unit = 'basis';
  else if (code === null || code !== line.unit) {
    if (position.packungsinhalt) {
      unit = 'basis';
      menge = toStoredQuantity(position.menge * position.packungsinhalt);
      marks.push(
        `Mit dem Packungsinhalt ${number.format(position.packungsinhalt)} umgerechnet. Prüf die Einheit.`,
      );
    } else if (
      code !== null ||
      position.einheit.trim().toLowerCase() !== line.unitText.trim().toLowerCase()
    ) {
      // A unit WerkFlow does not know passes only as the order's own unit text, such as „Stange“.
      marks.push(`Die Einheit „${position.einheit}“ passt nicht zur Bestellung. Prüf die Einheit.`);
    }
  }
  if (rows) marks.push(...printedMarks(rows, position));
  const base = unit === 'bestellt' && orderUnit ? menge * orderUnit.factor : menge;
  if (base > open)
    marks.push(`Mehr als noch offen: ${number.format(open)} ${getInventoryUnitLabel(baseUnit)}.`);
  return {
    orderLineId: line.id,
    label: shortened([line.supplierArticleNumber, line.shortText].filter(Boolean).join(' · ')),
    quantity: menge,
    unit,
    orderUnit,
    baseUnit: getInventoryUnitLabel(baseUnit),
    open,
    marks,
  };
}
