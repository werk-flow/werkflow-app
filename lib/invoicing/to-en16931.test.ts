import { describe, expect, test } from 'bun:test';

import { calculateInvoice } from './calculate';
import {
  CARD_INVOICE,
  DIRECT_DEBIT_INVOICE,
  EXEMPT_INVOICE,
  FINAL_INVOICE,
  FINAL_INVOICE_WITH_SKONTO,
  MIXED_RATE_INVOICE,
  PARTIAL_INVOICE,
  PREPAYMENT_INVOICE,
  STANDARD_RATE_INVOICE,
  STORNO_INVOICE,
} from './fixtures/reference-invoices';
import type { InvoiceDraft } from './model';
import { toEn16931 } from './to-en16931';

// What the EN 16931 rules cannot demand but the model says: the CEN rules
// accept a 384 without its original and payment terms without Skonto.
describe('toEn16931', () => {
  test('a Storno is type 384 and names the invoice it cancels (BG-3)', () => {
    const xml = toEn16931(calculateInvoice(STORNO_INVOICE));
    expect(xml).toContain('<ram:TypeCode>384</ram:TypeCode>');
    expect(xml).toMatch(
      /<ram:InvoiceReferencedDocument>\s*<ram:IssuerAssignedID>RE-2026-0002<\/ram:IssuerAssignedID>\s*<ram:FormattedIssueDateTime>\s*<qdt:DateTimeString format="102">20261114</,
    );
    // Nothing is owed on a Storno, so it carries no payment terms.
    expect(xml).not.toContain('SpecifiedTradePaymentTerms');
  });

  test('a Schlussrechnung names each deducted instalment (BG-3) and subtracts it in a line per rate', () => {
    const xml = toEn16931(calculateInvoice(FINAL_INVOICE));
    expect(xml).toContain('<ram:TypeCode>380</ram:TypeCode>');
    const references = [...xml.matchAll(/<ram:InvoiceReferencedDocument>\s*<ram:IssuerAssignedID>([^<]+)</g)];
    expect(references.map(([, number]) => number)).toEqual(['RE-2026-0004', 'RE-2026-0005']);
    // A deduction is quantity -1 at a positive price (BR-27), so its line amount is negative.
    expect(xml).toMatch(
      /<ram:Name>Abzug Abschlagsrechnung RE-2026-0005 vom 14\.11\.2026, 7 %<\/ram:Name>[\s\S]*?<ram:ChargeAmount>39\.90<[\s\S]*?<ram:BilledQuantity unitCode="C62">-1<[\s\S]*?<ram:LineTotalAmount>-39\.90</,
    );
    // The VAT left at 19 % is the work's 10.145,92 less 1.824,00 and 2.905,10.
    expect(xml).toMatch(
      /<ram:CalculatedAmount>5416\.82<\/ram:CalculatedAmount>[\s\S]*?<ram:BasisAmount>28509\.57</,
    );
    expect(xml).toContain('<ram:DuePayableAmount>33926.39</ram:DuePayableAmount>');
  });

  test('a Skonto für Anzahlung is a document allowance per rate (BG-20) and lowers the tax basis (BT-107, BT-109)', () => {
    const xml = toEn16931(calculateInvoice(FINAL_INVOICE_WITH_SKONTO));
    expect(xml).toMatch(
      /<ram:SpecifiedTradeAllowanceCharge>\s*<ram:ChargeIndicator>\s*<udt:Indicator>false<\/udt:Indicator>\s*<\/ram:ChargeIndicator>\s*<ram:CalculationPercent>2\.00<\/ram:CalculationPercent>\s*<ram:BasisAmount>53399\.57<\/ram:BasisAmount>\s*<ram:ActualAmount>1067\.99<\/ram:ActualAmount>\s*<ram:ReasonCode>95<\/ram:ReasonCode>\s*<ram:Reason>Skonto für Anzahlung<\/ram:Reason>\s*<ram:CategoryTradeTax>\s*<ram:TypeCode>VAT<\/ram:TypeCode>\s*<ram:CategoryCode>S<\/ram:CategoryCode>\s*<ram:RateApplicablePercent>19\.00</,
    );
    expect(xml).toContain('<ram:ActualAmount>0.80</ram:ActualAmount>');
    expect(xml).toMatch(
      /<ram:LineTotalAmount>28509\.57<\/ram:LineTotalAmount>\s*<ram:AllowanceTotalAmount>1068\.79<\/ram:AllowanceTotalAmount>\s*<ram:TaxBasisTotalAmount>27440\.78</,
    );
    // Without an allowance no BG-20 is written.
    expect(toEn16931(calculateInvoice(FINAL_INVOICE))).not.toContain('AllowanceCharge');
  });

  test('each document type is written as its UNTDID 1001 code (BT-3)', () => {
    for (const [draft, code] of [
      [MIXED_RATE_INVOICE, '380'],
      [PREPAYMENT_INVOICE, '386'],
      [PARTIAL_INVOICE, '326'],
    ] as const) {
      expect(toEn16931(calculateInvoice(draft))).toContain(`<ram:TypeCode>${code}</ram:TypeCode>`);
    }
  });

  test('Zahlungsziel and Skonto reach the payment terms, with the structured Skonto line', () => {
    const xml = toEn16931(calculateInvoice(STANDARD_RATE_INVOICE));
    expect(xml).toContain('Zahlbar ohne Abzug bis 28.11.2026.');
    expect(xml).toContain('Bei Zahlung innerhalb von 7 Tagen 2,00 % Skonto.');
    expect(xml).toContain('#SKONTO#TAGE=7#PROZENT=2.00#');
    expect(xml).toMatch(/<ram:DueDateDateTime>\s*<udt:DateTimeString format="102">20261128</);
  });

  test('a period of service is the billing period; a date of service the delivery date', () => {
    expect(toEn16931(calculateInvoice(STANDARD_RATE_INVOICE))).toMatch(
      /<ram:BillingSpecifiedPeriod>\s*<ram:StartDateTime>\s*<udt:DateTimeString format="102">20261103</,
    );
    expect(toEn16931(calculateInvoice(EXEMPT_INVOICE))).toMatch(
      /<ram:ActualDeliverySupplyChainEvent>\s*<ram:OccurrenceDateTime>\s*<udt:DateTimeString format="102">20261110</,
    );
  });

  test('text keeps what looks like an entity reference: the writer decodes none of it', () => {
    const [first] = STANDARD_RATE_INVOICE.lines;
    if (!first) throw new Error('fixture without lines');
    const xml = toEn16931(
      calculateInvoice({
        ...STANDARD_RATE_INVOICE,
        buyer: { ...STANDARD_RATE_INVOICE.buyer, name: 'Müller & Söhne &amp; Co' },
        lines: [{ ...first, name: 'Ersatzteil &lt;A&gt; "B"' }],
      }),
    );
    expect(xml).toContain('<ram:Name>Müller &amp; Söhne &amp;amp; Co</ram:Name>');
    expect(xml).toContain('<ram:Name>Ersatzteil &amp;lt;A&amp;gt; "B"</ram:Name>');
  });

  test('text with a control character XML 1.0 cannot carry is refused, never written', () => {
    const draft = {
      ...STANDARD_RATE_INVOICE,
      seller: { ...STANDARD_RATE_INVOICE.seller, name: 'Sonnenberg\u000BGmbH' },
    };
    expect(() => toEn16931(calculateInvoice(draft))).toThrow(RangeError);
  });

  test('an unpaired surrogate is refused, a surrogate pair is written', () => {
    const lone = {
      ...STANDARD_RATE_INVOICE,
      seller: { ...STANDARD_RATE_INVOICE.seller, name: 'Sonnenberg\uD800' },
    };
    expect(() => toEn16931(calculateInvoice(lone))).toThrow(RangeError);
    const pair = {
      ...STANDARD_RATE_INVOICE,
      seller: { ...STANDARD_RATE_INVOICE.seller, name: 'Sonnenberg \u{1F527}' },
    };
    expect(toEn16931(calculateInvoice(pair))).toContain('Sonnenberg \u{1F527}');
  });

  test('the § 19 exemption carries its reason and a zero rate', () => {
    const xml = toEn16931(calculateInvoice(EXEMPT_INVOICE));
    expect(xml).toContain(
      '<ram:ExemptionReason>Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.</ram:ExemptionReason>',
    );
    expect(xml).toContain('<ram:CategoryCode>E</ram:CategoryCode>');
    expect(xml).toContain('<ram:RateApplicablePercent>0.00</ram:RateApplicablePercent>');
  });

  test('a direct debit is code 59 with the creditor ID (BT-90) and the mandate reference (BT-89)', () => {
    const xml = toEn16931(calculateInvoice(DIRECT_DEBIT_INVOICE));
    expect(xml).toMatch(
      /<ram:ApplicableHeaderTradeSettlement>\s*<ram:CreditorReferenceID>DE98ZZZ09999999999</,
    );
    expect(xml).toMatch(
      /<ram:SpecifiedTradeSettlementPaymentMeans>\s*<ram:TypeCode>59<\/ram:TypeCode>\s*<\/ram/,
    );
    expect(xml).toContain('<ram:DirectDebitMandateID>MUSTERMANDAT0001</ram:DirectDebitMandateID>');
    expect(xml).toContain('Der Betrag wird per SEPA-Lastschrift eingezogen.');
    expect(xml).not.toContain('TotalPrepaidAmount');
  });

  test('a debit names a collection as done only when a payment is recorded', () => {
    const [line] = DIRECT_DEBIT_INVOICE.lines;
    if (!line) throw new Error('fixture without lines');
    const text = (draft: InvoiceDraft) =>
      /<ram:SpecifiedTradePaymentTerms>\s*<ram:Description>([^<]*)</.exec(
        toEn16931(calculateInvoice(draft)),
      )?.[1];
    expect(text({ ...DIRECT_DEBIT_INVOICE, paidCents: 49900 })).toBe(
      'Der Betrag wurde per SEPA-Lastschrift eingezogen.\n',
    );
    const nothingCollected = 'Es wird nichts per SEPA-Lastschrift eingezogen.\n';
    expect(text({ ...DIRECT_DEBIT_INVOICE, lines: [{ ...line, unitPriceCents: 0 }] })).toBe(nothingCollected);
    expect(
      text({
        ...DIRECT_DEBIT_INVOICE,
        typeCode: '384',
        precedingInvoice: { number: 'MUSTER-0001', issueDate: '2026-11-15' },
        lines: [{ ...line, quantity: '-1' }],
      }),
    ).toBe(nothingCollected);
  });

  test("a seller identifier (BT-29) comes before the seller's name: its ID without a scheme, its global ID with one", () => {
    const xml = toEn16931(calculateInvoice(DIRECT_DEBIT_INVOICE));
    expect(xml).toMatch(/<ram:SellerTradeParty>\s*<ram:ID>DE98ZZZ09999999999<\/ram:ID>\s*<ram:Name>/);
    expect(xml).toMatch(
      /<ram:SpecifiedTaxRegistration>\s*<ram:ID schemeID="FC">12\/345\/67890<\/ram:ID>\s*<\/ram:SpecifiedTaxRegistration>\s*<\/ram:SellerTradeParty>/,
    );
    const gln = toEn16931(
      calculateInvoice({
        ...DIRECT_DEBIT_INVOICE,
        seller: { ...DIRECT_DEBIT_INVOICE.seller, identifier: { id: '4000001000005', scheme: '0088' } },
      }),
    );
    expect(gln).toMatch(
      /<ram:SellerTradeParty>\s*<ram:GlobalID schemeID="0088">4000001000005<\/ram:GlobalID>\s*<ram:Name>/,
    );
  });

  test('a settled card payment is code 48 with the last four digits, paid in full and owing nothing', () => {
    const xml = toEn16931(calculateInvoice(CARD_INVOICE));
    expect(xml).toMatch(
      /<ram:TypeCode>48<\/ram:TypeCode>\s*<ram:ApplicableTradeSettlementFinancialCard>\s*<ram:ID>4242<\/ram:ID>/,
    );
    expect(xml).toContain('<ram:TotalPrepaidAmount>499.00</ram:TotalPrepaidAmount>');
    expect(xml).toContain('<ram:DuePayableAmount>0.00</ram:DuePayableAmount>');
    expect(xml).not.toContain('SpecifiedTradePaymentTerms');
    expect(xml).not.toContain('CreditorReferenceID');
  });
});
