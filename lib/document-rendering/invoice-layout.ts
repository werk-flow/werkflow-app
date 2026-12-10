import { addLocalDays } from '@werkflow/domain/berlin';
import { balanceOf, taxRateBasisPoints } from '@/lib/invoicing/calculate';
import type { CalculatedInvoice } from '@/lib/invoicing/model';
import { formatGermanDate, formatGermanDateRange } from '@/lib/utils';

import { formatEuroCents, formatTaxRate } from './format';
import type { BusinessDocument, DocumentTextLine } from './model';

// The invoice layout: a calculated invoice of the invoice core as the
// renderer's plain document, with the company's letterhead. It prints what
// the embedded XML says and computes nothing: every amount comes from
// `calculateInvoice`. Texts are the invoice's own (notes, exemption reasons);
// the layout adds only labels, dates and the payment terms in words.

type Letterhead = Pick<BusinessDocument, 'sender' | 'footerColumns' | 'stationery'>;

/** Short German labels of the UN/ECE Recommendation 20 codes WerkFlow writes; another code prints as is. */
const UNIT_LABELS: Record<string, string> = {
  C62: 'Stk',
  H87: 'Stk',
  HUR: 'Std',
  MIN: 'Min',
  DAY: 'Tag',
  MTR: 'm',
  MTK: 'm²',
  MTQ: 'm³',
  KMT: 'km',
  LTR: 'l',
  KGM: 'kg',
  LS: 'psch',
  SET: 'Satz',
  PR: 'Paar',
};

function addressLines(address: CalculatedInvoice['buyer']['address']): string[] {
  return [
    ...address.lines,
    `${address.postalCode} ${address.city}`,
    ...(address.countryCode === 'DE' ? [] : [address.countryCode]),
  ];
}

/** `DE00111111111111111111` → `DE00 1111 1111 1111 1111 11`. */
function groupedIban(iban: string): string {
  return iban.replaceAll(/(.{4})(?=.)/g, '$1 ');
}

/** The title of each document type (UNTDID 1001). */
const TITLES: Record<CalculatedInvoice['typeCode'], string> = {
  '380': 'Rechnung',
  '384': 'Stornorechnung',
  '386': 'Anzahlungsrechnung',
  '326': 'Abschlagsrechnung',
};

/**
 * Leistungsdatum or Leistungszeitraum. An Anzahlungsrechnung bills work not
 * yet done, so it names the expected date or period instead (UStAE 14.8
 * Abs. 4 Satz 3 and 4). The word stands in the value, which wraps, and not in
 * the label, which does not.
 */
function deliveryRowOf({ delivery, typeCode }: CalculatedInvoice): BusinessDocument['metaRows'][number] {
  const expected = typeCode === '386' ? 'voraussichtlich ' : '';
  return delivery.kind === 'date'
    ? { label: 'Leistungsdatum', value: `${expected}${formatGermanDate(delivery.date)}` }
    : {
        label: 'Leistungszeitraum',
        value: `${expected}${formatGermanDateRange(delivery.start, delivery.end)}`,
      };
}

/**
 * The head's rows. A Storno's number stands in its title, which flows, and
 * not in the head: its head is then its original's head without the number
 * row, so a longer number of the same series never leaves its lines no room.
 */
function metaRowsOf(invoice: CalculatedInvoice): BusinessDocument['metaRows'] {
  const { seller, deliverTo, precedingInvoice } = invoice;
  return [
    ...(precedingInvoice ? [] : [{ label: 'Rechnungsnummer', value: invoice.number }]),
    { label: 'Rechnungsdatum', value: formatGermanDate(invoice.issueDate) },
    deliveryRowOf(invoice),
    ...(invoice.orderReference ? [{ label: 'Bestellnummer', value: invoice.orderReference }] : []),
    ...(invoice.buyerReference ? [{ label: 'Referenz', value: invoice.buyerReference }] : []),
    ...(deliverTo
      ? [{ label: 'Leistungsort', value: [deliverTo.name, ...addressLines(deliverTo.address)].join(', ') }]
      : []),
    seller.vatId
      ? { label: 'USt-IdNr.', value: seller.vatId }
      : { label: 'Steuernummer', value: seller.taxNumber ?? '' },
  ];
}

/**
 * The invoice a Storno cancels, then the invoice's notes. The reference opens
 * this text, which flows onto the next page, and not the head (`metaRowsOf`).
 */
