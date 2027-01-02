import { formatScreenEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import type { InvoiceFinding, RuleCheck, SupplierInvoiceLine, SupplierInvoiceValues } from './model';
import type { InvoiceRecord } from './record-schema';

type Totals = Pick<SupplierInvoiceValues, 'net_cents' | 'tax_cents' | 'gross_cents'>;
type FixedFinding = Exclude<InvoiceFinding, { kind: 'rule' }>;
export const invoiceAmountMismatch =
  'Die Beträge passen nicht zusammen. Vergleiche die Werte mit dem Original.';

export const skontoGuidance =
  'Auf der Rechnung steht Skonto. Trage den letzten Tag ein, dann steht die Rechnung rechtzeitig oben in der Liste.';

const messages = {
  no_structured_data:
    'In dieser Datei stehen keine Rechnungsdaten, die WerkFlow lesen kann. Übertrage sie vom Original.',
  profile_not_accepted:
    'WerkFlow kann diese Variante der E-Rechnung nicht lesen. Übertrage die Werte vom Original.',
  syntax_not_accepted:
    'WerkFlow kennt dieses Dateiformat nicht. Übertrage die Werte aus einer lesbaren Rechnung.',
  document_type_not_accepted:
    'WerkFlow erkennt hier keine Lieferantenrechnung oder Gutschrift. Prüfe, ob du die richtige Datei gewählt hast.',
  currency_not_accepted:
    'Die Rechnung nennt Euro nicht als Währung. Prüfe die Währung und fordere bei Bedarf eine Rechnung in Euro an.',
  several_embedded_invoices:
    'In der PDF stecken mehrere E-Rechnungen. Bitte den Lieferanten um eine Datei je Rechnung.',
  pdf_unreadable:
    'WerkFlow konnte die PDF nicht auslesen. Öffne sie und übertrage die Werte, wenn du sie lesen kannst.',
  dtd: 'Die Datei enthält Anweisungen, die WerkFlow aus Sicherheitsgründen nicht liest. Bitte den Lieferanten um eine neue Datei.',
  malformed: 'Die Rechnungsdaten sind fehlerhaft aufgebaut. Fordere eine lesbare Datei an.',
  too_large: 'Die Datei enthält zu viele Daten zum Auslesen. Übertrage die Werte vom Original.',
  too_deep: 'Die Rechnungsdaten sind zu stark verschachtelt. Übertrage die Werte vom Original.',
  too_many_lines: 'Die Rechnung hat zu viele Positionen zum Auslesen. Übertrage die Summen vom Original.',
  total_missing:
    'Mindestens eine Summe fehlt. Prüfe Netto, USt., Brutto und die Summe der Positionen im Original.',
  net_by_tax_rate:
    'Die Nettobeträge je Steuersatz ergeben nicht die Nettosumme. Vergleiche sie mit dem Original.',
  tax_by_tax_rate:
    'Die Steuerbeträge je Steuersatz ergeben nicht die gesamte USt. Prüfe die Beträge im Original.',
  line_total:
    'Die Summe der Positionen stimmt nicht oder ein Betrag fehlt. Prüfe die einzelnen Positionen im Original.',
  allowance_total: 'Die Nachlässe ergeben nicht die angegebene Summe. Prüfe die Nachlässe im Original.',
  charge_total: 'Die Zuschläge ergeben nicht die angegebene Summe. Prüfe die Zuschläge im Original.',
  net_total:
    'Die Positionen ergeben mit Nachlässen und Zuschlägen nicht die Nettosumme. Prüfe die Rechnung mit dem Lieferanten.',
  price_in_another_unit:
    'Ein Preis gilt für eine andere Einheit als die Menge. Vergleiche den Preis im Original.',
  several_due_dates:
    'Die Rechnung nennt mehrere Zahlungstermine. Prüfe, wann du zahlen musst, und trage den passenden Termin ein.',
  several_delivery_dates:
    'Die Rechnung nennt mehrere Liefertage. Prüfe den Zeitraum und trage ihn unter „Weitere Angaben“ ein.',
  rounding_amount:
    'Die Rechnung nennt einen Rundungsbetrag, den WerkFlow nicht übernimmt. Prüfe vor dem Bezahlen den Zahlbetrag im Original.',
  skonto_terms: skontoGuidance,
} satisfies Record<Exclude<FixedFinding['code'], 'value_unreadable' | 'gross_total'>, string>;

const checks = {
  passed: 'Die Prüfung der E-Rechnung hat keinen Fehler ergeben. Vergleiche die Angaben mit dem Original.',
  failed:
    'Bei der Prüfung der E-Rechnung sind Fehler aufgefallen. Prüfe die markierten Angaben mit dem Lieferanten.',
  unavailable:
    'WerkFlow konnte die E-Rechnung beim Eingang nicht prüfen. Vergleiche die Angaben selbst mit dem Original.',
  not_checked_ubl:
    'WerkFlow liest dieses Format, kann es aber nicht vollständig prüfen. Vergleiche die Angaben mit dem Original.',
  not_checked_too_large:
    'Für die vollständige Prüfung enthält die Rechnung zu viele Daten. Vergleiche die gelesenen Werte mit dem Original.',
  no_data:
    'WerkFlow hatte beim Eingang keine Rechnungsdaten zum Prüfen. Prüfe die Werte anhand des Originals.',
} satisfies Record<RuleCheck, string>;

// The XML reader and the rule checker use different names for the same fields.
const fields = new Map(
  Object.entries({
    invoice: 'Rechnung',
    kind: 'Art',
    typeCode: 'Art',
    guideline: 'Rechnungsformat',
    currency: 'Währung',
    invoice_number: 'Rechnungsnummer',
    number: 'Rechnungsnummer',
    issue_date: 'Rechnungsdatum',
    issueDate: 'Rechnungsdatum',
    due_date: 'Fällig am',
    service_start: 'Leistung von',
    service_end: 'Leistung bis',
    delivery: 'Lieferzeitraum',
    seller_name: 'Lieferant',
    seller_vat_id: 'USt-IdNr. des Lieferanten',
    seller_tax_number: 'Steuernummer des Lieferanten',
    seller: 'Lieferant',
    'seller.name': 'Lieferant',
    'seller.vatId': 'USt-IdNr. des Lieferanten',
    'seller.address': 'Anschrift des Lieferanten',
    'seller.email': 'E-Mail-Adresse des Lieferanten',
    'seller.identifier': 'Kennung des Lieferanten',
    'seller.legalRegistrationId': 'Registernummer des Lieferanten',
    buyer: 'Rechnungsempfänger',
    'buyer.name': 'Rechnungsempfänger',
    'buyer.vatId': 'USt-IdNr. des Rechnungsempfängers',
    'buyer.address': 'Rechnungsanschrift',
    'buyer.email': 'E-Mail-Adresse des Rechnungsempfängers',
    'buyer.identifier': 'Kennung des Rechnungsempfängers',
    'buyer.legalRegistrationId': 'Registernummer des Rechnungsempfängers',
    buyerReference: 'Käuferreferenz',
    orderReference: 'Bestellnummer',
    order_number: 'Bestellnummer',
    deliverTo: 'Lieferadresse',
    precedingInvoice: 'Bezugsrechnung',
    notes: 'Anmerkungen',
    payment: 'Zahlungsweise',
    paymentTerms: 'Zahlungsbedingungen',
    'payment.creditorId': 'Gläubiger-ID',
    'payment.lastFour': 'Letzte vier Kartenziffern',
    'payment.mandateReference': 'Mandatsreferenz',
    'payee.iban': 'IBAN',
    totals: 'Summen',
    net_cents: 'Netto',
    netCents: 'Netto',
    tax_cents: 'USt.',
    gross_cents: 'Brutto',
    gross: 'Brutto',
    prepaid_cents: 'Bereits bezahlt',
    paidCents: 'Bereits bezahlt',
    line_total: 'Summe der Positionen',
    allowance_total: 'Summe der Nachlässe',
    charge_total: 'Summe der Zuschläge',
    logistics_charge: 'Versandkosten',
    taxSubtotals: 'Steuerbeträge',
    tax_category: 'Steuerkategorie',
    tax_rate: 'USt.-Satz',
    tax: 'USt.',
    lines: 'Positionen',
    line_status: 'Positionsstatus',
    id: 'Positionsnummer',
    article_number: 'Artikelnummer',
    name: 'Bezeichnung',
    description: 'Beschreibung',
    quantity: 'Menge',
    unit: 'Einheit',
    unitCode: 'Einheit',
    unit_price: 'Einzelpreis',
    unitPriceCents: 'Einzelpreis',
    price_quantity: 'Preismenge',
  }),
);

function fieldLabel(field: string): string {
  const match = /^(lines|taxes|taxSubtotals|adjustments)\[(\d{1,5})\](?:\.(\w+))?$/.exec(field);
  if (!match) return fields.get(field) ?? 'Rechnungsdaten';
  const [, group, index, key] = match;
  const label =
    group === 'lines' ? 'Position' : group === 'adjustments' ? 'Nachlass oder Zuschlag' : 'Steuerzeile';
  const detail = key && fields.get(key);
  return `${label} ${Number(index) + 1}${detail ? ', ' + detail : ''}`;
}

function incomingFindingText(finding: InvoiceFinding, values: Totals | null): string {
  if (finding.kind === 'rule')
    return `Bei „${fieldLabel(finding.field)}“ ist ein Fehler aufgefallen. Prüfe die Angabe im Original und kläre sie mit dem Lieferanten.`;
  if (finding.code === 'value_unreadable')
    return `WerkFlow konnte „${fieldLabel(finding.field)}“ nicht lesen. Prüfe die Angabe im Original und trage die Rechnungsdaten ein.`;
  if (finding.code !== 'gross_total') return messages[finding.code];
  if (!values || values.net_cents === null || values.tax_cents === null || values.gross_cents === null)
    return invoiceAmountMismatch;
  const sum = values.net_cents + values.tax_cents;
  if (!Number.isSafeInteger(sum)) return invoiceAmountMismatch;
  return `Netto und USt. ergeben ${formatScreenEuroCents(sum)}, auf der Rechnung stehen ${formatScreenEuroCents(values.gross_cents)}. Vergleiche die Werte mit dem Original.`;
}

/** Keep the specific finding when it already explains the result of the check. */
export function invoiceReadingTexts(reading: InvoiceRecord['reading'], values: Totals | null): string[] {
  if (!reading)
    return ['Zu dieser Rechnung ist keine Prüfung gespeichert. Vergleiche die Angaben mit dem Original.'];
  const { findings, rule_check } = reading;
  const texts = new Set(findings.map((finding) => incomingFindingText(finding, values)));
  const explained =
    (rule_check === 'no_data' && findings.some((finding) => finding.kind === 'format')) ||
    (rule_check === 'failed' && findings.some((finding) => finding.kind === 'rule'));
  if (!explained) texts.add(checks[rule_check]);
  return [...texts];
}

// EN 16931 categories can share a rate while describing different tax treatments.
const invoiceTaxNames = new Map<string, string>([
  ['S', 'USt.'],
  ['Z', 'Nullsteuersatz'],
  ['E', 'steuerfrei'],
  ['AE', 'Ohne USt. (§ 13b UStG)'],
  ['K', 'Innergemeinschaftlicher Umsatz'],
  ['G', 'Ausfuhr'],
  ['O', 'nicht steuerbar'],
  ['L', 'Kanarische Inseln (IGIC)'],
  ['M', 'Ceuta und Melilla (IPSI)'],
]);

export function invoiceTaxLabel(
  {
    tax_category: category,
    tax_rate_basis_points: basis,
  }: Pick<SupplierInvoiceLine, 'tax_category' | 'tax_rate_basis_points'>,
  amount: 'net' | 'tax' = 'tax',
  row?: number,
): string {
  if (category === null && basis === null) return '';
  const name = invoiceTaxNames.get(category ?? 'S') ?? (row ? 'Steuerzeile ' + row : 'Steuerart unbekannt');
  const rate = basis === null ? '' : formatTaxRate(basis);
  if (category === 'S' || category === null)
    return (amount === 'net' ? 'Netto' : name) + ' ' + (rate || 'ohne Satzangabe');
  const suffix = basis === 0 ? ' (0\u00a0%)' : rate && ' ' + rate;
  return (amount === 'net' ? 'Netto · ' : '') + name + suffix;
}
