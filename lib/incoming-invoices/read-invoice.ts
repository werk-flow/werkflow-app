import { checkAmounts, type StatedSums } from './check-amounts';
import {
  refuseInvoice,
  type InvoiceFinding,
  type SupplierInvoiceLine,
  type SupplierInvoiceTax,
  type SupplierInvoiceValues,
} from './model';
import { INVOICE_SYNTAXES, type InvoiceSyntax } from './syntax';
import {
  all,
  basisPointsOf,
  centsOf,
  elementDay,
  isForeignAmount,
  isStatedAmount,
  one,
  priceCentsOf,
  quantityOf,
  statedText,
  taxCategoryOf,
  elementText,
  unreadable,
} from './values';
import { readXmlTree, type XmlDocument, type XmlElement } from './xml-tree';

// Reads the values one invoice XML states. It keeps them as stated, sign
// included, computes none, and ends with a NotReadable finding where the file
// is no invoice WerkFlow can read or states a value it could only guess.

/** EN 16931 itself and every profile that builds on it: BASIC, COMFORT, EXTENDED, XRechnung, Peppol. */
const EN16931_GUIDELINE = /^urn:cen\.eu:en16931:2017(?:#|$)/;
const MAX_LINES = 5_000;

// Document type codes (UNTDID 1001) by the direction of the money. A self-billed
// document (389, 261) is missing on purpose: there the reader's company is the
// seller. The construction codes 211, 218 and 219 ask for the supplier's money. 202 asks for
// money to a third party, and 203 and 204 only value the work, so they are missing too. A code
// in neither list gives no values, because a wrong sign costs money.
const INVOICE_CODES = new Set(
  '80 82 84 211 218 219 295 326 331 380 383 384 385 386 387 388 390 393 394 395 575 623 633 780 875 876 877 935'.split(
    ' ',
  ),
);
const CREDIT_NOTE_CODES = new Set('81 83 262 296 308 381 396 503 532'.split(' '));

export type ReadInvoice = {
  values: SupplierInvoiceValues;
  findings: InvoiceFinding[];
  syntax: keyof typeof INVOICE_SYNTAXES;
  document: XmlDocument;
  /** The VAT rows as the document states them, before rows of one rate are added up. */
  taxRowCount: number;
};

function kindOf(root: XmlElement, syntax: InvoiceSyntax, allowed: InvoiceSyntax['roots'][string]) {
  const code = elementText(one(root, syntax.typeCode, 'kind'), 'kind') ?? '';
  const kind = INVOICE_CODES.has(code) ? 'invoice' : CREDIT_NOTE_CODES.has(code) ? 'credit_note' : null;
  return kind === null || (allowed !== 'either' && allowed !== kind)
    ? refuseInvoice('document_type_not_accepted')
    : kind;
}

function sellerRegistration(root: XmlElement, syntax: InvoiceSyntax, isVatId: boolean, field: string) {
  const { registrations, registration } = syntax;
  const ids = all(root, registrations).flatMap((entry) => {
    const id = one(entry, registration.id, field);
    const scheme = registration.scheme
      ? elementText(one(entry, registration.scheme, field), field)
      : id?.attributes.schemeID?.trim();
    const text = elementText(id, field);
    return text !== null && (scheme?.toUpperCase() === registration.vatScheme) === isVatId ? [text] : [];
  });
  return new Set(ids).size > 1 ? unreadable(field) : (ids[0] ?? null);
}

/** The one day at the paths, or null with `several` when the document states different ones. */
function onlyDay(root: XmlElement, paths: readonly string[], field: string) {
  const elements = paths.flatMap((path) => all(root, path));
  const days = new Set(elements.flatMap((element) => elementDay(element, field) ?? []));
  return { day: days.size === 1 ? ([...days][0] ?? null) : null, several: days.size > 1 };
}

/** One row per category and rate, as the record keeps them: EN 16931 splits a rate by its exemption reason. */
function readTaxes(root: XmlElement, { taxes, tax }: InvoiceSyntax): SupplierInvoiceTax[] {
  const rows = new Map<string, SupplierInvoiceTax>();
  for (const [index, element] of all(root, taxes).entries()) {
    const at = (name: string) => `taxes[${index}].${name}`;
    const row = {
      tax_category:
        taxCategoryOf(one(element, tax.category, at('tax_category')), at('tax_category')) ??
        unreadable(at('tax_category')),
      tax_rate_basis_points: basisPointsOf(one(element, tax.rate, at('tax_rate')), at('tax_rate')),
      net_cents:
        centsOf(one(element, tax.net, at('net_cents')), at('net_cents')) ?? unreadable(at('net_cents')),
      tax_cents:
        centsOf(one(element, tax.tax, at('tax_cents')), at('tax_cents')) ?? unreadable(at('tax_cents')),
    };
    const key = `${row.tax_category} ${row.tax_rate_basis_points}`;
    const earlier = rows.get(key);
    const merged = {
      ...row,
      net_cents: row.net_cents + (earlier?.net_cents ?? 0),
      tax_cents: row.tax_cents + (earlier?.tax_cents ?? 0),
    };
    if (!Number.isSafeInteger(merged.net_cents) || !Number.isSafeInteger(merged.tax_cents))
      unreadable(at('net_cents'));
    rows.set(key, merged);
  }
  return [...rows.values()];
}

/** The quantity the line's price counts for. */
function statedPriceQuantity(element: XmlElement, { line }: InvoiceSyntax, field: string): XmlElement | null {
  const [first = null] = line.priceQuantities.flatMap((path) => one(element, path, field) ?? []);
  return first;
}

/** Such as a price per 100 kilograms on a line in metres: beside the line's quantity it would say another price. */
function isPricedInAnotherUnit(element: XmlElement, syntax: InvoiceSyntax): boolean {
  const quantities = [
    one(element, syntax.line.quantity, 'quantity'),
    statedPriceQuantity(element, syntax, 'price_quantity'),
  ];
  const [billed, priced] = quantities.map((quantity) =>
    statedText(quantity?.attributes.unitCode ?? '', 'unit'),
  );
  return billed != null && priced != null && billed !== priced;
}

function readLine(element: XmlElement, syntax: InvoiceSyntax, index: number): SupplierInvoiceLine {
  const { line } = syntax;
  const at = (name: string) => `lines[${index}].${name}`;
  const text = (path: string, name: string) => elementText(one(element, path, at(name)), at(name));
  const quantity = one(element, line.quantity, at('quantity'));
  const price = priceCentsOf(one(element, line.price, at('unit_price')), at('unit_price'));
  const priceQuantity = quantityOf(
    statedPriceQuantity(element, syntax, at('price_quantity')),
    at('price_quantity'),
    true,
  );
  const isPriceKept = !isPricedInAnotherUnit(element, syntax);
  return {
    article_number: text(line.articleNumber, 'article_number'),
    name: text(line.name, 'name') ?? unreadable(at('name')),
    description: text(line.description, 'description'),
    order_number: text(line.orderNumber, 'order_number'),
    quantity: quantityOf(quantity, at('quantity')),
    unit: statedText(quantity?.attributes.unitCode ?? '', at('unit')),
    unit_price_cents: isPriceKept ? price : null,
    price_quantity: isPriceKept ? priceQuantity : null,
    net_cents: centsOf(one(element, line.net, at('net_cents')), at('net_cents')),
    tax_category: taxCategoryOf(one(element, line.taxCategory, at('tax_category')), at('tax_category')),
    tax_rate_basis_points: basisPointsOf(one(element, line.taxRate, at('tax_rate')), at('tax_rate')),
  };
}

function readSums(
  root: XmlElement,
  syntax: InvoiceSyntax,
  lines: readonly XmlElement[],
  values: SupplierInvoiceValues,
): StatedSums {
  const total = (path: string, field: string) => centsOf(one(root, path, field), field);
  const { adjustment } = syntax;
  const adjustments = all(root, syntax.adjustments).map((element, index) => {
    const field = `adjustments[${index}]`;
    const indicator = elementText(one(element, adjustment.isCharge, field), field);
    if (indicator !== 'true' && indicator !== '1' && indicator !== 'false' && indicator !== '0')
      unreadable(field);
    return {
      isCharge: indicator === 'true' || indicator === '1',
      cents: centsOf(one(element, adjustment.amount, field), field) ?? unreadable(field),
    };
  });
  const logistics = all(root, syntax.logisticsCharges).flatMap(
    (element) => centsOf(element, 'logistics_charge') ?? [],
  );
  return {
    lineTotalCents: total(syntax.lineTotal, 'line_total'),
    allowanceTotalCents: total(syntax.allowanceTotal, 'allowance_total') ?? 0,
    chargeTotalCents: total(syntax.chargeTotal, 'charge_total') ?? 0,
    allowancesCents: adjustments.filter((entry) => !entry.isCharge).map((entry) => entry.cents),
    chargesCents: [
      ...adjustments.filter((entry) => entry.isCharge).map((entry) => entry.cents),
      ...logistics,
    ],
    // A line that groups others repeats their amounts.
    countedLinesCents: values.lines.flatMap((line, index) => {
      const status = lines[index]
        ? elementText(one(lines[index], syntax.line.status, 'line_status'), 'line_status')
        : null;
      return status === null || status === 'DETAIL' ? [line.net_cents] : [];
    }),
  };
}

function readServicePeriod(root: XmlElement, syntax: InvoiceSyntax) {
  const start = elementDay(one(root, syntax.periodStart, 'service_start'), 'service_start');
  const end = elementDay(one(root, syntax.periodEnd, 'service_end'), 'service_end');
  if (start !== null && end !== null && start > end) unreadable('service_end');
  const { day, several } = onlyDay(root, [syntax.deliveryDates], 'service_start');
  return start === null && end === null ? { start: day, end: day, several } : { start, end, several };
}

/**
 * Whether the payment terms grant a discount for early payment. Text counts by the word alone, which
 * XRechnung's `#SKONTO#` lines hold too, unless „kein“, „ohne“ or „nicht“ stands right before it.
 * „skonto“ may end a compound such as „Barskonto“. The word is looked for first and only then what
 * stands before it, so that a crafted file of 20 MB stays fast.
 */
const SKONTO_WORD =
  /(?=skont[oi]|\bskto\b|\bdiscount)(?<!\b(?:keine?n?|ohne|nicht|no)\s+(?:abzug\s+von\s+)?)/i;

function statesSkonto(root: XmlElement, syntax: InvoiceSyntax): boolean {
  return (
    syntax.paymentDiscounts.some((path) => all(root, path).some(isStatedAmount)) ||
    all(root, syntax.paymentTerms).some(({ text }) => SKONTO_WORD.test(text))
  );
}

/** Reads one invoice XML; throws NotReadable with the reason when it gives no values. */
export function readInvoiceXml(bytes: Uint8Array): ReadInvoice {
  const document = readXmlTree(bytes, Object.values(INVOICE_SYNTAXES));
  const { root, namespace } = document;
  const name: ReadInvoice['syntax'] = namespace.startsWith(INVOICE_SYNTAXES.cii.family) ? 'cii' : 'ubl';
  const syntax: InvoiceSyntax = INVOICE_SYNTAXES[name];
  const allowed = syntax.roots[`${namespace} ${root.name}`] ?? refuseInvoice('syntax_not_accepted');
  const text = (path: string, field: string) => elementText(one(root, path, field), field);
  if (!EN16931_GUIDELINE.test(text(syntax.guideline, 'guideline') ?? ''))
    refuseInvoice('profile_not_accepted');
  const kind = kindOf(root, syntax, allowed);
  if (text(syntax.currency, 'currency') !== 'EUR') refuseInvoice('currency_not_accepted');
  const lineElements = all(root, syntax.lines);
  if (lineElements.length > MAX_LINES) refuseInvoice('too_many_lines');

  const service = readServicePeriod(root, syntax);
  const due = onlyDay(root, syntax.dueDates, 'due_date');
  // The VAT total may stand a second time in the seller's own accounting currency.
  const [taxTotal = null, secondTaxTotal] = all(root, syntax.taxTotals).filter(
    (element) => !isForeignAmount(element),
  );
  if (secondTaxTotal) unreadable('tax_cents');
  const values: SupplierInvoiceValues = {
    kind,
    seller_name: text(syntax.sellerName, 'seller_name'),
    seller_vat_id: sellerRegistration(root, syntax, true, 'seller_vat_id'),
    seller_tax_number: sellerRegistration(root, syntax, false, 'seller_tax_number'),
    invoice_number: text(syntax.number, 'invoice_number'),
    issue_date: elementDay(one(root, syntax.issueDate, 'issue_date'), 'issue_date'),
    due_date: due.day,
    service_start: service.start,
    service_end: service.end,
    order_number: text(syntax.orderNumber, 'order_number'),
    net_cents: centsOf(one(root, syntax.net, 'net_cents'), 'net_cents'),
    tax_cents: centsOf(taxTotal, 'tax_cents'),
    gross_cents: centsOf(one(root, syntax.gross, 'gross_cents'), 'gross_cents'),
    prepaid_cents: centsOf(one(root, syntax.prepaid, 'prepaid_cents'), 'prepaid_cents'),
    taxes: readTaxes(root, syntax),
    lines: lineElements.map((element, index) => readLine(element, syntax, index)),
  };

  const findings: InvoiceFinding[] = checkAmounts(values, readSums(root, syntax, lineElements, values)).map(
    (code) => ({ kind: 'amounts', code }),
  );
  if (lineElements.some((element) => isPricedInAnotherUnit(element, syntax)))
    findings.push({ kind: 'not_kept', code: 'price_in_another_unit' });
  if (due.several) findings.push({ kind: 'not_kept', code: 'several_due_dates' });
  if (service.several) findings.push({ kind: 'not_kept', code: 'several_delivery_dates' });
  if (all(root, syntax.rounding).some(isStatedAmount))
    findings.push({ kind: 'not_kept', code: 'rounding_amount' });
  if (statesSkonto(root, syntax)) findings.push({ kind: 'not_kept', code: 'skonto_terms' });
  return { values, findings, syntax: name, document, taxRowCount: all(root, syntax.taxes).length };
}
