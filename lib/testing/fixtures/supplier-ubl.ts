// A made-up UBL document as a wholesaler's software writes it: two VAT rates, a document allowance
// and a charge. Companies, numbers and prices are invented.

const NAMESPACES =
  'xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"';

const eur = (name: string, value: string): string => `<cbc:${name} currencyID="EUR">${value}</cbc:${name}>`;

const taxRow = (net: string, tax: string, rate: string): string =>
  `<cac:TaxSubtotal>${eur('TaxableAmount', net)}${eur('TaxAmount', tax)}<cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${rate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`;

const registration = (id: string, scheme: string): string =>
  `<cac:PartyTaxScheme><cbc:CompanyID>${id}</cbc:CompanyID><cac:TaxScheme><cbc:ID>${scheme}</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`;

const adjustment = (isCharge: boolean, amount: string): string =>
  `<cac:AllowanceCharge><cbc:ChargeIndicator>${isCharge}</cbc:ChargeIndicator>${eur('Amount', amount)}</cac:AllowanceCharge>`;

export function ublDocument(kind: 'Invoice' | 'CreditNote'): string {
  const quantity = kind === 'Invoice' ? 'InvoicedQuantity' : 'CreditedQuantity';
  const line = (id: string, content: string) =>
    `<cac:${kind}Line><cbc:ID>${id}</cbc:ID>${content}</cac:${kind}Line>`;
  const dueDate = '<cbc:DueDate>2026-04-01</cbc:DueDate>';
  return `<?xml version="1.0" encoding="UTF-8"?>
<${kind} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${kind}-2" ${NAMESPACES}>
<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
<cbc:ID>R 2001</cbc:ID><cbc:IssueDate>2026-03-02</cbc:IssueDate>${kind === 'Invoice' ? dueDate : ''}
<cbc:${kind}TypeCode>${kind === 'Invoice' ? '380' : '381'}</cbc:${kind}TypeCode>
<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
<cac:InvoicePeriod><cbc:StartDate>2026-02-01</cbc:StartDate><cbc:EndDate>2026-02-28</cbc:EndDate></cac:InvoicePeriod>
<cac:OrderReference><cbc:ID>B-77</cbc:ID></cac:OrderReference>
<cac:AccountingSupplierParty><cac:Party>${registration('DE111111111', 'VAT')}${registration('11/111/11111', 'FC')}
<cac:PartyLegalEntity><cbc:RegistrationName>Rohrhandel Müller &amp; Söhne GmbH</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
${adjustment(false, '10.00')}${adjustment(true, '5.00')}
<cac:TaxTotal>${eur('TaxAmount', '26.25')}${taxRow('119.75', '22.75', '19')}${taxRow('50.00', '3.50', '7.0')}</cac:TaxTotal>
<cac:LegalMonetaryTotal>${eur('LineExtensionAmount', '174.75')}${eur('TaxExclusiveAmount', '169.75')}${eur('TaxInclusiveAmount', '196.00')}${eur('AllowanceTotalAmount', '10.00')}${eur('ChargeTotalAmount', '5.00')}${eur('PayableAmount', '196.00')}</cac:LegalMonetaryTotal>
${line('1', `<cbc:${quantity} unitCode="MTR">250.5</cbc:${quantity}>${eur('LineExtensionAmount', '124.75')}<cac:OrderLineReference><cbc:LineID>1</cbc:LineID><cac:OrderReference><cbc:ID>B-77</cbc:ID></cac:OrderReference></cac:OrderLineReference><cac:Item><cbc:Description>DN 20</cbc:Description><cbc:Name>Kupferrohr</cbc:Name><cac:SellersItemIdentification><cbc:ID>4711</cbc:ID></cac:SellersItemIdentification><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item><cac:Price>${eur('PriceAmount', '49.80039920')}<cbc:BaseQuantity unitCode="MTR">100</cbc:BaseQuantity></cac:Price>`)}
${line('2', `<cbc:${quantity} unitCode="H87">1</cbc:${quantity}>${eur('LineExtensionAmount', '50.00')}<cac:Item><cbc:Name>Fachbuch</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>7</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item><cac:Price>${eur('PriceAmount', '50.00')}</cac:Price>`)}
</${kind}>`;
}