function openingTextOf({ precedingInvoice, notes }: CalculatedInvoice): string {
  const reference = precedingInvoice
    ? `Storno zu Rechnung ${precedingInvoice.number} vom ${formatGermanDate(precedingInvoice.issueDate)}`
    : '';
  return [reference, ...notes].filter(Boolean).join('\n');
}

/** A credit names its amount and asks for nothing; it claims no refund and no debit. */
function creditTextOf({ typeCode, totals }: CalculatedInvoice): string {
  const amount = formatEuroCents(-totals.dueCents);
  return typeCode === '384'
    ? `Storniert werden ${amount}. Es ist nichts zu zahlen.`
    : `Guthaben: ${amount}. Es ist nichts zu zahlen.`;
}

/**
 * How the amount is paid: Zahlungsziel, Skonto and Bankverbindung, the direct
 * debit or the card. A collection or a card payment is named as done only
 * when a paid amount is recorded.
 */
function paymentTextOf(invoice: CalculatedInvoice): string[] {
  const { payment, paymentTerms, totals } = invoice;
  const balance = balanceOf(totals);
  if (balance === 'credit') return [creditTextOf(invoice)];
  if (balance === 'zero') return ['Es ist nichts zu zahlen.'];
  const paid = totals.paidCents
    ? [`Bereits bezahlt: ${formatEuroCents(totals.paidCents)}. Offen: ${formatEuroCents(totals.dueCents)}.`]
    : [];
  if (balance === 'paid') {
    if (payment?.kind === 'card')
      return [...paid, `Bezahlt mit der Karte mit der Endung ${payment.lastFour}.`];
    if (payment?.kind === 'direct-debit') {
      return [
        ...paid,
        `Per SEPA-Lastschrift eingezogen. Mandatsreferenz ${payment.mandateReference}, Gläubiger-ID ${payment.creditorId}.`,
      ];
    }
    return paid;
  }
  if (payment?.kind === 'direct-debit') {
    return [
      ...paid,
      `Der Betrag wird per SEPA-Lastschrift eingezogen. Mandatsreferenz ${payment.mandateReference}, Gläubiger-ID ${payment.creditorId}.`,
    ];
  }
  if (payment?.kind === 'card') {
    return [...paid, `Der Betrag wird von der Karte mit der Endung ${payment.lastFour} abgebucht.`];
  }
  const terms = [
    `Zahlbar ohne Abzug bis ${formatGermanDate(invoice.dueDate)}.`,
    ...(paymentTerms.discount
      ? [
          `Bei Zahlung bis ${formatGermanDate(addLocalDays(invoice.issueDate, paymentTerms.discount.days))} ${formatTaxRate(paymentTerms.discount.percentBasisPoints)} Skonto.`,
        ]
      : []),
  ];
  const payee = payment?.kind === 'credit-transfer' ? payment.payee : null;
  const account = payee && [
    payee.accountName && `Kontoinhaber ${payee.accountName}`,
    `IBAN ${groupedIban(payee.iban)}`,
    payee.bic && `BIC ${payee.bic}`,
  ];
  return [
    ...paid,
    terms.join(' '),
    ...(account ? [`Bankverbindung: ${account.filter(Boolean).join(', ')}`] : []),
  ];
}

/** Exemption reasons, then the payment, one paragraph each. */
function closingTextOf(invoice: CalculatedInvoice): string {
  const reasons = invoice.taxSubtotals.flatMap(({ tax }) =>
    tax.category === 'E' ? [tax.exemptionReason] : [],
  );
  return [...new Set(reasons), ...paymentTextOf(invoice)].filter(Boolean).join('\n\n');
}

/** How many deduction lines end the invoice's lines. */
const deductionCount = (invoice: CalculatedInvoice): number =>
  invoice.deductions.reduce((count, deduction) => count + deduction.amounts.length, 0);

/** `USt. 19 %`, or `steuerfrei`. */
function rateLabel(tax: CalculatedInvoice['taxSubtotals'][number]['tax']): string {
  return tax.category === 'E' ? 'steuerfrei' : `USt. ${formatTaxRate(taxRateBasisPoints(tax))}`;
}

/** `USt. 19 % auf 1.000,00 €: 190,00 €`, or the exemption. */
function taxRowText({ tax, basisCents, taxCents }: CalculatedInvoice['taxSubtotals'][number]): string {
  return `${rateLabel(tax)} auf ${formatEuroCents(basisCents)}: ${formatEuroCents(taxCents)}`;
}

