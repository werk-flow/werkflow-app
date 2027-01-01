import { formatEuroCents, formatQuantity } from '@/lib/document-rendering/format';
import { unitShortLabelOrStored } from '@/lib/inventory/article-terms-format';
import { tradeUnitOf } from '@/lib/inventory/trade-unit-codes';
import { getInventoryUnitLabel } from '@/lib/inventory/types';
import { normalizeInventoryUnitInput } from '@/lib/inventory/units';
import type { SupplierInvoiceComparison } from './comparison-read';

type Line = SupplierInvoiceComparison['lines'][number];
type Code = Line['findings'][number];
type InvoiceLink = { prefix: string; id: string; label: string };
type Finding = { code: Code; text: string; review: boolean; links: InvoiceLink[] };
type ComparisonDescription = {
  rows: { line: Line; findings: Finding[]; billedLinks: InvoiceLink[] }[];
  agreementLinks: InvoiceLink[];
  deviationCount: number;
  heading: string | null;
  agreement: string | null;
  noOrder: string | null;
};

/**
 * A decision raises the record's version and keeps its values, so only a later revision proves that the
 * comparison describes other values than the ones on screen.
 */
export function currentComparison(
  answer: SupplierInvoiceComparison | null,
  version: number,
): SupplierInvoiceComparison | null {
  return answer?.lines.some((line) => line.invoice_version > version) ? null : answer;
}

function known<T>(value: T | null): T {
  if (value === null) throw new Error('incomplete_invoice_comparison');
  return value;
}

// Align the decimal points before subtraction. The server decides the direction
// and the amounts due. These digits only describe a difference on one basis.
function difference(left: string, right: string): string {
  const scale = Math.max(left.split('.')[1]?.length ?? 0, right.split('.')[1]?.length ?? 0);
  const aligned = (value: string) => {
    const [whole = '', fraction = ''] = value.split('.');
    return BigInt(whole + fraction.padEnd(scale, '0'));
  };
  const delta = aligned(left) - aligned(right);
  const digits = (delta < 0 ? -delta : delta).toString().padStart(scale + 1, '0');
  return scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
}

export function comparisonQuantityText(value: string): string {
  const [whole = '', decimals = ''] = value.split('.');
  const fraction = decimals.replace(/0+$/, '');
  return formatQuantity(whole) + (fraction ? `,${fraction}` : '');
}

export function decimalPriceText(cents: string): string {
  const [whole = '', decimals = ''] = cents.replace(/^-/, '').split('.');
  const digits = whole.padStart(3, '0');
  return `${cents.startsWith('-') ? '-' : ''}${formatQuantity(digits.slice(0, -2))},${digits.slice(-2)}${decimals.replace(/0+$/, '')} €`;
}

export function countedUnitLabel(line: Line): string {
  if (line.counted_in === 'order_unit') return known(line.order_unit);
  const base = known(line.base_unit);
  return base === 'piece' ? getInventoryUnitLabel(base) : unitShortLabelOrStored(base);
}

function priceFinding(line: Line, higher: boolean): string {
  const invoice = known(line.unit_price_cents);
  const order = known(line.order_price_cents);
  const orderUnit = known(line.order_unit);
  const unit = countedUnitLabel(line);
  const per = comparisonQuantityText(line.price_quantity);
  const orderedPer = formatQuantity(String(known(line.order_price_quantity)));
  const orderedCode = normalizeInventoryUnitInput(orderUnit) ?? tradeUnitOf(orderUnit).unit;
  const sameUnit = line.counted_in === 'order_unit' || orderedCode === line.base_unit;
  const basis = per === '1' ? unit : `${per} ${unit}`;
  if (sameUnit && per === orderedPer) {
    const amount = decimalPriceText(difference(invoice, String(order)));
    return `${amount} je ${basis} ${higher ? 'teurer' : 'günstiger'} als bestellt`;
  }
  const orderedBasis = orderedPer === '1' ? orderUnit : `${orderedPer} ${orderUnit}`;
  const direction = higher ? 'Teurer als bestellt' : 'Günstiger als bestellt';
  return `${direction} (${decimalPriceText(invoice)} je ${basis} statt ${formatEuroCents(order)} je ${orderedBasis})`;
}

