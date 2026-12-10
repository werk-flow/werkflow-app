// Reference invoices of the invoice core: made-up companies, people, prices
// and identifiers only. Every one must pass the EN 16931 rules; every broken
// copy must be refused with the rule and the model field at fault.

import { calculateInvoice } from '../calculate';
import type { InvoiceDeduction, InvoiceDraft, InvoiceSeller, InvoiceTax } from '../model';

type InvoiceLine = InvoiceDraft['lines'][number];

const seller: InvoiceSeller = {
  name: 'Haustechnik Sonnenberg GmbH',
  address: { lines: ['Sonnenweg 1'], postalCode: '01234', city: 'Sonnenstadt', countryCode: 'DE' },
  vatId: 'DE123456789',
  taxNumber: null,
  legalRegistrationId: 'HRB 12345',
  email: 'rechnung@sonnenberg.example',
};

const smallBusinessSeller: InvoiceSeller = {
  name: 'Erika Musterfrau Sanitär e. K.',
  address: { lines: ['Lindenweg 3'], postalCode: '01235', city: 'Sonnenstadt', countryCode: 'DE' },
  vatId: null,
  taxNumber: '123/456/78901',
  legalRegistrationId: 'HRA 6789',
  email: null,
};

const standard = (rateBasisPoints: number): InvoiceTax => ({ category: 'S', rateBasisPoints });
const STANDARD = standard(1900);
const REDUCED = standard(700);

const line = (
  id: string,
  name: string,
  quantity: string,
  unitCode: string,
  unitPriceCents: number,
  tax: InvoiceLine['tax'] = STANDARD,
  priceQuantity: InvoiceLine['priceQuantity'] = 1,
): InvoiceLine => ({ id, name, description: '', quantity, unitCode, unitPriceCents, priceQuantity, tax });

const base: InvoiceDraft = {
  typeCode: '380',
  number: 'RE-2026-0001',
  issueDate: '2026-11-14',
  currency: 'EUR',
  seller,
  buyer: {
    name: 'Hausverwaltung Lindenhof GmbH',
    address: { lines: ['Lindenhof 5', '2. OG'], postalCode: '09876', city: 'Lindenstadt', countryCode: 'DE' },
    vatId: null,
    email: null,
  },
  deliverTo: null,
  delivery: { kind: 'date', date: '2026-11-10' },
  buyerReference: null,
  orderReference: null,
  precedingInvoice: null,
  paymentTerms: { dueInDays: 14, discount: null },
  payee: { iban: 'DE00111111111111111111', bic: 'BYLADEM1001', accountName: null },
  notes: [],
  lines: [],
};

/** 19 %: a repair with a three-decimal quantity, a price per 100 and a negative line. */
export const STANDARD_RATE_INVOICE: InvoiceDraft = {
  ...base,
  deliverTo: {
    name: 'Erika Musterfrau',
    address: { lines: ['Ahornweg 7'], postalCode: '09876', city: 'Lindenstadt', countryCode: 'DE' },
  },
  delivery: { kind: 'period', start: '2026-11-03', end: '2026-11-07' },
  buyerReference: 'Objekt Ahornweg 7',
  orderReference: 'B-4711',
  paymentTerms: { dueInDays: 14, discount: { days: 7, percentBasisPoints: 200 } },
  notes: ['Vielen Dank für deinen Auftrag.'],
  lines: [
    { ...line('1', 'Heizkörperventil tauschen', '2', 'H87', 2450), description: 'Thermostatventil DN 15' },
    line('2', 'Monteurstunde', '3.25', 'HUR', 6800),
    line('3', 'Kupferrohr 15 mm', '12.125', 'MTR', 1234, STANDARD, 100),
    line('4', 'Gutschrift Anfahrt', '-1', 'LS', 3500),
  ],
};

/** 19 % and 7 % on one invoice. */
export const MIXED_RATE_INVOICE: InvoiceDraft = {
  ...base,
  number: 'RE-2026-0002',
  lines: [
    line('1', 'Wartung Gasheizung', '1', 'LS', 18900),
    line('2', 'Fachbuch Heizungstechnik', '1', 'H87', 3990, REDUCED),
    line('3', 'Dichtungen', '4', 'H87', 99),
  ],
};

/** A small business under § 19 UStG: no VAT, the exemption reason, no USt-IdNr. */
export const EXEMPT_INVOICE: InvoiceDraft = {
  ...base,
  number: '2026-17',
  seller: smallBusinessSeller,
  payee: { iban: 'DE00111111111111111111', bic: null, accountName: 'Erika Musterfrau' },
  lines: [
    line('1', 'Abflussreinigung', '1.5', 'HUR', 5500, {
      category: 'E',
      exemptionReason: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
    }),
  ],
};

