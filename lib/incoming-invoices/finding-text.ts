import { describeFailure } from '@werkflow/copy/action-messages';
import { formatEuroCents } from '@/lib/document-rendering/format';
import type { InvoiceFinding, RuleCheck, SupplierInvoiceValues } from './model';
import type { InvoiceRecord } from './record-schema';

type Totals = Pick<SupplierInvoiceValues, 'net_cents' | 'tax_cents' | 'gross_cents'>;
type FixedFinding = Exclude<InvoiceFinding, { kind: 'rule' }>;
const amountMismatch = 'Die Beträge passen nicht zusammen. Vergleiche die Werte mit dem Original.';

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
  skonto_terms:
    'Auf der Rechnung steht Skonto. Trage den letzten Tag ein, dann steht die Rechnung rechtzeitig oben in der Liste.',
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

function findingText(finding: InvoiceFinding, values: Totals | null): string {
  if (finding.kind === 'rule')
    return `Bei „${fieldLabel(finding.field)}“ ist ein Fehler aufgefallen. Prüfe die Angabe im Original und kläre sie mit dem Lieferanten.`;
  if (finding.code === 'value_unreadable')
    return `WerkFlow konnte „${fieldLabel(finding.field)}“ nicht lesen. Prüfe die Angabe im Original und trage die Rechnungsdaten ein.`;
  if (finding.code !== 'gross_total') return messages[finding.code];
  if (!values || values.net_cents === null || values.tax_cents === null || values.gross_cents === null)
    return amountMismatch;
  const sum = values.net_cents + values.tax_cents;
  if (!Number.isSafeInteger(sum)) return amountMismatch;
  return `Netto und USt. ergeben ${formatEuroCents(sum)}, auf der Rechnung stehen ${formatEuroCents(values.gross_cents)}. Vergleiche die Werte mit dem Original.`;
}

/** Keep the specific finding when it already explains the result of the check. */
export function invoiceReadingTexts(reading: InvoiceRecord['reading'], values: Totals | null): string[] {
  if (!reading)
    return ['Zu dieser Rechnung ist keine Prüfung gespeichert. Vergleiche die Angaben mit dem Original.'];
  const { findings, rule_check } = reading;
  const texts = new Set(findings.map((finding) => findingText(finding, values)));
  const explained =
    (rule_check === 'no_data' && findings.some((finding) => finding.kind === 'format')) ||
    (rule_check === 'failed' && findings.some((finding) => finding.kind === 'rule'));
  if (!explained) texts.add(checks[rule_check]);
  return [...texts];
}

const decided =
  'Der aktuelle Stand lässt diese Änderung nicht zu. Lade die Rechnung neu und prüfe den Status.';
const already = 'Die Datei ist schon gespeichert. Prüfe, ob die Rechnung im Eingang steht.';
const missing = 'Die Datei ist nicht mehr verfügbar. Lade sie erneut hoch.';
const unconfirmed =
  'WerkFlow konnte den Vorgang nicht bestätigen. Prüfe den aktuellen Stand und versuche es erneut.';
const refusals = {
  supplier_invoice_duplicate:
    'Diese Rechnung gibt es schon. Sieh sie dir an. Wenn du beide brauchst, gib einen Grund an.',
  stale_version: 'Jemand hat die Rechnung geändert. Vergleiche deine Eingaben mit der neuen Fassung.',
  attempt_changed: 'Diese Eingaben weichen vom ersten Versuch ab. Prüfe, was gespeichert ist.',
  supplier_invoice_decided: decided,
  decision_not_allowed: decided,
  supplier_not_found: 'Der Lieferant wurde nicht gefunden. Wähle ihn erneut aus.',
  supplier_invoice_not_found: 'Die Rechnung wurde nicht gefunden. Öffne die Liste der Eingangsrechnungen.',
  reason_required: 'Der Grund fehlt. Gib ihn bitte an.',
  invalid_input: 'Die Angaben sind unvollständig oder ungültig. Prüfe die markierten Felder.',
  file_missing: missing,
  document_not_found: missing,
  document_changed: 'Die Datei hat sich geändert. Lade das Original erneut hoch.',
  file_empty: 'Die Datei ist leer. Wähle eine andere Datei.',
  file_too_large: 'Die Datei ist größer als 50 MB. Wähle eine kleinere Datei.',
  document_is_supplier_invoice: already,
  already_finalized: already,
  document_linked: 'Die Datei ist schon verknüpft. Lade das Original als eigene Datei hoch.',
  document_filed: 'Die Datei ist festgeschrieben. Lade das Original als eigene Datei hoch.',
  protected_document_boundary: 'Die Datei ist geschützt. Wähle eine andere Datei.',
  not_authenticated: 'Melde dich erneut an.',
  no_active_org: 'Wähle deine Organisation.',
  not_authorized: 'Nur Admin und Büro dürfen Rechnungen prüfen. Wende dich an dein Büro.',
  forbidden_origin: 'Öffne „Eingang“ direkt in WerkFlow.',
  read_committed_required: unconfirmed,
  load_failed: unconfirmed,
  save_failed: unconfirmed,
  upload_failed: unconfirmed,
  unavailable: unconfirmed,
  supplier_missing: 'Der Lieferant fehlt. Ordne ihn zu.',
  amounts_do_not_add_up: amountMismatch,
  credit_still_expected: 'Zu dieser Rechnung wird noch eine Gutschrift erwartet.',
  credit_note_in_use: 'Diese Gutschrift ist einer Rechnung zugeordnet.',
  supplier_invoice_set_off: 'Die Gutschrift wurde schon verrechnet.',
} satisfies Record<NonNullable<InvoiceRecord['approval_refusal']>, string> & Record<string, string>;

export function invoiceRefusalText(code: string): string {
  return describeFailure(code, refusals, unconfirmed);
}