/** A final invoice's whole work, after its own lines and any allowance: net and gross, then the VAT per rate. */
function wholeWorkLine({ undeducted, allowances }: CalculatedInvoice): DocumentTextLine {
  return {
    kind: 'text',
    text: allowances.length ? 'Gesamtleistung nach Abzug' : 'Gesamtleistung',
    description: [
      `netto ${formatEuroCents(undeducted.taxBasisCents)} · brutto ${formatEuroCents(undeducted.grossCents)}`,
      ...undeducted.taxSubtotals.map(taxRowText),
    ].join('\n'),
  };
}

/**
 * The document-level allowances, each on its VAT row's net of the own lines,
 * then a final invoice's whole work after them. The VAT rows that follow are
 * computed on the reduced net, as the XML states.
 */
function allowanceSection(invoice: CalculatedInvoice): BusinessDocument['sections'][number] {
  const { allowances } = invoice;
  return {
    number: '',
    title: allowances[0]?.reason ?? '',
    positions: [
      ...allowances.map((allowance) => ({
        kind: 'adjustment' as const,
        number: '',
        text: `${allowance.reason} ${formatTaxRate(allowance.percentBasisPoints)} auf ${formatEuroCents(allowance.basisCents)}`,
        description: '',
        amountCents: -allowance.amountCents,
        mark: allowances.length > 1 ? rateLabel(allowance.tax) : null,
      })),
      ...(invoice.deductions.length ? [wholeWorkLine(invoice)] : []),
    ],
    subtotalCents: -invoice.totals.allowanceCents,
  };
}

/**
 * A final invoice's second section: each deducted invoice's net per rate
 * with its VAT as issued. The totals that follow are what is left to pay;
 * the XML says the same.
 */
function deductionSection(invoice: CalculatedInvoice): BusinessDocument['sections'][number] {
  const { undeducted, deductions, lines } = invoice;
  const amounts = deductions.flatMap((deduction) => deduction.amounts);
  return {
    number: '',
    title: 'Abzüge',
    positions: lines.slice(lines.length - amounts.length).map((line, index) => {
      const amount = amounts[index];
      return {
        kind: 'adjustment',
        number: line.id,
        text: line.name,
        description: '',
        amountCents: line.netCents,
        mark: amount ? `abzüglich ${taxRowText(amount)}` : null,
      };
    }),
    subtotalCents: invoice.totals.lineNetCents - undeducted.lineNetCents,
  };
}

/**
 * A calculated invoice as the business document the renderer draws, titled
 * by its type unless the caller names it, as a Schlussrechnung does.
 */
export function invoiceDocument(
  invoice: CalculatedInvoice,
  letterhead: Letterhead,
  title: string = TITLES[invoice.typeCode],
): BusinessDocument {
  const ownLines = invoice.lines.slice(0, invoice.lines.length - deductionCount(invoice));
  return {
    issuedOn: invoice.issueDate,
    sender: letterhead.sender,
    recipientLines: [invoice.buyer.name, ...addressLines(invoice.buyer.address)],
    title: `${title} ${invoice.number}`,
    metaRows: metaRowsOf(invoice),
    openingText: openingTextOf(invoice),
    sections: [
      {
        number: '',
        title: 'Leistungen',
        positions: [
          ...ownLines.map((line) => ({
            number: line.id,
            text: line.name,
            description: line.description,
            quantity: line.quantity,
            unitLabel: UNIT_LABELS[line.unitCode] ?? line.unitCode,
            unitPriceCents: line.unitPriceCents,
            priceQuantity: line.priceQuantity,
            amountCents: line.netCents,
            kind: 'standard' as const,
          })),
          ...(invoice.deductions.length && !invoice.allowances.length ? [wholeWorkLine(invoice)] : []),
        ],
        subtotalCents: invoice.undeducted.lineNetCents,
      },
      ...(invoice.allowances.length ? [allowanceSection(invoice)] : []),
      ...(invoice.deductions.length ? [deductionSection(invoice)] : []),
    ],
    totals: {
      byRate: invoice.taxSubtotals.map(({ tax, basisCents, taxCents }) => ({
        rateBasisPoints: taxRateBasisPoints(tax),
        ...(tax.category === 'E' ? { label: 'steuerfrei' } : {}),
        netCents: basisCents,
        vatCents: taxCents,
        grossCents: basisCents + taxCents,
      })),
      netCents: invoice.totals.taxBasisCents,
      vatCents: invoice.totals.taxCents,
      grossCents: invoice.totals.grossCents,
    },
    closingText: closingTextOf(invoice),
    footerColumns: letterhead.footerColumns,
    stationery: letterhead.stationery,
  };
}