/**
 * A Storno as the app issues it (lib/invoices/cancel-model.ts): the corrected
 * invoice (384) with negated lines, naming the invoice it cancels, nothing
 * due, and the office's reason as a note.
 */
export const STORNO_INVOICE: InvoiceDraft = {
  ...MIXED_RATE_INVOICE,
  typeCode: '384',
  number: 'RE-2026-0003',
  issueDate: '2026-11-20',
  precedingInvoice: { number: MIXED_RATE_INVOICE.number, issueDate: MIXED_RATE_INVOICE.issueDate },
  paymentTerms: { dueInDays: 0, discount: null },
  notes: ['Grund der Stornierung: Falscher Rechnungsempfänger'],
  lines: MIXED_RATE_INVOICE.lines.map((entry) => ({ ...entry, quantity: `-${entry.quantity}` })),
};

/**
 * An Anzahlungsrechnung (386) before the work: one line for the agreed
 * prepayment, the expected Leistungszeitraum, and Skonto.
 */
export const PREPAYMENT_INVOICE: InvoiceDraft = {
  ...base,
  typeCode: '386',
  number: 'RE-2026-0004',
  delivery: { kind: 'period', start: '2027-03-01', end: '2027-04-30' },
  orderReference: 'ANG-2027-014',
  paymentTerms: { dueInDays: 14, discount: { days: 10, percentBasisPoints: 200 } },
  lines: [line('1', 'Anzahlung 20 % laut Angebot ANG-2027-014', '1', 'LS', 960000)],
};

/** An Abschlagsrechnung (326): the new part of the work done, at two rates. */
export const PARTIAL_INVOICE: InvoiceDraft = {
  ...base,
  typeCode: '326',
  number: 'RE-2026-0005',
  delivery: { kind: 'period', start: '2027-03-01', end: '2027-03-31' },
  orderReference: 'ANG-2027-014',
  lines: [
    line('1', 'Heizungsverteilung Erdgeschoss montiert', '1', 'LS', 1240000),
    line('2', 'Monteurstunde', '42.5', 'HUR', 6800),
    line('3', 'Fachbuch Heizungstechnik', '1', 'H87', 3990, REDUCED),
  ],
};

/** An instalment as a final invoice deducts it: its VAT rows as it was issued. */
const deductionOf = (instalment: InvoiceDraft, name: string): InvoiceDeduction => ({
  invoice: { number: instalment.number, issueDate: instalment.issueDate },
  name: `Abzug ${name} ${instalment.number} vom 14.11.2026`,
  amounts: calculateInvoice(instalment).taxSubtotals,
});

/**
 * A Schlussrechnung (380): the whole work at two rates, a Nachtrag as its own
 * line, then the Anzahlung and the Abschlag deducted with their VAT as issued
 * (one deduction line per instalment and rate, each instalment a BG-3), and
 * the deductions in words as a note.
 */
export const FINAL_INVOICE: InvoiceDraft = {
  ...base,
  number: 'RE-2026-0006',
  delivery: { kind: 'period', start: '2027-03-01', end: '2027-05-31' },
  orderReference: 'ANG-2027-014',
  notes: [
    'Abgezogene Anzahlungen und Abschläge mit ihrer Umsatzsteuer:\nAnzahlungsrechnung RE-2026-0004 vom 14.11.2026: netto 9.600,00 €, USt. 19 % 1.824,00 €\nAbschlagsrechnung RE-2026-0005 vom 14.11.2026: netto 15.290,00 €, USt. 19 % 2.905,10 €\nAbschlagsrechnung RE-2026-0005 vom 14.11.2026: netto 39,90 €, USt. 7 % 2,79 €',
  ],
  lines: [
    line('1', 'Heizungsanlage laut Angebot ANG-2027-014', '1', 'LS', 4800000),
    line('2', 'Nachtrag 1: zusätzlicher Heizkreis Dachgeschoss', '1', 'LS', 123457),
    line('3', 'Monteurstunde', '61.25', 'HUR', 6800),
    line('4', 'Fachbuch Heizungstechnik', '1', 'H87', 3990, REDUCED),
  ],
  deductions: [
    deductionOf(PREPAYMENT_INVOICE, 'Anzahlungsrechnung'),
    deductionOf(PARTIAL_INVOICE, 'Abschlagsrechnung'),
  ],
};

