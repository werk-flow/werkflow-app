import { isValidIsoDate } from '@/lib/calendar/date-range';
import { parseEuroCents } from '@/lib/price-catalog/money';
import { normalizeOptionalText } from '@/lib/validation/text';
import { isUuid } from '@/lib/validation/uuid';
import type { SupplierInvoiceTax, SupplierInvoiceValues } from './model';
import type { InvoiceRecord } from './record-schema';

type PrintedPairs = {
  rate: 'multiple';
  gross: string;
  net19: string;
  tax19: string;
  net7: string;
  tax7: string;
};
type AmountInput = { gross: string; rate: '19' | '7' | 'AE' } | PrintedPairs;
type Saved = InvoiceRecord['values'];

/** Only changed fields. Omit amounts to keep all figures as printed, including signed amounts. */
export type InvoiceEdits = {
  supplier?: { id: string | null } | { name: string } | { matchVat: true };
  kind?: SupplierInvoiceValues['kind'];
  invoiceNumber?: string;
  issueDate?: string;
  dueDate?: string;
  skontoUntil?: string;
  serviceStart?: string;
  serviceEnd?: string;
  orderNumber?: string;
  sellerVatId?: string;
  prepaid?: string;
  amounts?: AmountInput;
};
type Errors = Partial<Record<Exclude<keyof InvoiceEdits, 'amounts'> | keyof PrintedPairs, string>>;
type Supplier =
  | { supplier_id: string | null; supplier_proposed: boolean }
  | { supplier_name: string; supplier_proposed: false }
  | { supplier_id?: never; supplier_name?: never };
type Revision = SupplierInvoiceValues & { skonto_until: string | null } & Supplier;
type InvoiceRevisionResult = { ok: true; values: Revision } | { ok: false; errors: Errors };

function supplierOf(saved: Saved, choice: InvoiceEdits['supplier'], errors: Errors): Supplier {
  if (!choice && saved) return { supplier_id: saved.supplier_id, supplier_proposed: saved.supplier_proposed };
  if (choice && 'name' in choice) {
    const name = choice.name.trim();
    if (!name || name.length > 300)
      errors.supplier = 'Gib einen Lieferantennamen mit höchstens 300 Zeichen ein.';
    return { supplier_name: name, supplier_proposed: false };
  }
  if (choice && 'id' in choice) {
    if (choice.id === null ? !saved : !isUuid(choice.id)) errors.supplier = 'Wähle einen Lieferanten aus.';
    return { supplier_id: choice.id, supplier_proposed: false };
  }
  if (!saved) errors.supplier = 'Wähle einen Lieferanten aus.';
  // Omitting both keys deliberately asks the database to match by VAT id.
  return {};
}

type DateField = 'issueDate' | 'dueDate' | 'skontoUntil' | 'serviceStart' | 'serviceEnd';
function invoiceDay(
  text: string | undefined,
  previous: string | null | undefined,
  field: DateField,
  errors: Errors,
): string | null {
  if (text === undefined) return previous ?? null;
  const value = text.trim();
  if (!value) return null;
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  const iso = german ? `${german[3]}-${german[2]?.padStart(2, '0')}-${german[1]?.padStart(2, '0')}` : value;
  if (isValidIsoDate(iso)) return iso;
  errors[field] = 'Gib ein gültiges Datum ein, zum Beispiel 31.01.2027.';
  return null;
}

type MoneyField = 'gross' | 'prepaid' | 'net19' | 'tax19' | 'net7' | 'tax7';
function typedInvoiceAmount(text: string, field: MoneyField, errors: Errors): number | null {
  if (!text.trim()) return null;
  const cents = parseEuroCents(text, Number.MAX_SAFE_INTEGER);
  if (cents == null)
    errors[field] = text.trim().startsWith('-')
      ? 'Trage den Betrag ohne Minus ein.'
      : 'Gib den Betrag als Zahl ein, etwa 1234,50.';
  return cents ?? null;
}

function printedRows(input: PrintedPairs, errors: Errors): SupplierInvoiceTax[] {
  const rows: SupplierInvoiceTax[] = [];
  for (const [netField, taxField, points] of [
    ['net19', 'tax19', 1900],
    ['net7', 'tax7', 700],
  ] as const) {
    const net = typedInvoiceAmount(input[netField], netField, errors);
    const tax = typedInvoiceAmount(input[taxField], taxField, errors);
    if (net === null && tax === null) continue;
    if (net === null || tax === null) {
      errors[net === null ? netField : taxField] ??= 'Trage für diesen Satz Netto und USt. ein.';
      continue;
    }
    rows.push({ tax_category: 'S', tax_rate_basis_points: points, net_cents: net, tax_cents: tax });
  }
  if (!rows.length) errors.rate ??= 'Trage die Beträge je Satz ein.';
  return rows;
}

// Gross is nonnegative, including on a credit note. Adding half the divisor rounds a tie away from zero.
function singleRow(gross: number, rate: '19' | '7' | 'AE'): SupplierInvoiceTax {
  if (rate === 'AE')
    return { tax_category: 'AE', tax_rate_basis_points: null, net_cents: gross, tax_cents: 0 };
  const points = rate === '19' ? 1900 : 700;
  const divisor = BigInt(10000 + points);
  const net = Number((BigInt(gross) * BigInt(10000) + divisor / BigInt(2)) / divisor);
  return { tax_category: 'S', tax_rate_basis_points: points, net_cents: net, tax_cents: gross - net };
}

