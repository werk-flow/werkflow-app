import { describe, expect, spyOn, test } from 'bun:test';
import { deflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';

import { calculateInvoice } from '@/lib/invoicing/calculate';
import { pdfCarrying } from '@/lib/invoicing/fixtures/e-invoice-pdf';
import {
  EXEMPT_INVOICE,
  FINAL_INVOICE_WITH_SKONTO,
  MIXED_RATE_INVOICE,
  STANDARD_RATE_INVOICE,
  STORNO_INVOICE,
} from '@/lib/invoicing/fixtures/reference-invoices';
import { importLoadingSaxon } from '@/lib/invoicing/fixtures/saxon-import';
import type { InvoiceDraft } from '@/lib/invoicing/model';
import { toEn16931 } from '@/lib/invoicing/to-en16931';
import { ublDocument } from '@/lib/testing/fixtures/supplier-ubl';

import type { FormatCode } from './model';

const { default: SaxonJS } = await importLoadingSaxon(() => import('saxon-js'));
const { readOriginal } = await importLoadingSaxon(() => import('./read-original'));

/** Its payment terms state only the due date, so nothing in it is left unkept. */
const WITHOUT_SKONTO: InvoiceDraft = {
  ...STANDARD_RATE_INVOICE,
  paymentTerms: { ...STANDARD_RATE_INVOICE.paymentTerms, discount: null },
};

const cii = (draft: InvoiceDraft): string => toEn16931(calculateInvoice(draft));
const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
const read = (text: string) => readOriginal(bytesOf(text));
/** The text with one part exchanged; a part that is not there fails the test. */
function changed(text: string, from: string, to: string): string {
  expect(text).toContain(from);
  return text.replaceAll(from, to);
}
const refusedAs = (code: FormatCode) => ({
  values: null,
  ruleCheck: 'no_data' as const,
  findings: [{ kind: 'format' as const, code }],
});
const unreadable = (field: string) => ({
  values: null,
  ruleCheck: 'no_data' as const,
  findings: [{ kind: 'format' as const, code: 'value_unreadable' as const, field }],
});

describe('the values of a received CII invoice', () => {
  test('are kept as stated: seller, dates, order, fractions of a cent, a negative line', async () => {
    const { values, ruleCheck, findings } = await read(cii(WITHOUT_SKONTO));
    expect({ ruleCheck, findings }).toEqual({ ruleCheck: 'passed', findings: [] });
    expect(values).toMatchObject({
      kind: 'invoice',
      seller_name: 'Haustechnik Sonnenberg GmbH',
      seller_vat_id: 'DE123456789',
      seller_tax_number: null,
      invoice_number: 'RE-2026-0001',
      issue_date: '2026-11-14',
      due_date: '2026-11-28',
      service_start: '2026-11-03',
      service_end: '2026-11-07',
      order_number: 'B-4711',
      net_cents: 23650,
      tax_cents: 4494,
      gross_cents: 28144,
      taxes: [{ tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 23650, tax_cents: 4494 }],
    });
    expect(values?.lines[2]).toEqual({
      article_number: null,
      name: 'Kupferrohr 15 mm',
      description: null,
      order_number: null,
      quantity: '12.125',
      unit: 'MTR',
      unit_price_cents: '1234',
      price_quantity: '100',
      net_cents: 150,
      tax_category: 'S',
      tax_rate_basis_points: 1900,
    });
    expect(values?.lines[3]?.net_cents).toBe(-3500);
  });

  test('two tax rates, a document allowance and no VAT each add up and pass the rules', async () => {
    for (const draft of [MIXED_RATE_INVOICE, FINAL_INVOICE_WITH_SKONTO, EXEMPT_INVOICE]) {
      const invoice = calculateInvoice(draft);
      const { values, ruleCheck, findings } = await read(toEn16931(invoice));
      expect({ ruleCheck, findings }).toEqual({ ruleCheck: 'passed', findings: [] });
      expect(values?.gross_cents).toBe(invoice.totals.grossCents);
      expect(values?.taxes).toHaveLength(invoice.taxSubtotals.length);
    }
  });

  test('a credit note keeps its positive sign and a cancelling invoice its negative one', async () => {
    const xml = cii(STANDARD_RATE_INVOICE);
    const credit = await read(changed(xml, '<ram:TypeCode>380<', '<ram:TypeCode>381<'));
    expect(credit.values).toMatchObject({ kind: 'credit_note', gross_cents: 28144 });
    const storno = await read(cii(STORNO_INVOICE));
    expect(storno.values?.kind).toBe('invoice');
    expect(storno.values?.gross_cents).toBeLessThan(0);
  });

  test('a construction payment request is an invoice; a mere valuation of the work gives no values', async () => {
    const xml = cii(WITHOUT_SKONTO);
    const withCode = (code: number) => changed(xml, '<ram:TypeCode>380<', `<ram:TypeCode>${code}<`);
    for (const code of [211, 218, 219]) {
      const { values, ruleCheck, findings } = await read(withCode(code));
      expect({ code, ruleCheck, findings }).toEqual({ code, ruleCheck: 'passed', findings: [] });
      expect(values).toMatchObject({ kind: 'invoice', gross_cents: 28144 });
    }
    for (const code of [202, 203, 204])
      expect(await read(withCode(code))).toEqual(refusedAs('document_type_not_accepted'));
  });

  test('reverse charge keeps its category and a tax of zero', async () => {
    const xml = cii(EXEMPT_INVOICE);
    const { values } = await read(changed(xml, '<ram:CategoryCode>E<', '<ram:CategoryCode>AE<'));
    expect(values?.taxes).toEqual([
      { tax_category: 'AE', tax_rate_basis_points: 0, net_cents: 8250, tax_cents: 0 },
    ]);
  });

  test('a price per hundred is one, also when only the gross price says so', async () => {
    const xml = cii(STANDARD_RATE_INVOICE);
    const net =
      /<ram:NetPriceProductTradePrice>[\s\S]*?<\/ram:NetPriceProductTradePrice>/.exec(xml)?.[0] ?? '-';
    const perUnit = net.replace(/<ram:BasisQuantity[\s\S]*?<\/ram:BasisQuantity>/, '');
    const basis = (quantity: number) => `<ram:BasisQuantity unitCode="H87">${quantity}</ram:BasisQuantity>`;
    const gross = `<ram:GrossPriceProductTradePrice><ram:ChargeAmount>30.00</ram:ChargeAmount>${basis(100)}</ram:GrossPriceProductTradePrice>`;
    const priceQuantity = async (price: string) =>
      (await read(xml.replace(net, price))).values?.lines[0]?.price_quantity;
    expect(await priceQuantity(perUnit)).toBeNull();
    expect(await priceQuantity(gross + perUnit)).toBe('100');
    const own = perUnit.replace('</ram:Net', `${basis(10)}</ram:Net`);
    expect(await priceQuantity(gross + own)).toBe('10');
  });

  test('rows of one rate with different exemption reasons become the one row the record keeps', async () => {
    const xml = cii(EXEMPT_INVOICE);
    const row = /<ram:ApplicableTradeTax>\s*<ram:CalculatedAmount>[\s\S]*?<\/ram:ApplicableTradeTax>/.exec(
      xml,
    );
    const half = changed(row?.[0] ?? '', '82.50', '41.25');
    const { values, findings } = await read(changed(xml, row?.[0] ?? '-', half + half));
    expect(values?.taxes).toEqual([
      { tax_category: 'E', tax_rate_basis_points: 0, net_cents: 8250, tax_cents: 0 },
    ]);
    expect(findings.filter((finding) => finding.kind === 'amounts')).toEqual([]);
  });
});

describe('the values of a received UBL document', () => {
  test('an invoice with two rates, an allowance and a charge; the missing rule check is named', async () => {
    const { values, ruleCheck, findings } = await read(ublDocument('Invoice'));
    expect({ ruleCheck, findings }).toEqual({ ruleCheck: 'not_checked_ubl', findings: [] });
    expect(values).toMatchObject({
      kind: 'invoice',
      seller_name: 'Rohrhandel Müller & Söhne GmbH',
      seller_vat_id: 'DE111111111',
      seller_tax_number: '11/111/11111',
      invoice_number: 'R 2001',
      issue_date: '2026-03-02',
      due_date: '2026-04-01',
      service_start: '2026-02-01',
      service_end: '2026-02-28',
      order_number: 'B-77',
      net_cents: 16975,
      tax_cents: 2625,
      gross_cents: 19600,
    });
    expect(values?.taxes.map((row) => row.tax_rate_basis_points)).toEqual([1900, 700]);
    expect(values?.lines[0]).toEqual({
      article_number: '4711',
      name: 'Kupferrohr',
      description: 'DN 20',
      order_number: 'B-77',
      quantity: '250.5',
      unit: 'MTR',
      unit_price_cents: '4980.03992',
      price_quantity: '100',
      net_cents: 12475,
      tax_category: 'S',
      tax_rate_basis_points: 1900,
    });
  });

  test('a credit note, whose root and type code must agree', async () => {
    const credit = ublDocument('CreditNote');
    expect((await read(credit)).values).toMatchObject({ kind: 'credit_note', gross_cents: 19600 });
    expect(await read(changed(credit, 'Code>381<', 'Code>380<'))).toEqual(
      refusedAs('document_type_not_accepted'),
    );
  });

  test('a VAT id is told from the tax number in any spelling of its scheme', async () => {
    const { values } = await read(changed(ublDocument('Invoice'), '<cbc:ID>VAT<', '<cbc:ID>vat<'));
    expect([values?.seller_vat_id, values?.seller_tax_number]).toEqual(['DE111111111', '11/111/11111']);
  });

  test('text the database counts as blank is none, however long', async () => {
    const xml = ublDocument('Invoice');
    // The name's last letter makes the text one of two bytes per character.
    const long = changed(changed(xml, 'MTR', ' '.repeat(9_000_000)), 'Söhne GmbH', 'Söhne Gmbā');
    expect((await read(long)).values).toMatchObject({ seller_name: 'Rohrhandel Müller & Söhne Gmbā' });
    const unit = await read(changed(xml, 'MTR', '&#x85;'));
    expect([unit.values?.lines[0]?.unit, unit.findings]).toEqual([null, []]);
    // XML 1.1 may carry the control characters that the database counts as space.
    const order = await read(
      changed(changed(xml, 'xml version="1.0"', 'xml version="1.1"'), '>B-77<', '>&#x1c;<'),
    );
    expect(order.values?.order_number).toBeNull();
  });
});

describe('findings, kept apart, beside the values', () => {
  test('a failed rule is named by its id and field, without a text', async () => {
    const xml = cii(WITHOUT_SKONTO);
    const { values, ruleCheck, findings } = await read(changed(xml, '<ram:ID>RE-2026-0001</ram:ID>', ''));
    expect(ruleCheck).toBe('failed');
    expect(findings).toEqual([{ kind: 'rule', code: 'BR-02', field: 'number' }]);
    expect(values).toMatchObject({ invoice_number: null, gross_cents: 28144 });
  });

  test('each total that does not match its parts is named and stays as stated', async () => {
    const xml = ublDocument('Invoice');
    const amounts = async (from: string, to: string) => {
      const { values, findings } = await read(changed(xml, from, to));
      expect(values).not.toBeNull();
      return findings.map((finding) => finding.code);
    };
    expect(await amounts('>196.00</cbc:TaxInclusive', '>196.01</cbc:TaxInclusive')).toEqual(['gross_total']);
    expect(await amounts('>22.75<', '>22.76<')).toEqual(['tax_by_tax_rate']);
    expect(await amounts('>119.75<', '>119.76<')).toEqual(['net_by_tax_rate']);
    expect(await amounts('>124.75<', '>124.74<')).toEqual(['line_total']);
    expect(await amounts('>10.00</cbc:Amount>', '>9.00</cbc:Amount>')).toEqual(['allowance_total']);
    expect(await amounts('>5.00</cbc:Amount>', '>6.00</cbc:Amount>')).toEqual(['charge_total']);
    expect(await amounts('>174.75<', '>174.74<')).toEqual(['line_total', 'net_total']);
    expect(
      await amounts('<cbc:TaxInclusiveAmount currencyID="EUR">196.00</cbc:TaxInclusiveAmount>', ''),
    ).toEqual(['total_missing']);
    // A missing total hides no other one that is off.
    const withoutLineTotal = changed(
      ublDocument('Invoice'),
      '<cbc:LineExtensionAmount currencyID="EUR">174.75</cbc:LineExtensionAmount>',
      '',
    );
    const { findings } = await read(changed(withoutLineTotal, '>196.00<', '>196.01<'));
    expect(findings).toEqual([
      { kind: 'amounts', code: 'total_missing' },
      { kind: 'amounts', code: 'gross_total' },
    ]);
  });

  test('the amount already paid is kept as stated beside the full total, in both syntaxes', async () => {
    const prepaid = '<cbc:PrepaidAmount currencyID="EUR">50.00</cbc:PrepaidAmount><cbc:PayableAmount ';
    const ubl = await read(changed(ublDocument('Invoice'), '<cbc:PayableAmount ', prepaid));
    expect(ubl.values).toMatchObject({ gross_cents: 19600, prepaid_cents: 5000 });
    expect(ubl.findings).toEqual([]);
    const paid = await read(cii({ ...WITHOUT_SKONTO, paidCents: 5000 }));
    expect(paid.values).toMatchObject({ gross_cents: 28144, prepaid_cents: 5000 });
    expect(paid.findings).toEqual([]);
    expect((await read(cii(WITHOUT_SKONTO))).values?.prepaid_cents).toBeNull();
  });

  test('what the record has no place for is named, never dropped silently', async () => {
    const xml = ublDocument('Invoice');
    const means = '<cac:PaymentMeans><cbc:PaymentDueDate>2026-05-01</cbc:PaymentDueDate></cac:PaymentMeans>';
    const twoDays = await read(changed(xml, '<cac:TaxTotal>', `${means}<cac:TaxTotal>`));
    expect(twoDays.values?.due_date).toBeNull();
    expect(twoDays.findings).toEqual([{ kind: 'not_kept', code: 'several_due_dates' }]);
    // The price would read as one per 100 metres; the rest of the line and of the invoice stays.
    const perKilogram = await read(
      changed(xml, 'BaseQuantity unitCode="MTR"', 'BaseQuantity unitCode="KGM"'),
    );
    expect(perKilogram.findings).toEqual([{ kind: 'not_kept', code: 'price_in_another_unit' }]);
    expect(perKilogram.values?.lines[0]).toMatchObject({
      unit: 'MTR',
      unit_price_cents: null,
      price_quantity: null,
      net_cents: 12475,
    });
    const day = (text: string) =>
      `<cac:Delivery><cbc:ActualDeliveryDate>${text}</cbc:ActualDeliveryDate></cac:Delivery>`;
    // Beside a service period too, which stays.
    const deliveries = await read(
      changed(
        ublDocument('Invoice'),
        '</cac:AccountingSupplierParty>',
        `</cac:AccountingSupplierParty>${day('2026-02-02')}${day('2026-02-03')}`,
      ),
    );
    expect(deliveries.findings).toEqual([{ kind: 'not_kept', code: 'several_delivery_dates' }]);
    expect(deliveries.values).toMatchObject({ service_start: '2026-02-01', service_end: '2026-02-28' });
  });

  test('a rounding amount is named in both syntaxes, and one of zero is none', async () => {
    const rounded = [{ kind: 'not_kept' as const, code: 'rounding_amount' as const }];
    const xml = changed(cii(WITHOUT_SKONTO), 'DuePayableAmount>281.44<', 'DuePayableAmount>281.40<');
    const total = '<ram:GrandTotalAmount>';
    const rounding = (text: string) =>
      changed(xml, total, `<ram:RoundingAmount>${text}</ram:RoundingAmount>${total}`);
    const { values, ruleCheck, findings } = await read(rounding('-0.04'));
    expect({ ruleCheck, findings }).toEqual({ ruleCheck: 'passed', findings: rounded });
    // The record keeps the total before the rounding; the document asks for 281.40.
    expect(values?.gross_cents).toBe(28144);

    const ubl = async (text: string) => {
      const amount = `<cbc:PayableRoundingAmount currencyID="EUR">${text}</cbc:PayableRoundingAmount>`;
      return read(changed(ublDocument('Invoice'), '<cbc:PayableAmount ', `${amount}<cbc:PayableAmount `));
    };
    // One that is no amount costs the invoice none of its values: nothing keeps it.
    for (const text of ['0.04', '-0.04', '0.004', 'rund'])
      expect([text, (await ubl(text)).findings]).toEqual([text, rounded]);
    expect((await ubl('rund')).values?.gross_cents).toBe(19600);
    for (const text of ['0.00', '-0', ' ']) expect([text, (await ubl(text)).findings]).toEqual([text, []]);
  });

  test('Skonto terms are named in both syntaxes, as text or in a field of their own', async () => {
    const skonto = [{ kind: 'not_kept' as const, code: 'skonto_terms' as const }];
    const stated = await read(cii(STANDARD_RATE_INVOICE));
    expect({ ruleCheck: stated.ruleCheck, findings: stated.findings }).toEqual({
      ruleCheck: 'passed',
      findings: skonto,
    });
    expect(stated.values?.due_date).toBe('2026-11-28');

    const inCii = (terms: string) => {
      const end = '</ram:SpecifiedTradePaymentTerms>';
      return read(changed(cii(WITHOUT_SKONTO), end, `${terms}${end}`));
    };
    const inUbl = (terms: string) =>
      read(
        changed(
          ublDocument('Invoice'),
          '<cac:TaxTotal>',
          `<cac:PaymentTerms>${terms}</cac:PaymentTerms><cac:TaxTotal>`,
        ),
      );
    const notKept = async (reading: ReturnType<typeof read>) =>
      (await reading).findings.filter((finding) => finding.kind === 'not_kept');
    const percent = (value: string) =>
      `<ram:ApplicableTradePaymentDiscountTerms><ram:CalculationPercent>${value}</ram:CalculationPercent></ram:ApplicableTradePaymentDiscountTerms>`;
    expect(await notKept(inCii(percent('2.00')))).toEqual(skonto);
    expect(await notKept(inCii(percent('0')))).toEqual([]);
    const ublPercent = (value: string) =>
      `<cbc:SettlementDiscountPercent>${value}</cbc:SettlementDiscountPercent>`;
    expect(await notKept(inUbl(ublPercent('2')))).toEqual(skonto);
    expect(await notKept(inUbl(ublPercent('0.00')))).toEqual([]);

    const note = (text: string) => notKept(inUbl(`<cbc:Note>${text}</cbc:Note>`));
    for (const text of [
      '#SKONTO#TAGE=7#PROZENT=2.00#',
      '10 Tage 2 % Skonto, 30 Tage netto',
      '30 Tage ohne Abzug oder 10 Tage mit 3% SKONTO',
      'Ohne Skonto 30 Tage, mit Skonto 10 Tage',
      '8 Tg. 2% Skto.',
      '2% discount within 10 days',
      '2 % Barskonto bei Zahlung in 8 Tagen',
    ])
      expect([text, await note(text)]).toEqual([text, skonto]);
    for (const text of [
      'Zahlbar ohne Abzug bis 01.04.2026.',
      'Zahlbar in 30 Tagen, kein Skonto',
      'Ohne Abzug von Skonto',
      'Zahlbar in 30 Tagen, kein\n        Skonto',
      'Payment is due undiscounted within 30 days',
      'Die Rechnung ist nicht skontierfähig.',
      `ohne${' '.repeat(1_000_000)}Abzug`,
    ])
      expect([text.slice(0, 40), await note(text)]).toEqual([text.slice(0, 40), []]);
  });

  test('a rule check that cannot run is neither valid nor failed', async () => {
    const broken = spyOn(SaxonJS, 'transform').mockRejectedValue(new Error('Heizkörperventil'));
    const logged = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { values, ruleCheck, findings } = await read(cii(WITHOUT_SKONTO));
      expect({ ruleCheck, findings }).toEqual({ ruleCheck: 'unavailable', findings: [] });
      expect(values?.gross_cents).toBe(28144);
      expect(JSON.stringify(logged.mock.calls)).not.toContain('Heizkörperventil');
    } finally {
      broken.mockRestore();
      logged.mockRestore();
    }
  });

  test('an invoice too large for the rule engine keeps its values and says that the rules were not checked', async () => {
    const [line] = STANDARD_RATE_INVOICE.lines;
    const lines = line ? Array.from({ length: 51 }, (_, index) => ({ ...line, id: String(index + 1) })) : [];
    const small = cii(STANDARD_RATE_INVOICE);
    const taxRow = /<ram:ApplicableTradeTax>\s*<ram:CalculatedAmount>[\s\S]*?<\/ram:ApplicableTradeTax>/;
    const note = (content: string) =>
      `<ram:IncludedNote>${content}</ram:IncludedNote></rsm:ExchangedDocument>`;
    const tooLarge = [
      cii({ ...STANDARD_RATE_INVOICE, lines }),
      small.replace(taxRow, (row) => row.repeat(11)),
      changed(small, '</rsm:ExchangedDocument>', note('<ram:Content>a</ram:Content>'.repeat(2_000))),
      changed(small, '</rsm:ExchangedDocument>', note(`<ram:Content>${'a'.repeat(1_000_000)}</ram:Content>`)),
      // What a crafted file adds without an element: Saxon took over ten seconds for it.
      changed(small, '</rsm:ExchangedDocument>', `${'<!---->'.repeat(5_000)}</rsm:ExchangedDocument>`),
      changed(
        small,
        '</rsm:ExchangedDocument>',
        `<ram:X ${Array.from({ length: 1_001 }, (_, index) => `a${index}=""`).join(' ')}/></rsm:ExchangedDocument>`,
      ),
    ];
    const engine = spyOn(SaxonJS, 'transform');
    try {
      for (const xml of tooLarge) {
        const { values, ruleCheck } = await read(xml);
        expect(ruleCheck).toBe('not_checked_too_large');
        expect(values?.gross_cents).toBeGreaterThan(0);
      }
      expect(engine).not.toHaveBeenCalled();
    } finally {
      engine.mockRestore();
    }
  });
});

