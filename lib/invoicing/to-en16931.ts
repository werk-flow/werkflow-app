// The EN 16931 mapping of the invoice core: a calculated invoice becomes
// ZUGFeRD / Factur-X XML in the EN 16931 profile (UN/CEFACT CII D16B). This is
// the only file that writes invoice XML. It writes the computed amounts as
// they are and computes none.

import { formatGermanDate } from '@/lib/utils';

import { balanceOf, taxRateBasisPoints } from './calculate';
import type { CalculatedInvoice, InvoiceParty, InvoiceSeller, InvoiceTax } from './model';
import { carriesAsXml } from './xml-text';

/** The ZUGFeRD and Factur-X profile id of EN 16931 ("COMFORT"). */
const EN16931_PROFILE = 'urn:cen.eu:en16931:2017';

/** Payment means codes (UNTDID 4461). */
const PAYMENT_MEANS_CODE = { 'credit-transfer': '58', 'direct-debit': '59', card: '48' } as const;

/** An element's content: `@name` keys are attributes, `#` its text, other keys child elements in order. */
type XmlNode = { [element: string]: string | XmlNode | XmlNode[] };

function escapeText(text: string): string {
  if (!carriesAsXml(text)) throw new RangeError('Invoice text holds a character XML cannot carry.');
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** One element and its children, two spaces per level; an element with only text stays on one line. */
function element(name: string, content: string | XmlNode, depth: number): string {
  const pad = '  '.repeat(depth);
  if (typeof content === 'string') return `${pad}<${name}>${escapeText(content)}</${name}>`;
  const entries = Object.entries(content);
  const attributes = entries
    .filter(([key]) => key.startsWith('@'))
    .map(([key, value]) => ` ${key.slice(1)}="${escapeText(String(value)).replaceAll('"', '&quot;')}"`)
    .join('');
  const text = content['#'];
  const children = entries
    .filter(([key]) => key !== '#' && !key.startsWith('@'))
    .flatMap(([key, value]) =>
      (Array.isArray(value) ? value : [value]).map((item) => element(key, item, depth + 1)),
    );
  if (typeof text === 'string') return `${pad}<${name}${attributes}>${escapeText(text)}</${name}>`;
  if (children.length === 0) return `${pad}<${name}${attributes}/>`;
  return [`${pad}<${name}${attributes}>`, ...children, `${pad}</${name}>`].join('\n');
}

/** Cents as a decimal amount with two places: -350 → `-3.50`. */
function amount(cents: number): string {
  const magnitude = Math.abs(cents);
  const text = `${Math.trunc(magnitude / 100)}.${String(magnitude % 100).padStart(2, '0')}`;
  return cents < 0 ? `-${text}` : text;
}

/** Basis points as a percentage: 1900 → `19.00`. */
function basisPointsText(basisPoints: number): string {
  return `${Math.trunc(basisPoints / 100)}.${String(basisPoints % 100).padStart(2, '0')}`;
}

/** `YYYY-MM-DD` as UN/CEFACT format 102. */
const dateTime = (date: string, prefix: 'udt' | 'qdt' = 'udt'): XmlNode => ({
  [`${prefix}:DateTimeString`]: { '@format': '102', '#': date.replaceAll('-', '') },
});

/** The VAT element of a line or a breakdown row; `amounts` only on a breakdown row, in CII's order. */
function tradeTax(tax: InvoiceTax, amounts?: { basisCents: number; taxCents: number }): XmlNode {
  return {
    ...(amounts ? { 'ram:CalculatedAmount': amount(amounts.taxCents) } : {}),
    'ram:TypeCode': 'VAT',
    ...(amounts && tax.category === 'E' && tax.exemptionReason
      ? { 'ram:ExemptionReason': tax.exemptionReason }
      : {}),
    ...(amounts ? { 'ram:BasisAmount': amount(amounts.basisCents) } : {}),
    'ram:CategoryCode': tax.category,
    'ram:RateApplicablePercent': basisPointsText(taxRateBasisPoints(tax)),
  };
}

function postalAddress(address: InvoiceParty['address']): XmlNode {
  const [lineOne, lineTwo, lineThree] = address.lines;
  return {
    'ram:PostcodeCode': address.postalCode,
    ...(lineOne ? { 'ram:LineOne': lineOne } : {}),
    ...(lineTwo ? { 'ram:LineTwo': lineTwo } : {}),
    ...(lineThree ? { 'ram:LineThree': lineThree } : {}),
    'ram:CityName': address.city,
    'ram:CountryID': address.countryCode,
  };
}

function tradeParty(party: InvoiceParty | InvoiceSeller): XmlNode {
  const registrations: XmlNode[] = [];
  if (party.vatId) registrations.push({ 'ram:ID': { '@schemeID': 'VA', '#': party.vatId } });
  if ('taxNumber' in party && party.taxNumber) {
    registrations.push({ 'ram:ID': { '@schemeID': 'FC', '#': party.taxNumber } });
  }
  const registration = 'legalRegistrationId' in party ? party.legalRegistrationId : null;
  const identifier = 'identifier' in party ? party.identifier : null;
  return {
    // BT-29: a scheme makes it a global id; CII's schema puts both before the name.
    ...(identifier && !identifier.scheme ? { 'ram:ID': identifier.id } : {}),
    ...(identifier?.scheme ? { 'ram:GlobalID': { '@schemeID': identifier.scheme, '#': identifier.id } } : {}),
    'ram:Name': party.name,
    ...(registration ? { 'ram:SpecifiedLegalOrganization': { 'ram:ID': registration } } : {}),
    'ram:PostalTradeAddress': postalAddress(party.address),
    ...(party.email
      ? { 'ram:URIUniversalCommunication': { 'ram:URIID': { '@schemeID': 'EM', '#': party.email } } }
      : {}),
    ...(registrations.length ? { 'ram:SpecifiedTaxRegistration': registrations } : {}),
  };
}

/**
 * Zahlungsziel and Skonto as BT-20 text, or the debit for a direct debit.
 * Skonto also takes the structured line `#SKONTO#TAGE=n#PROZENT=p#` that
 * German receivers read.
 */
function paymentTermsText(invoice: CalculatedInvoice): string {
  const { payment } = invoice;
  if (payment?.kind === 'direct-debit') {
    const balance = balanceOf(invoice.totals);
    if (balance === 'due') return 'Der Betrag wird per SEPA-Lastschrift eingezogen.\n';
    if (balance === 'paid') return 'Der Betrag wurde per SEPA-Lastschrift eingezogen.\n';
    return 'Es wird nichts per SEPA-Lastschrift eingezogen.\n';
  }
  if (payment?.kind === 'card')
    return `Der Betrag wird von der Karte mit der Endung ${payment.lastFour} abgebucht.\n`;
  const lines = [`Zahlbar ohne Abzug bis ${formatGermanDate(invoice.dueDate)}.`];
  const { discount } = invoice.paymentTerms;
  if (discount) {
    lines.push(
      `Bei Zahlung innerhalb von ${discount.days} Tagen ${basisPointsText(discount.percentBasisPoints).replace('.', ',')} % Skonto.`,
      `#SKONTO#TAGE=${discount.days}#PROZENT=${basisPointsText(discount.percentBasisPoints)}#`,
    );
  }
  return `${lines.join('\n')}\n`;
}

function lineItem(line: CalculatedInvoice['lines'][number]): XmlNode {
  return {
    'ram:AssociatedDocumentLineDocument': { 'ram:LineID': line.id },
    'ram:SpecifiedTradeProduct': {
      'ram:Name': line.name,
      ...(line.description ? { 'ram:Description': line.description } : {}),
    },
    'ram:SpecifiedLineTradeAgreement': {
      'ram:NetPriceProductTradePrice': {
        'ram:ChargeAmount': amount(line.unitPriceCents),
        'ram:BasisQuantity': { '@unitCode': line.unitCode, '#': String(line.priceQuantity) },
      },
    },
    'ram:SpecifiedLineTradeDelivery': {
      'ram:BilledQuantity': { '@unitCode': line.unitCode, '#': line.quantity },
    },
    'ram:SpecifiedLineTradeSettlement': {
      'ram:ApplicableTradeTax': tradeTax(line.tax),
      'ram:SpecifiedTradeSettlementLineMonetarySummation': { 'ram:LineTotalAmount': amount(line.netCents) },
    },
  };
}

/** BG-20: a document-level allowance with its base, percentage, reason and VAT row, in CII's order. */
function allowanceCharge(allowance: CalculatedInvoice['allowances'][number]): XmlNode {
  return {
    'ram:ChargeIndicator': { 'udt:Indicator': 'false' },
    'ram:CalculationPercent': basisPointsText(allowance.percentBasisPoints),
    'ram:BasisAmount': amount(allowance.basisCents),
    'ram:ActualAmount': amount(allowance.amountCents),
    'ram:ReasonCode': allowance.reasonCode,
    'ram:Reason': allowance.reason,
    'ram:CategoryTradeTax': {
      'ram:TypeCode': 'VAT',
      'ram:CategoryCode': allowance.tax.category,
      'ram:RateApplicablePercent': basisPointsText(taxRateBasisPoints(allowance.tax)),
    },
  };
}

/** BG-16 with BG-17 (credit transfer), BG-18 (card) or BG-19's debited account side; none without a payment. */
function paymentMeans(payment: CalculatedInvoice['payment']): XmlNode {
  if (!payment) return {};
  const means: XmlNode = { 'ram:TypeCode': PAYMENT_MEANS_CODE[payment.kind] };
  if (payment.kind === 'card') {
    means['ram:ApplicableTradeSettlementFinancialCard'] = { 'ram:ID': payment.lastFour };
  }
  if (payment.kind === 'credit-transfer') {
    const { payee } = payment;
    means['ram:PayeePartyCreditorFinancialAccount'] = {
      'ram:IBANID': payee.iban,
      ...(payee.accountName ? { 'ram:AccountName': payee.accountName } : {}),
    };
    if (payee.bic) means['ram:PayeeSpecifiedCreditorFinancialInstitution'] = { 'ram:BICID': payee.bic };
  }
  return { 'ram:SpecifiedTradeSettlementPaymentMeans': means };
}

/**
 * BT-90, BG-16, BG-23, BG-14, BG-20, BT-20 with BT-89, BG-22 and BG-3 (one or more): how much is
 * owed, for what, and how it is paid. A credit transfer and its terms appear
 * only while an amount is due; a direct debit and a card are named also when
 * they settled it.
 */
function headerSettlement(invoice: CalculatedInvoice): XmlNode {
  const { delivery, payment, totals } = invoice;
  // BG-3: the invoice a corrected one replaces, and each invoice a final one deducts.
  const preceding = [
    ...(invoice.precedingInvoice ? [invoice.precedingInvoice] : []),
    ...invoice.deductions.map((deduction) => deduction.invoice),
  ];
  const owed = totals.dueCents > 0;
  const debit = payment?.kind === 'direct-debit' ? payment : null;
  const settledBy = owed || payment?.kind === 'card' || debit;
  return {
    ...(debit ? { 'ram:CreditorReferenceID': debit.creditorId } : {}),
    'ram:InvoiceCurrencyCode': invoice.currency,
    ...(settledBy ? paymentMeans(payment) : {}),
    'ram:ApplicableTradeTax': invoice.taxSubtotals.map((row) => tradeTax(row.tax, row)),
    ...(delivery.kind === 'period'
      ? {
          'ram:BillingSpecifiedPeriod': {
            'ram:StartDateTime': dateTime(delivery.start),
            'ram:EndDateTime': dateTime(delivery.end),
          },
        }
      : {}),
    ...(invoice.allowances.length
      ? { 'ram:SpecifiedTradeAllowanceCharge': invoice.allowances.map(allowanceCharge) }
      : {}),
    ...(owed || debit
      ? {
          'ram:SpecifiedTradePaymentTerms': {
            'ram:Description': paymentTermsText(invoice),
            ...(owed ? { 'ram:DueDateDateTime': dateTime(invoice.dueDate) } : {}),
            ...(debit ? { 'ram:DirectDebitMandateID': debit.mandateReference } : {}),
          },
        }
      : {}),
    'ram:SpecifiedTradeSettlementHeaderMonetarySummation': {
      'ram:LineTotalAmount': amount(totals.lineNetCents),
      ...(invoice.allowances.length ? { 'ram:AllowanceTotalAmount': amount(totals.allowanceCents) } : {}),
      'ram:TaxBasisTotalAmount': amount(totals.taxBasisCents),
      'ram:TaxTotalAmount': { '@currencyID': invoice.currency, '#': amount(totals.taxCents) },
      'ram:GrandTotalAmount': amount(totals.grossCents),
      ...(totals.paidCents ? { 'ram:TotalPrepaidAmount': amount(totals.paidCents) } : {}),
      'ram:DuePayableAmount': amount(totals.dueCents),
    },
    ...(preceding.length
      ? {
          'ram:InvoiceReferencedDocument': preceding.map((reference) => ({
            'ram:IssuerAssignedID': reference.number,
            'ram:FormattedIssueDateTime': dateTime(reference.issueDate, 'qdt'),
          })),
        }
      : {}),
  };
}

/** The invoice as ZUGFeRD EN 16931 CII XML, UTF-8 text. */
export function toEn16931(invoice: CalculatedInvoice): string {
  const { delivery } = invoice;
  const document: XmlNode = {
    '@xmlns:rsm': 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
    '@xmlns:ram': 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
    '@xmlns:qdt': 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
    '@xmlns:udt': 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
    'rsm:ExchangedDocumentContext': {
      'ram:GuidelineSpecifiedDocumentContextParameter': { 'ram:ID': EN16931_PROFILE },
    },
    'rsm:ExchangedDocument': {
      'ram:ID': invoice.number,
      'ram:TypeCode': invoice.typeCode,
      'ram:IssueDateTime': dateTime(invoice.issueDate),
      ...(invoice.notes.length
        ? { 'ram:IncludedNote': invoice.notes.map((note) => ({ 'ram:Content': note })) }
        : {}),
    },
    'rsm:SupplyChainTradeTransaction': {
      'ram:IncludedSupplyChainTradeLineItem': invoice.lines.map(lineItem),
      'ram:ApplicableHeaderTradeAgreement': {
        ...(invoice.buyerReference ? { 'ram:BuyerReference': invoice.buyerReference } : {}),
        'ram:SellerTradeParty': tradeParty(invoice.seller),
        'ram:BuyerTradeParty': tradeParty(invoice.buyer),
        ...(invoice.orderReference
          ? { 'ram:BuyerOrderReferencedDocument': { 'ram:IssuerAssignedID': invoice.orderReference } }
          : {}),
      },
      'ram:ApplicableHeaderTradeDelivery': {
        ...(invoice.deliverTo
          ? {
              'ram:ShipToTradeParty': {
                'ram:Name': invoice.deliverTo.name,
                'ram:PostalTradeAddress': postalAddress(invoice.deliverTo.address),
              },
            }
          : {}),
        ...(delivery.kind === 'date'
          ? { 'ram:ActualDeliverySupplyChainEvent': { 'ram:OccurrenceDateTime': dateTime(delivery.date) } }
          : {}),
      },
      'ram:ApplicableHeaderTradeSettlement': headerSettlement(invoice),
    },
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n${element('rsm:CrossIndustryInvoice', document, 0)}\n`;
}