function editableTaxes(rows: SupplierInvoiceTax[]): boolean {
  return rows.every(
    (row) =>
      (row.tax_category === 'S' &&
        (row.tax_rate_basis_points === 1900 || row.tax_rate_basis_points === 700)) ||
      (rows.length === 1 && row.tax_category === 'AE' && row.tax_rate_basis_points === null),
  );
}

function revisionAmounts(saved: Saved, input: AmountInput | undefined, errors: Errors) {
  if (!input) {
    if (!saved) errors.gross = 'Trage den Bruttobetrag ein.';
    return {
      gross_cents: saved?.gross_cents ?? null,
      net_cents: saved?.net_cents ?? null,
      tax_cents: saved?.tax_cents ?? null,
      taxes: saved?.taxes ?? [],
    };
  }
  if (saved && !editableTaxes(saved.taxes))
    errors.rate = 'Diese Steueraufteilung lässt sich hier nicht ändern. Lass die Beträge unverändert.';
  const gross = typedInvoiceAmount(input.gross, 'gross', errors);
  if (gross === null) errors.gross ??= 'Trage den Bruttobetrag ein.';
  const taxes = input.rate === 'multiple' ? printedRows(input, errors) : [singleRow(gross ?? 0, input.rate)];
  const net = taxes.reduce((sum, row) => sum + row.net_cents, 0);
  const tax = taxes.reduce((sum, row) => sum + row.tax_cents, 0);
  // All typed parts are nonnegative. A sum above the safe range exceeds every accepted gross.
  if (
    gross !== null &&
    net + tax !== gross &&
    !errors.rate &&
    !errors.net19 &&
    !errors.tax19 &&
    !errors.net7 &&
    !errors.tax7
  )
    errors.gross = 'Netto und USt. ergeben nicht den Bruttobetrag. Prüfe die Beträge je Satz.';
  return { gross_cents: gross, net_cents: net, tax_cents: tax, taxes };
}

function editedText(text: string | undefined, previous: string | null | undefined) {
  return text === undefined ? (previous ?? null) : normalizeOptionalText(text);
}

export function invoiceNumberProblem(saved: Saved, edit: string | undefined): string | undefined {
  if (saved && edit === undefined) return;
  return normalizeOptionalText(edit) ? undefined : 'Trage die Rechnungsnummer ein.';
}

/** Build review_supplier_invoice's p_values from the authorized snapshot and parsed edits only. */
export function buildInvoiceRevision(saved: Saved, edits: InvoiceEdits): InvoiceRevisionResult {
  const errors: Errors = {};
  const supplier = supplierOf(saved, edits.supplier, errors);
  const kind = edits.kind ?? saved?.kind ?? 'invoice';
  const invoiceNumber = editedText(edits.invoiceNumber, saved?.invoice_number);
  const numberProblem = invoiceNumberProblem(saved, edits.invoiceNumber);
  if (numberProblem) errors.invoiceNumber = numberProblem;
  const issueDate = invoiceDay(edits.issueDate, saved?.issue_date, 'issueDate', errors);
  if (!issueDate && (!saved || edits.issueDate !== undefined))
    errors.issueDate ??= 'Trage das Rechnungsdatum ein.';
  const dueDate =
    kind === 'credit_note' && (!saved || edits.kind !== undefined || edits.dueDate !== undefined)
      ? null
      : invoiceDay(edits.dueDate, saved?.due_date, 'dueDate', errors);
  const skontoUntil = invoiceDay(edits.skontoUntil, saved?.skonto_until, 'skontoUntil', errors);
  const start = invoiceDay(edits.serviceStart, saved?.service_start, 'serviceStart', errors);
  const end = invoiceDay(edits.serviceEnd, saved?.service_end, 'serviceEnd', errors);
  if (start && end && start > end)
    errors.serviceEnd = 'Das Ende der Leistung liegt vor dem Beginn. Prüfe den Zeitraum.';
  const amounts = revisionAmounts(saved, edits.amounts, errors);
  if (edits.kind === 'credit_note' && saved?.kind === 'invoice' && (amounts.gross_cents ?? 0) < 0)
    errors.gross = 'Trage den Betrag ohne Minus ein.';
  const prepaid =
    edits.prepaid === undefined
      ? (saved?.prepaid_cents ?? null)
      : typedInvoiceAmount(edits.prepaid, 'prepaid', errors);
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    values: {
      ...supplier,
      kind,
      seller_name: saved?.seller_name ?? null,
      seller_tax_number: saved?.seller_tax_number ?? null,
      seller_vat_id: editedText(edits.sellerVatId, saved?.seller_vat_id),
      invoice_number: invoiceNumber,
      issue_date: issueDate,
      due_date: dueDate,
      skonto_until: skontoUntil,
      service_start: start,
      service_end: end,
      order_number: editedText(edits.orderNumber, saved?.order_number),
      ...amounts,
      prepaid_cents: prepaid,
      lines:
        saved?.lines.map((line) => ({
          article_number: line.article_number,
          name: line.name,
          description: line.description,
          order_number: line.order_number,
          quantity: line.quantity,
          unit: line.unit,
          unit_price_cents: line.unit_price_cents,
          price_quantity: line.price_quantity,
          net_cents: line.net_cents,
          tax_category: line.tax_category,
          tax_rate_basis_points: line.tax_rate_basis_points,
        })) ?? [],
    },
  };
}
