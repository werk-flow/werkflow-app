// Where the two syntaxes of EN 16931 keep each value: UN/CEFACT CII, which
// ZUGFeRD and one form of XRechnung use, and OASIS UBL. A path runs from the
// root unless its comment names another element, and `|` separates alternative
// names of one step. An empty path is a value the syntax does not have.
// read-invoice.ts reads both alike.

/** A line's values, below the line. */
type LinePaths = {
  articleNumber: string;
  name: string;
  description: string;
  orderNumber: string;
  quantity: string;
  price: string;
  /** The first one stated counts: CII may state it beside the gross price alone. */
  priceQuantities: readonly string[];
  net: string;
  taxCategory: string;
  taxRate: string;
  /** Set on a line that only groups or explains others (EXTENDED). */
  status: string;
};

export type InvoiceSyntax = {
  /** Every namespace of the syntax starts with it. */
  family: string;
  /** The one namespace in which the schema has an element of the paths below. */
  namespaceOf: (name: string) => string;
  roots: Readonly<Record<string, 'invoice' | 'credit_note' | 'either'>>;
  guideline: string;
  typeCode: string;
  number: string;
  issueDate: string;
  dueDates: readonly string[];
  deliveryDates: string;
  periodStart: string;
  periodEnd: string;
  orderNumber: string;
  currency: string;
  sellerName: string;
  /** The seller's tax registrations; below one, its id and what says whether that is the VAT id. */
  registrations: string;
  registration: { id: string; scheme: string; vatScheme: string };
  lineTotal: string;
  allowanceTotal: string;
  chargeTotal: string;
  net: string;
  gross: string;
  prepaid: string;
  rounding: string;
  /** The payment terms as text (BT-20). */
  paymentTerms: string;
  /** A discount for early payment in a field of its own, which EN 16931 lacks and EXTENDED and UBL have. */
  paymentDiscounts: readonly string[];
  taxTotals: string;
  /** The VAT rows; below one, its values. */
  taxes: string;
  tax: { category: string; rate: string; net: string; tax: string };
  /** The document's allowances and charges; below one, its values. */
  adjustments: string;
  adjustment: { isCharge: string; amount: string };
  /** Amounts that count as charges and have no indicator (EXTENDED). */
  logisticsCharges: string;
  lines: string;
  line: LinePaths;
};

const TRADE = 'SupplyChainTradeTransaction';
const AGREEMENT = `${TRADE}/ApplicableHeaderTradeAgreement`;
const DELIVERY = `${TRADE}/ApplicableHeaderTradeDelivery`;
const SETTLEMENT = `${TRADE}/ApplicableHeaderTradeSettlement`;
const PAYMENT_TERMS = `${SETTLEMENT}/SpecifiedTradePaymentTerms`;
const TOTALS = `${SETTLEMENT}/SpecifiedTradeSettlementHeaderMonetarySummation`;

const CII_DOCUMENT = new Set(['ExchangedDocumentContext', 'ExchangedDocument', TRADE]);
const CII_DATA_TYPES = new Set(['DateTimeString', 'Indicator']);

const CII: InvoiceSyntax = {
  family: 'urn:un:unece:uncefact:data:standard:',
  namespaceOf: (name) => {
    const part = CII_DOCUMENT.has(name)
      ? 'CrossIndustryInvoice'
      : CII_DATA_TYPES.has(name)
        ? 'UnqualifiedDataType'
        : 'ReusableAggregateBusinessInformationEntity';
    return `urn:un:unece:uncefact:data:standard:${part}:100`;
  },
  roots: {
    'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100 CrossIndustryInvoice': 'either',
  },
  guideline: 'ExchangedDocumentContext/GuidelineSpecifiedDocumentContextParameter/ID',
  typeCode: 'ExchangedDocument/TypeCode',
  number: 'ExchangedDocument/ID',
  issueDate: 'ExchangedDocument/IssueDateTime/DateTimeString',
  dueDates: [`${PAYMENT_TERMS}/DueDateDateTime/DateTimeString`],
  deliveryDates: `${DELIVERY}/ActualDeliverySupplyChainEvent/OccurrenceDateTime/DateTimeString`,
  periodStart: `${SETTLEMENT}/BillingSpecifiedPeriod/StartDateTime/DateTimeString`,
  periodEnd: `${SETTLEMENT}/BillingSpecifiedPeriod/EndDateTime/DateTimeString`,
  orderNumber: `${AGREEMENT}/BuyerOrderReferencedDocument/IssuerAssignedID`,
  currency: `${SETTLEMENT}/InvoiceCurrencyCode`,
  sellerName: `${AGREEMENT}/SellerTradeParty/Name`,
  registrations: `${AGREEMENT}/SellerTradeParty/SpecifiedTaxRegistration`,
  registration: { id: 'ID', scheme: '', vatScheme: 'VA' },
  lineTotal: `${TOTALS}/LineTotalAmount`,
  allowanceTotal: `${TOTALS}/AllowanceTotalAmount`,
  chargeTotal: `${TOTALS}/ChargeTotalAmount`,
  net: `${TOTALS}/TaxBasisTotalAmount`,
  gross: `${TOTALS}/GrandTotalAmount`,
  prepaid: `${TOTALS}/TotalPrepaidAmount`,
  rounding: `${TOTALS}/RoundingAmount`,
  paymentTerms: `${PAYMENT_TERMS}/Description`,
  paymentDiscounts: [
    `${PAYMENT_TERMS}/ApplicableTradePaymentDiscountTerms/CalculationPercent`,
    `${PAYMENT_TERMS}/ApplicableTradePaymentDiscountTerms/ActualDiscountAmount`,
  ],
  taxTotals: `${TOTALS}/TaxTotalAmount`,
  taxes: `${SETTLEMENT}/ApplicableTradeTax`,
  tax: {
    category: 'CategoryCode',
    rate: 'RateApplicablePercent',
    net: 'BasisAmount',
    tax: 'CalculatedAmount',
  },
  adjustments: `${SETTLEMENT}/SpecifiedTradeAllowanceCharge`,
  adjustment: { isCharge: 'ChargeIndicator/Indicator', amount: 'ActualAmount' },
  logisticsCharges: `${SETTLEMENT}/SpecifiedLogisticsServiceCharge/AppliedAmount`,
  lines: `${TRADE}/IncludedSupplyChainTradeLineItem`,
  line: {
    articleNumber: 'SpecifiedTradeProduct/SellerAssignedID',
    name: 'SpecifiedTradeProduct/Name',
    description: 'SpecifiedTradeProduct/Description',
    orderNumber: 'SpecifiedLineTradeAgreement/BuyerOrderReferencedDocument/IssuerAssignedID',
    quantity: 'SpecifiedLineTradeDelivery/BilledQuantity',
    price: 'SpecifiedLineTradeAgreement/NetPriceProductTradePrice/ChargeAmount',
    priceQuantities: [
      'SpecifiedLineTradeAgreement/NetPriceProductTradePrice/BasisQuantity',
      'SpecifiedLineTradeAgreement/GrossPriceProductTradePrice/BasisQuantity',
    ],
    net: 'SpecifiedLineTradeSettlement/SpecifiedTradeSettlementLineMonetarySummation/LineTotalAmount',
    taxCategory: 'SpecifiedLineTradeSettlement/ApplicableTradeTax/CategoryCode',
    taxRate: 'SpecifiedLineTradeSettlement/ApplicableTradeTax/RateApplicablePercent',
    status: 'AssociatedDocumentLineDocument/LineStatusReasonCode',
  },
};