function comparisonFindingText(line: Line, code: Exclude<Code, 'no_order'>): string {
  switch (code) {
    case 'order_not_placed':
      return line.order_state === 'storniert'
        ? 'Die Bestellung ist storniert'
        : 'Die Bestellung ist noch ein Warenkorb';
    case 'price_higher':
    case 'price_lower':
      return priceFinding(line, code === 'price_higher');
    case 'more_than_ordered':
    case 'more_than_received':
    case 'less_than_received': {
      const compared = code === 'more_than_ordered' ? line.ordered_quantity : line.received_quantity;
      const amount = comparisonQuantityText(difference(known(line.invoiced_quantity), known(compared)));
      const quantity = `${amount} ${countedUnitLabel(line)}`;
      if (code === 'less_than_received') return `${quantity} noch nicht berechnet`;
      return `${quantity} mehr berechnet als ${code === 'more_than_ordered' ? 'bestellt' : 'geliefert'}`;
    }
    case 'article_not_on_order':
      return 'Steht nicht in der Bestellung';
    case 'order_line_ambiguous':
      return 'Passt zu mehreren Positionen der Bestellung';
    case 'unit_not_convertible':
      return 'Einheit passt nicht zur Bestellung, Menge bitte selbst vergleichen';
    case 'invoiced_quantity_unknown':
      return 'Berechnete Menge unklar, bitte selbst vergleichen';
    case 'received_quantity_unknown':
      return 'Gelieferte Menge unklar, bitte selbst vergleichen';
    case 'price_unknown':
      return 'Kein Preis zum Vergleichen';
    default: {
      const exhaustive: never = code;
      return exhaustive;
    }
  }
}

function unmatchedText(lines: Line[], references: (string | null)[]): string | null {
  const missing = lines.filter((line) => line.findings.includes('no_order'));
  if (!missing.length) return null;
  const next =
    'Gibt es eine Bestellung in WerkFlow, ordne sie zu. Dann siehst du, ob Mengen und Preise stimmen.';
  if (missing.length < lines.length) {
    const positions = missing.map((line) => String(line.line_position));
    const list = new Intl.ListFormat('de').format(positions);
    return `Für ${missing.length === 1 ? 'Position' : 'die Positionen'} ${list} wurde keine Bestellung gefunden. ${next}`;
  }
  const numbers = new Set(references.filter(Boolean));
  if (numbers.size > 1) return 'Für diese Positionen wurde keine Bestellung gefunden. ' + next;
  const [statedOrderNumber] = numbers;
  const start = statedOrderNumber
    ? `Die Bestellung ${statedOrderNumber} gibt es in WerkFlow nicht.`
    : 'Auf der Rechnung steht keine Bestellnummer.';
  return `${start} ${next}`;
}

function agreementText(count: number, total: number): string | null {
  if (!count) return null;
  const all = count === total;
  const subject =
    count === 1
      ? all
        ? 'Die Position stimmt'
        : '1 weitere Position stimmt'
      : all
        ? `Alle ${count} Positionen stimmen`
        : `${count} weitere Positionen stimmen`;
  return `${subject} mit Bestellung und Lieferung überein.`;
}

/** The stated number comes from the invoice. The comparison only names matched orders. */
export function describeComparison(
  comparison: SupplierInvoiceComparison,
  statedOrderNumber: string | null,
  lineNumbers: (string | null)[] = [],
): ComparisonDescription {
  const { lines, other_invoices } = comparison;
  const numbers = new Map(other_invoices.map((other) => [other.id, other.invoice_number]));
  const rows: ComparisonDescription['rows'] = [];
  let deviationCount = 0;
  let matching = 0;
  const matchingIds = new Set<string>();
  const invoiceLinks = (ids: string[], prefix = ', zusammen mit ') =>
    ids.map((id, index) => ({
      prefix: index === 0 ? prefix : ', ',
      id,
      label: numbers.get(id) ?? 'Rechnung ohne Nummer',
    }));
  for (const line of lines) {
    const ids = line.other_invoice_ids ?? [];
    if (!line.findings.length) {
      matching++;
      for (const id of ids) matchingIds.add(id);
      continue;
    }
    let billedLinks = invoiceLinks(ids);
    const findings: Finding[] = [];
    for (const code of line.findings) {
      if (code === 'no_order') continue;
      const review = code !== 'price_unknown' && code !== 'less_than_received' && code !== 'price_lower';
      const combined =
        code === 'more_than_received' ||
        code === 'more_than_ordered' ||
        code === 'less_than_received' ||
        code === 'unit_not_convertible' ||
        code === 'invoiced_quantity_unknown';
      const links = combined ? billedLinks : [];
      if (combined) billedLinks = [];
      findings.push({ code, text: comparisonFindingText(line, code), review, links });
    }
    if (findings.some((finding) => finding.review)) deviationCount++;
    if (findings.length) rows.push({ line, findings, billedLinks });
  }
  return {
    rows,
    deviationCount,
    heading:
      lines.length === 1 && deviationCount
        ? '1 Position weicht ab'
        : deviationCount
          ? `${deviationCount} von ${lines.length} Positionen ${deviationCount === 1 ? 'weicht' : 'weichen'} ab`
          : null,
    agreement: agreementText(matching, lines.length),
    agreementLinks: invoiceLinks([...matchingIds], 'Zusammen berechnet mit '),
    noOrder: unmatchedText(
      lines,
      lineNumbers.length ? lineNumbers.map((n) => n ?? statedOrderNumber) : [statedOrderNumber],
    ),
  };
}