/**
 * The same Schlussrechnung with a Skonto für Anzahlung of 2 %: a document
 * allowance (BG-20) per VAT rate on the whole work's net, each rounded once,
 * before the instalments are deducted. The VAT per rate follows from the
 * reduced net.
 */
export const FINAL_INVOICE_WITH_SKONTO: InvoiceDraft = {
  ...FINAL_INVOICE,
  number: 'RE-2026-0007',
  allowance: { percentBasisPoints: 200, reasonCode: '95', reason: 'Skonto für Anzahlung' },
};

/**
 * Its Stornorechnung (384): the work's lines and the deductions negated, so
 * the same percentage makes each allowance negative too.
 */
export const FINAL_STORNO_WITH_SKONTO: InvoiceDraft = {
  ...FINAL_INVOICE_WITH_SKONTO,
  typeCode: '384',
  number: 'RE-2026-0008',
  precedingInvoice: {
    number: FINAL_INVOICE_WITH_SKONTO.number,
    issueDate: FINAL_INVOICE_WITH_SKONTO.issueDate,
  },
  paymentTerms: { dueInDays: 0, discount: null },
  payee: null,
  notes: ['Grund der Stornierung: Falscher Rechnungsempfänger'],
  lines: FINAL_INVOICE.lines.map((entry) => ({ ...entry, quantity: `-${entry.quantity}` })),
  deductions: (FINAL_INVOICE.deductions ?? []).map((deduction) => ({
    ...deduction,
    amounts: deduction.amounts.map((amount) => ({
      ...amount,
      basisCents: -amount.basisCents,
      taxCents: -amount.taxCents,
    })),
  })),
};

/**
 * A software seller under § 19 UStG, billing a month of its subscription: a
 * sole trader with a Steuernummer only, no USt-IdNr. and no register entry,
 * identified by its SEPA creditor ID (BT-29 without scheme, BR-CO-26).
 */
const subscriptionSeller: InvoiceSeller = {
  name: 'Musterfirma Software, Erika Musterfrau',
  address: { lines: ['Musterstraße 1'], postalCode: '01234', city: 'Musterstadt', countryCode: 'DE' },
  vatId: null,
  taxNumber: '12/345/67890',
  legalRegistrationId: null,
  identifier: { id: 'DE98ZZZ09999999999', scheme: null },
  email: 'rechnung@musterfirma.example',
};

const SMALL_BUSINESS: InvoiceTax = {
  category: 'E',
  exemptionReason: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
};

const subscription = {
  ...base,
  number: 'MUSTER-0001',
  issueDate: '2026-11-15',
  seller: subscriptionSeller,
  buyer: {
    name: 'Haustechnik Sonnenberg GmbH',
    address: { lines: ['Sonnenweg 1'], postalCode: '01234', city: 'Sonnenstadt', countryCode: 'DE' },
    vatId: 'DE987654321',
    email: 'rechnung@sonnenberg.example',
  },
  delivery: { kind: 'period', start: '2026-11-15', end: '2026-12-14' },
  paymentTerms: { dueInDays: 0, discount: null },
  payee: null,
  lines: [line('1', 'WerkFlow Monatsabo', '1', 'C62', 49900, SMALL_BUSINESS)],
} satisfies InvoiceDraft;

/** A SEPA direct debit under a mandate: code 59, mandate reference and creditor ID. */
export const DIRECT_DEBIT_INVOICE: InvoiceDraft = {
  ...subscription,
  payment: { kind: 'direct-debit', mandateReference: 'MUSTERMANDAT0001', creditorId: 'DE98ZZZ09999999999' },
};

/** A card charge that settled the invoice: code 48, the last four digits and the paid amount. */
export const CARD_INVOICE = {
  ...subscription,
  number: 'MUSTER-0002',
  payment: { kind: 'card', lastFour: '4242' },
  paidCents: 49900,
} satisfies InvoiceDraft;

export const REFERENCE_INVOICES = {
  STANDARD_RATE_INVOICE,
  MIXED_RATE_INVOICE,
  EXEMPT_INVOICE,
  STORNO_INVOICE,
  PREPAYMENT_INVOICE,
  PARTIAL_INVOICE,
  FINAL_INVOICE,
  FINAL_INVOICE_WITH_SKONTO,
  FINAL_STORNO_WITH_SKONTO,
  DIRECT_DEBIT_INVOICE,
  CARD_INVOICE,
};