/** The elements of the UBL paths that hold others; the rest hold a value. */
const UBL_AGGREGATES = new Set(
  (
    'AccountingSupplierParty AllowanceCharge ClassifiedTaxCategory CreditNoteLine Delivery InvoiceLine ' +
    'InvoicePeriod Item LegalMonetaryTotal OrderLineReference OrderReference Party PartyLegalEntity ' +
    'PartyTaxScheme PaymentMeans PaymentTerms Price SellersItemIdentification TaxCategory TaxScheme TaxSubtotal TaxTotal'
  ).split(' '),
);

const UBL: InvoiceSyntax = {
  family: 'urn:oasis:names:specification:ubl:schema:xsd:',
  namespaceOf: (name) =>
    `urn:oasis:names:specification:ubl:schema:xsd:Common${UBL_AGGREGATES.has(name) ? 'Aggregate' : 'Basic'}Components-2`,
  roots: {
    'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2 Invoice': 'invoice',
    'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2 CreditNote': 'credit_note',
  },
  guideline: 'CustomizationID',
  typeCode: 'InvoiceTypeCode|CreditNoteTypeCode',
  number: 'ID',
  issueDate: 'IssueDate',
  // A credit note has no DueDate of its own.
  dueDates: ['DueDate', 'PaymentMeans/PaymentDueDate'],
  deliveryDates: 'Delivery/ActualDeliveryDate',
  periodStart: 'InvoicePeriod/StartDate',
  periodEnd: 'InvoicePeriod/EndDate',
  orderNumber: 'OrderReference/ID',
  currency: 'DocumentCurrencyCode',
  sellerName: 'AccountingSupplierParty/Party/PartyLegalEntity/RegistrationName',
  registrations: 'AccountingSupplierParty/Party/PartyTaxScheme',
  registration: { id: 'CompanyID', scheme: 'TaxScheme/ID', vatScheme: 'VAT' },
  lineTotal: 'LegalMonetaryTotal/LineExtensionAmount',
  allowanceTotal: 'LegalMonetaryTotal/AllowanceTotalAmount',
  chargeTotal: 'LegalMonetaryTotal/ChargeTotalAmount',
  net: 'LegalMonetaryTotal/TaxExclusiveAmount',
  gross: 'LegalMonetaryTotal/TaxInclusiveAmount',
  prepaid: 'LegalMonetaryTotal/PrepaidAmount',
  rounding: 'LegalMonetaryTotal/PayableRoundingAmount',
  paymentTerms: 'PaymentTerms/Note',
  paymentDiscounts: ['PaymentTerms/SettlementDiscountPercent', 'PaymentTerms/SettlementDiscountAmount'],
  taxTotals: 'TaxTotal/TaxAmount',
  taxes: 'TaxTotal/TaxSubtotal',
  tax: { category: 'TaxCategory/ID', rate: 'TaxCategory/Percent', net: 'TaxableAmount', tax: 'TaxAmount' },
  adjustments: 'AllowanceCharge',
  adjustment: { isCharge: 'ChargeIndicator', amount: 'Amount' },
  logisticsCharges: '',
  lines: 'InvoiceLine|CreditNoteLine',
  line: {
    articleNumber: 'Item/SellersItemIdentification/ID',
    name: 'Item/Name',
    description: 'Item/Description',
    orderNumber: 'OrderLineReference/OrderReference/ID',
    quantity: 'InvoicedQuantity|CreditedQuantity',
    price: 'Price/PriceAmount',
    priceQuantities: ['Price/BaseQuantity'],
    net: 'LineExtensionAmount',
    taxCategory: 'Item/ClassifiedTaxCategory/ID',
    taxRate: 'Item/ClassifiedTaxCategory/Percent',
    status: '',
  },
};

export const INVOICE_SYNTAXES = { cii: CII, ubl: UBL } as const;
