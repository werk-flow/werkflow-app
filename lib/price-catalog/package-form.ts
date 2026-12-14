import {
  emptyLine,
  parsePricedLine,
  parseQuantity,
  quantityInput,
  type DraftLineForm,
} from '@/lib/invoices/draft-form';
import { isInventoryUnitCode } from '@/lib/inventory/units';
import type { PackageLineInput, SavePackageInput } from './action-schemas';
import { centsToEuroInput } from './money';
import { MAX_PACKAGE_LINES, type PackageLineKind, type PackageListEntry } from './packages';

// The Paket dialog's text state and its parse into the lines a save sends.
// A catalog line needs its article or Leistung and a quantity; a free line is
// read as an invoice line is (parsePricedLine) and needs a unit of the list.
// Each refusal is a German sentence keyed by the control's id, so the dialog
// marks the field and focuses the first (focusFirstInvalidField). The server
// parses the same limits again (action-schemas.ts).

/** A line as the dialog holds it: an invoice line's text fields, its kind and its article or Leistung. */
export type PackageLineForm = DraftLineForm & {
  kind: PackageLineKind;
  /** The article or Leistung; empty until the office picks one, and for a free line. */
  entryId: string;
};

export type PackageForm = { name: string; lines: PackageLineForm[] };

export const PACKAGE_NAME_FIELD = 'package-name';
/** The „Zeile hinzufügen“ control, which takes the focus while the Paket has no line. */
export const PACKAGE_ADD_LINE_FIELD = 'package-add-line';

type LineField = 'entry' | 'quantity' | 'name' | 'price' | 'unit';

/** The control id of a line's field. */
export function packageLineFieldId(index: number, field: LineField): string {
  return `package-line-${index}-${field}`;
}

/** A new line of a kind: one piece at the standard rate. */
export function emptyPackageLine(key: string, kind: PackageLineKind): PackageLineForm {
  return { ...emptyLine(key), kind, entryId: '' };
}

/** The dialog's text of a Paket's newest version, or of a new Paket. */
export function packageFormOf(entry: PackageListEntry | null): PackageForm {
  if (!entry) return { name: '', lines: [emptyPackageLine('new-0', 'leistung')] };
  return {
    name: entry.name,
    lines: entry.lines.map((line, index) => ({
      ...emptyPackageLine(`stored-${index}`, line.kind),
      entryId: line.entryId ?? '',
      name: line.kind === 'free' ? line.name : '',
      description: line.description,
      quantity: quantityInput(line.quantity),
      unit: line.unit,
      price: line.unitPriceCents === null ? '' : centsToEuroInput(line.unitPriceCents),
      taxRateBasisPoints: line.taxRateBasisPoints ?? 1900,
    })),
  };
}

function parsePackageLine(
  line: PackageLineForm,
  index: number,
  errors: Record<string, string>,
): PackageLineInput | null {
  const fieldId = (field: LineField) => packageLineFieldId(index, field);
  if (line.kind === 'free') {
    const lineErrors: Record<string, string> = {};
    const values = parsePricedLine(line, fieldId, lineErrors);
    const unitKnown = isInventoryUnitCode(line.unit);
    if (!unitKnown) lineErrors[fieldId('unit')] = 'Wähle eine Einheit.';
    // In the order the fields show, so the first one at fault takes the focus.
    for (const field of ['name', 'quantity', 'unit', 'price'] as const) {
      const sentence = lineErrors[fieldId(field)];
      if (sentence) errors[fieldId(field)] = sentence;
    }
    if (!values || !unitKnown) return null;
    const { name, description, unit, quantity, unitPriceCents, taxRateBasisPoints } = values;
    return { kind: 'free', name, description, unit, quantity, unitPriceCents, taxRateBasisPoints };
  }
  if (!line.entryId) {
    errors[fieldId('entry')] = line.kind === 'article' ? 'Wähle einen Artikel.' : 'Wähle eine Leistung.';
  }
  const quantity = parseQuantity(line.quantity);
  if (quantity === null) errors[fieldId('quantity')] = 'Gib die Menge an, höchstens drei Nachkommastellen.';
  if (!line.entryId || quantity === null) return null;
  return line.kind === 'article'
    ? { kind: 'article', articleId: line.entryId, quantity }
    : { kind: 'leistung', leistungId: line.entryId, quantity };
}

export type ParsedPackage =
  | { ok: true; value: Pick<SavePackageInput, 'name' | 'lines'> }
  | { ok: false; errors: Record<string, string> };

/** The name and lines of the dialog's text, or a sentence per field at fault. */
export function parsePackageForm(form: PackageForm): ParsedPackage {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  if (!name) errors[PACKAGE_NAME_FIELD] = 'Gib dem Paket einen Namen.';
  if (form.lines.length === 0) errors[PACKAGE_ADD_LINE_FIELD] = 'Füge mindestens eine Zeile hinzu.';
  if (form.lines.length > MAX_PACKAGE_LINES) {
    errors[PACKAGE_ADD_LINE_FIELD] = `Ein Paket hat höchstens ${String(MAX_PACKAGE_LINES)} Zeilen.`;
  }
  const lines = form.lines.map((line, index) => parsePackageLine(line, index, errors));
  const parsed = lines.filter((line) => line !== null);
  return Object.keys(errors).length > 0
    ? { ok: false, errors }
    : { ok: true, value: { name, lines: parsed } };
}

/** The sentence of a save that failed for no reason the server named. */
export const PACKAGE_SAVE_FAILED = 'Das Paket konnte nicht gespeichert werden. Versuche es erneut.';

/** The sentences of the save's refusals; the shared codes keep their sentence (describeFailure). */
export const PACKAGE_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  save_failed: PACKAGE_SAVE_FAILED,
  invalid_input: 'Eine Angabe passt nicht. Prüfe Mengen und Preise und speichere erneut.',
  package_changed:
    'Jemand hat das Paket gerade geändert. Schließe den Dialog und öffne das Paket neu, deine Eingaben gehen dabei verloren.',
  package_not_found: 'Das Paket gibt es nicht mehr.',
  article_not_found: 'Einen gewählten Artikel gibt es nicht mehr. Wähle einen anderen.',
  leistung_not_found: 'Eine gewählte Leistung gibt es nicht mehr. Wähle eine andere.',
};