describe('a document that gives no values says why', () => {
  const xml = cii(WITHOUT_SKONTO);
  const ubl = ublDocument('Invoice');
  const guideline = 'urn:cen.eu:en16931:2017<';

  test('profiles without lines, other syntaxes, currencies and self-billed documents', async () => {
    for (const profile of [
      'urn:factur-x.eu:1p0:minimum',
      'urn:factur-x.eu:1p0:basicwl',
      'urn:cen.eu:en16931:20170',
    ])
      expect(await read(changed(xml, guideline, `${profile}<`))).toEqual(refusedAs('profile_not_accepted'));
    expect(
      await read('<rsm:CrossIndustryDocument xmlns:rsm="urn:ferd:CrossIndustryDocument:invoice:1p0"/>'),
    ).toEqual(refusedAs('syntax_not_accepted'));
    expect(await read(changed(ubl, 'Code>EUR<', 'Code>CHF<'))).toEqual(refusedAs('currency_not_accepted'));
    expect(await read(changed(ubl, 'Code>380<', 'Code>389<'))).toEqual(
      refusedAs('document_type_not_accepted'),
    );
  });

  test('a value that could only be guessed: half a cent, a comma, two totals, another currency, no day', async () => {
    const net = '<cbc:TaxExclusiveAmount currencyID="EUR">169.75</cbc:TaxExclusiveAmount>';
    expect(await read(changed(ubl, net, net.replace('169.75', '169.755')))).toEqual(unreadable('net_cents'));
    expect(await read(changed(ubl, net, net.replace('169.75', '169,75')))).toEqual(unreadable('net_cents'));
    expect(await read(changed(ubl, net, net + net))).toEqual(unreadable('net_cents'));
    // An element inside a value, known or foreign, would leave out a part of it.
    for (const inside of [
      '<b xmlns="urn:format">2</b>4.50',
      '<ram:ID>2</ram:ID>4.50',
      '24.50<b xmlns="urn:format"/>',
    ])
      expect(await read(changed(xml, 'ChargeAmount>24.50<', `ChargeAmount>${inside}<`))).toEqual(
        unreadable('lines[0].unit_price'),
      );
    expect(await read(changed(ubl, net, net.replace('EUR', 'USD')))).toEqual(unreadable('net_cents'));
    expect(await read(changed(ubl, 'IssueDate>2026-03-02<', 'IssueDate>2026-02-30<'))).toEqual(
      unreadable('issue_date'),
    );
    expect(await read(changed(ubl, '<cbc:Name>Fachbuch</cbc:Name>', ''))).toEqual(
      unreadable('lines[1].name'),
    );
  });

  test('an element of a foreign namespace is no value of the invoice', async () => {
    const foreign = '<x:TaxInclusiveAmount xmlns:x="urn:example">1.00</x:TaxInclusiveAmount>';
    const { values } = await read(changed(ubl, '<cbc:PayableAmount ', `${foreign}<cbc:PayableAmount `));
    expect(values?.gross_cents).toBe(19600);
  });

  test('UTF-16 reads by its byte order mark, passes the rules and is refused when broken', async () => {
    const declared = changed(xml, 'encoding="UTF-8"', 'encoding="UTF-16"');
    const littleEndian = Buffer.from(`\ufeff${declared}`, 'utf16le');
    const bigEndian = Buffer.from(littleEndian).swap16();
    const { values } = await read(xml);
    for (const bytes of [littleEndian, bigEndian]) {
      expect(await readOriginal(bytes)).toEqual({ values, ruleCheck: 'passed', findings: [] });
      expect(await readOriginal(bytes.subarray(0, -1))).toEqual(refusedAs('malformed'));
      // Half of a surrogate pair.
      const broken = Buffer.from(bytes);
      const at = broken.length - 40;
      broken.set(bytes === bigEndian ? [0xd8, 0x00] : [0x00, 0xd8], at);
      expect(await readOriginal(broken)).toEqual(refusedAs('malformed'));
    }
  });

  test('a DTD, an entity, broken markup and a wrong encoding', async () => {
    const withDtd = changed(ubl, '<Invoice ', '<!DOCTYPE Invoice [<!ENTITY a "aaaa">]><Invoice ');
    expect(await read(withDtd)).toEqual(refusedAs('dtd'));
    expect(await read(changed(ubl, '>R 2001<', '>&a;<'))).toEqual(refusedAs('malformed'));
    expect(await read(ubl.slice(0, -5))).toEqual(refusedAs('malformed'));
    expect(await readOriginal(Buffer.from(ubl, 'latin1'))).toEqual(refusedAs('malformed'));
  });

  test('a bomb by depth, by elements, by lines, by size and by what the parser joins one by one', async () => {
    const inside = (content: string) => changed(ubl, '</Invoice>', `${content}</Invoice>`);
    expect(await read(inside('<cbc:Note>'.repeat(40) + '</cbc:Note>'.repeat(40)))).toEqual(
      refusedAs('too_deep'),
    );
    expect(await read(inside('<cbc:Note/>'.repeat(200_001)))).toEqual(refusedAs('too_large'));
    expect(await read(inside('<cac:InvoiceLine/>'.repeat(5_000)))).toEqual(refusedAs('too_many_lines'));
    expect(await read(inside(' '.repeat(20 * 1024 * 1024)))).toEqual(refusedAs('too_large'));
    const attributes = Array.from({ length: 100_001 }, (_, index) => `a${index}=""`).join(' ');
    for (const costly of [
      '<!---->'.repeat(600_001),
      '&amp;'.repeat(600_001),
      '\n'.repeat(2_000_001),
      `<cbc:Note ${attributes}/>`,
    ])
      expect(await read(inside(costly))).toEqual(refusedAs('too_large'));
  });

  test('a photo and an empty file have no invoice data', async () => {
    expect(await readOriginal(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toEqual(
      refusedAs('no_structured_data'),
    );
    expect(await readOriginal(new Uint8Array())).toEqual(refusedAs('no_structured_data'));
  });

  test('an element the reader would use from a wrong namespace, which the rules do not see', async () => {
    const basis = '<ram:BasisQuantity unitCode="H87">1</ram:BasisQuantity>';
    const misplaced = basis.replaceAll('ram:', 'rsm:').replace('>1<', '>100<');
    expect(await read(changed(xml, basis, misplaced))).toEqual(refusedAs('malformed'));
    expect(await read(changed(ubl, 'cbc:BaseQuantity', 'cac:BaseQuantity'))).toEqual(refusedAs('malformed'));
    // One it does not use stays without effect.
    const other = changed(ubl, '<cac:TaxTotal>', '<cac:Unbekannt/><cac:TaxTotal>');
    expect((await read(other)).values?.gross_cents).toBe(19600);
  });
});

describe('the invoice inside a PDF', () => {
  const xml = ublDocument('Invoice');
  const attachedAs = async (names: readonly string[], useObjectStreams = true): Promise<Buffer> => {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    pdf.addPage();
    for (const name of names) await pdf.attach(bytesOf(xml), name, { mimeType: 'application/octet-stream' });
    return Buffer.from(await pdf.save({ useObjectStreams }));
  };
  const latin1 = (text: string) => Buffer.from(text, 'latin1');

  test('is read under every name ZUGFeRD gave it, packed or plain', async () => {
    const zugferd = await readOriginal(await pdfCarrying(cii(MIXED_RATE_INVOICE), { zugferd: true }));
    expect(zugferd).toMatchObject({ ruleCheck: 'passed', values: { invoice_number: 'RE-2026-0002' } });
    for (const name of ['factur-x.xml', 'xrechnung.xml', 'zugferd-invoice.xml', 'ZUGFeRD-invoice.xml'])
      expect((await readOriginal(await attachedAs(['anlage.txt', name]))).values?.invoice_number).toBe(
        'R 2001',
      );
    expect((await readOriginal(await attachedAs(['factur-x.xml'], false))).values?.gross_cents).toBe(19600);
  });

  test('is read whole when its text names the end of a stream, and an XML when it names a PDF header', async () => {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    pdf.addPage();
    const name = PDFString.of('factur-x.xml');
    const file = (text: string) =>
      pdf.context.register(pdf.context.stream(bytesOf(text), { Type: 'EmbeddedFile' }));
    const files = pdf.context.obj({
      Names: [
        name,
        { Type: 'Filespec', F: name, EF: { F: file(changed(xml, 'Kupferrohr', 'endstream 20')) } },
      ],
    });
    pdf.catalog.set(PDFName.of('Names'), pdf.context.obj({ EmbeddedFiles: files }));
    const saved = Buffer.from(await pdf.save({ useObjectStreams: false })).toString('latin1');
    expect((await readOriginal(latin1(saved))).values?.lines[0]?.name).toContain('endstream 20');
    // A wrong length falls back to the end the file shows.
    const packedPdf = (await attachedAs(['factur-x.xml'], false)).toString('latin1');
    for (const length of ['7', '9999 0 R']) {
      const wrongLength = packedPdf.replace(/\/Length \d+/g, `/Length ${length}`);
      expect((await readOriginal(latin1(wrongLength))).values?.gross_cents).toBe(19600);
    }
    const note = changed(
      xml,
      '<cbc:DocumentCurrencyCode>',
      '<cbc:Note>%PDF-1.7</cbc:Note><cbc:DocumentCurrencyCode>',
    );
    expect((await read(note)).values?.gross_cents).toBe(19600);
  });

  test('is found under a file name written as a hexadecimal string alone', async () => {
    const pdf = (await attachedAs(['factur-x.xml'], false)).toString('latin1');
    const letters = [...'factur-x.xml'].map((char) => `00${char.charCodeAt(0).toString(16)}`);
    for (const space of ['', ' ', '\n']) {
      const hexName = `<FEFF${space}${letters.join(space)}>`;
      const named = pdf.replace(/\(factur-x\.xml\)|<FEFF[\dA-F]+>/gi, hexName);
      expect(named).not.toContain('(factur-x.xml)');
      expect((await readOriginal(latin1(named))).values?.gross_cents).toBe(19600);
    }
  });

  test('is found behind a text that names the end of an object', async () => {
    const pdf = (await attachedAs(['factur-x.xml'], false)).toString('latin1');
    const behind = changed(pdf, '/Type /Catalog', '/Type /Catalog /Extra (endobj)');
    expect(behind.indexOf('(endobj)')).toBeLessThan(behind.indexOf('/Names'));
    expect((await readOriginal(latin1(behind))).values?.gross_cents).toBe(19600);
    const inStream = changed(pdf, '/Type /EmbeddedFile', '/Type /EmbeddedFile /Extra (>> stream\n endobj)');
    expect((await readOriginal(latin1(inStream))).values?.gross_cents).toBe(19600);
  });

  test('is found under a file name in each encoding a PDF allows', async () => {
    const pdf = (await attachedAs(['factur-x.xml'], false)).toString('latin1');
    const utf16 = Buffer.from('\ufefffactur-x.xml', 'utf16le').swap16().toString('latin1');
    const utf8 = Buffer.from('\ufefffactur-x.xml').toString('latin1');
    for (const name of [utf16, utf8, 'factur\\055x.xml']) {
      const named = pdf.replace(/\(factur-x\.xml\)|<FEFF[\dA-F]+>/gi, () => `(${name})`);
      expect(named).not.toContain('(factur-x.xml)');
      expect((await readOriginal(latin1(named))).values?.gross_cents).toBe(19600);
    }
  });

  test('leaves no number of the file in the log', async () => {
    const pdf = (await attachedAs(['factur-x.xml'], false)).toString('latin1');
    const printed = (['log', 'warn', 'error'] as const).map((level) =>
      spyOn(console, level).mockImplementation(() => {}),
    );
    try {
      for (const number of ['9007199254740992', '20261223001234567', '20261223001234567.5']) {
        for (const entry of [number, `%<\n${number}`, `[<00> ${number} <00>]`]) {
          const file = changed(pdf, '/Type /Catalog', `/Type /Catalog /InvoiceNumber ${entry}`);
          expect((await readOriginal(latin1(file))).values?.gross_cents).toBe(19600);
        }
        // A comment that opens a string around the number, closed by the end of the dictionary.
        await readOriginal(
          latin1(`%PDF-1.7\n1 0 obj\n<< /N %<\n${number}>>\nendobj\ntrailer\n<< /Root 1 0 R >>`),
        );
      }
      for (const spy of printed) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of printed) spy.mockRestore();
    }
  });

  test('is missing in a plain PDF and in one with another attachment', async () => {
    expect(await readOriginal(await pdfCarrying(null))).toEqual(refusedAs('no_structured_data'));
    expect(await readOriginal(await attachedAs(['lieferschein.xml']))).toEqual(
      refusedAs('no_structured_data'),
    );
  });

  test('two invoices in one PDF are named instead of picking one', async () => {
    expect(await readOriginal(await attachedAs(['factur-x.xml', 'xrechnung.xml']))).toEqual(
      refusedAs('several_embedded_invoices'),
    );
  });

  test('a cut, encrypted or damaged PDF is unreadable, never a plain one', async () => {
    const pdf = (await attachedAs(['factur-x.xml'], false)).toString('latin1');
    const broken = [
      pdf.slice(0, pdf.length / 4),
      changed(pdf, '/Root ', '/Encrypt 9 0 R /Root '),
      changed(pdf, '/Filter /FlateDecode', '/Filter /LZWDecode'),
      changed(pdf, '/EmbeddedFiles', '/EmbeddedFiles 999 0 R /Other'),
      '%PDF-1.7\nHeizkörperventil',
    ];
    for (const file of broken) expect(await readOriginal(latin1(file))).toEqual(refusedAs('pdf_unreadable'));
  });

  const packed = (dictionary: string, unpackedBytes: number): Buffer => {
    const data = deflateSync(Buffer.alloc(unpackedBytes));
    return Buffer.concat([
      latin1(`<< ${dictionary} /Filter /FlateDecode /Length ${data.length} >>\nstream\n`),
      data,
      latin1('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'),
    ]);
  };
  const catalog =
    '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Names << /EmbeddedFiles << /Names [(factur-x.xml) 2 0 R] >> >> >>\nendobj\n' +
    '2 0 obj\n<< /Type /Filespec /F (factur-x.xml) /EF << /F 3 0 R >> >>\nendobj\n';

  test('a small PDF whose XML unpacks past the cap is refused', async () => {
    const bomb = Buffer.concat([
      latin1(`${catalog}3 0 obj\n`),
      packed('/Type /EmbeddedFile', 21 * 1024 * 1024),
    ]);
    expect(bomb.byteLength).toBeLessThan(50_000);
    expect(await readOriginal(bomb)).toEqual(refusedAs('too_large'));
  });

  test('a small PDF whose object stream unpacks past the cap is refused', async () => {
    const stream = packed('/Type /ObjStm /N 1 /First 4', 51 * 1024 * 1024);
    const bomb = Buffer.concat([latin1(`${catalog}4 0 obj\n`), stream]);
    expect(bomb.byteLength).toBeLessThan(100_000);
    expect(await readOriginal(bomb)).toEqual(refusedAs('pdf_unreadable'));
  });

  test('a PDF past its own size with too many objects or with a very long one is refused', async () => {
    const pdf = await attachedAs(['factur-x.xml'], false);
    const filled = (bytes: number) => Buffer.concat([pdf, Buffer.alloc(bytes - pdf.byteLength, ' ')]);
    const cap = 20 * 1024 * 1024;
    expect((await readOriginal(filled(cap))).values?.gross_cents).toBe(19600);
    expect(await readOriginal(filled(cap + 1))).toEqual(refusedAs('too_large'));
    const headers = (count: number) => Buffer.concat([pdf, latin1('\n900 0 obj'.repeat(count))]);
    expect((await readOriginal(headers(99_000))).values?.gross_cents).toBe(19600);
    expect(await readOriginal(headers(100_001))).toEqual(refusedAs('pdf_unreadable'));
    const long = changed(
      pdf.toString('latin1'),
      '/Type /Catalog',
      `/Type /Catalog /X (${'a'.repeat(16_384)})`,
    );
    expect(await readOriginal(latin1(long))).toEqual(refusedAs('pdf_unreadable'));
  });

  test('an updated PDF gives its latest invoice, however either revision is packed', async () => {
    const plain = (number: number, dictionary: string) => latin1(`${number} 0 obj\n${dictionary}\nendobj\n`);
    const stream = (number: number, dictionary: string, data: Buffer) =>
      Buffer.concat([
        latin1(`${number} 0 obj\n<< ${dictionary} /Length ${data.length} >>\nstream\n`),
        data,
        latin1('\nendstream\nendobj\n'),
      ]);
    // The file specification is object 4; each revision points it to another invoice.
    const specification = (file: number) =>
      `<< /Type /Filespec /F (factur-x.xml) /EF << /F ${file} 0 R >> >>`;
    const revision = (isPacked: boolean, file: number, invoice: string) => [
      stream(file, '/Type /EmbeddedFile', Buffer.from(changed(xml, 'R 2001', invoice))),
      isPacked
        ? stream(
            file + 1,
            '/Type /ObjStm /Filter /FlateDecode /First 4 /N 1',
            deflateSync(latin1(`4 0 ${specification(file)}`)),
          )
        : plain(4, specification(file)),
    ];
    for (const [first, second] of [
      [true, true],
      [false, true],
      [true, false],
      [false, false],
    ] as const) {
      const pdf = Buffer.concat([
        latin1('%PDF-1.7\n'),
        plain(1, '<< /Type /Catalog /Names << /EmbeddedFiles << /Names [(factur-x.xml) 4 0 R] >> >> >>'),
        ...revision(first, 10, 'ALT'),
        ...revision(second, 20, 'NEU'),
        latin1('trailer\n<< /Root 1 0 R >>\n%%EOF\n'),
      ]);
      expect((await readOriginal(pdf)).values?.invoice_number).toBe('NEU');
    }
  });

  test('a list of files that refers to itself ends', async () => {
    const loop =
      '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Names << /EmbeddedFiles 2 0 R >> >>\nendobj\n' +
      '2 0 obj\n<< /Kids [2 0 R 2 0 R] >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n';
    expect(await readOriginal(latin1(loop))).toEqual(refusedAs('pdf_unreadable'));
  });
});
