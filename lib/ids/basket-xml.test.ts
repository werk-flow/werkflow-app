import { describe, expect, test } from 'bun:test';
import { standInBasketRequest, type StandInScenario } from '@/lib/testing/ids-stand-in';
import { readBasketXml } from './basket-xml';
import { readHookBody } from './hook-body';

// The basket reader (werk-flow/werkflow-planning#736, design section 3, steps 6
// and 7): strict XML without any DTD, elements by local name, only the kept
// fields, and a fixed code for every refusal.

// The design's cap on lines per basket.
const MAX_BASKET_LINES = 500;

const HOOK = 'https://app.example.test/api/ids/warenkorb/token';

async function scenarioXml(scenario: StandInScenario): Promise<string> {
  const body = await readHookBody(standInBasketRequest(HOOK, scenario));
  if (!body.ok) throw new Error(`the stand-in's ${scenario} basket was not readable: ${body.reason}`);
  return body.xml;
}

const item = (inner: string) => `<OrderItem>${inner}</OrderItem>`;
const LINE = '<ArtNo>NR-1</ArtNo><Qty>1</Qty><QU>PCE</QU>';
const basket = (items: string, info = '') =>
  `<?xml version="1.0"?><Warenkorb><WarenkorbInfo><RueckgabeKZ>Warenkorbrückgabe</RueckgabeKZ></WarenkorbInfo><Order>${info}${items}</Order></Warenkorb>`;
const refusal = (xml: string) => {
  const read = readBasketXml(xml);
  return read.ok ? 'read' : read.refusal;
};

describe('A received basket', () => {
  test('keeps the lines and the order facts the office reviews', async () => {
    const read = readBasketXml(await scenarioXml('three-lines'));
    if (!read.ok) throw new Error(`the basket was refused: ${read.refusal}`);
    expect(read.basket.returnKind).toBe('warenkorb');
    expect(read.basket.returnFlagMissing).toBe(false);
    expect(read.basket.header).toEqual({
      supplierOrderNumber: 'AB-77001',
      kommission: 'Baustelle Lindenweg',
      deliveryDate: null,
      deliveryWeek: null,
      deliveryYear: null,
      modeOfShipment: 'Lieferung',
      driverNote: 'Bitte an der Rampe abladen',
    });
    expect(read.basket.lines).toHaveLength(3);
    expect(read.basket.lines[0]).toEqual({
      kind: 'normal',
      articleNumber: 'NR-1001',
      gtin: null,
      quantity: '10',
      unitCode: 'MTR',
      shortText: 'Kupferrohr 15 mm',
      offerPrice: null,
      netPrice: '42.70',
      priceBasis: '1',
      vatPercent: '19',
      surchargePercent: null,
      technicalClarification: false,
      notice: null,
      errorCode: null,
      errorText: null,
      hasRawMaterialSurcharge: false,
      miscellaneous: false,
    });
  });

  test('drops addresses, contacts, long texts and reference numbers at the parser', async () => {
    const read = readBasketXml(await scenarioXml('three-lines'));
    if (!read.ok) throw new Error(`the basket was refused: ${read.refusal}`);
    const kept = JSON.stringify(read.basket);
    for (const dropped of [
      'Sonnenberg',
      'Musterstraße',
      'Musterstadt',
      'Musterfrau',
      '0123 456789',
      'einkauf@',
      '40711',
      'Ausführliche',
      'S-1',
      'A-4711',
      'EUR',
    ]) {
      expect(kept, dropped).not.toContain(dropped);
    }
  });

  test('is ordered only when the shop says so, and a missing flag is marked', async () => {
    const ordered = readBasketXml(await scenarioXml('ordered'));
    const missing = readBasketXml(await scenarioXml('flag-missing'));
    const unknown = readBasketXml(basket(item(LINE)).replace('Warenkorbrückgabe', 'Bestellung erledigt'));
    expect(ordered.ok && [ordered.basket.returnKind, ordered.basket.returnFlagMissing]).toEqual([
      'bestellt',
      false,
    ]);
    expect(missing.ok && [missing.basket.returnKind, missing.basket.returnFlagMissing]).toEqual([
      'warenkorb',
      true,
    ]);
    expect(unknown.ok && [unknown.basket.returnKind, unknown.basket.returnFlagMissing]).toEqual([
      'warenkorb',
      true,
    ]);
  });

  test('reads an ISO-8859-1 document, exponent decimals, an error line and an unknown unit as sent', async () => {
    const latin = readBasketXml(await scenarioXml('latin1'));
    expect(latin.ok && latin.basket.lines[0]?.shortText).toBe('Kugelhahn ¾" Größe');
    const exponent = readBasketXml(await scenarioXml('exponent-decimals'));
    expect(exponent.ok && [exponent.basket.lines[0]?.quantity, exponent.basket.lines[0]?.netPrice]).toEqual([
      '.25E+2',
      '4.27E0',
    ]);
    const error = readBasketXml(await scenarioXml('error-line'));
    expect(error.ok && [error.basket.lines[0]?.errorCode, error.basket.lines[0]?.errorText]).toEqual([
      '1',
      'Artikel nicht gefunden',
    ]);
    const unit = readBasketXml(await scenarioXml('unmapped-unit'));
    expect(unit.ok && unit.basket.lines[0]?.unitCode).toBe('DZN');
    const perBasis = readBasketXml(await scenarioXml('net-price-per-basis'));
    expect(perBasis.ok && [perBasis.basket.lines[0]?.netPrice, perBasis.basket.lines[0]?.priceBasis]).toEqual(
      ['522.00', '1000'],
    );
    const empty = readBasketXml(await scenarioXml('empty'));
    expect(empty.ok && empty.basket.lines).toEqual([]);
  });

  test('matches elements by local name and reads CDATA, flags and raw-material data', () => {
    const read = readBasketXml(
      '<i:Warenkorb xmlns:i="urn:ids"><i:Order>' +
        item(
          `${LINE}<i:Kurztext><![CDATA[Rohr <15>]]> &amp; Bogen</i:Kurztext><TechnClarification>Yes</TechnClarification><Divers>true</Divers><Rohstoffanteil><Rohstoff>CU</Rohstoff></Rohstoffanteil><Unbekannt>x</Unbekannt>`,
        ) +
        '</i:Order></i:Warenkorb>',
    );
    if (!read.ok) throw new Error(`the basket was refused: ${read.refusal}`);
    expect(read.basket.lines[0]).toMatchObject({
      shortText: 'Rohr <15> & Bogen',
      technicalClarification: true,
      miscellaneous: true,
      hasRawMaterialSurcharge: true,
    });
  });

  test('cuts a short text to 500 characters, never inside a character', () => {
    const read = readBasketXml(basket(item(`${LINE}<Kurztext>${'a'.repeat(700)}</Kurztext>`)));
    expect(read.ok && read.basket.lines[0]?.shortText?.length).toBe(500);
    const emoji = readBasketXml(basket(item(`${LINE}<Kurztext>${'a'.repeat(499)}😀</Kurztext>`)));
    expect(emoji.ok && emoji.basket.lines[0]?.shortText).toBe('a'.repeat(499));
  });

  test('reads a delivery date with or without the time zone xs:date allows', () => {
    for (const date of ['2026-12-08', '2026-12-08Z', '2026-12-08+01:00', '2028-02-29', '2026-12-08-14:00']) {
      const read = readBasketXml(
        basket(item(LINE), `<OrderInfo><DeliveryDate>${date}</DeliveryDate></OrderInfo>`),
      );
      expect(read.ok && read.basket.header.deliveryDate, date).toBe(date);
    }
    for (const date of ['08.12.2026', '2026-02-31', '2027-02-29', '2026-12-08+99:99', '2026-12-08+14:30']) {
      expect(
        refusal(basket(item(LINE), `<OrderInfo><DeliveryDate>${date}</DeliveryDate></OrderInfo>`)),
        date,
      ).toBe('invalid_line');
    }
  });

  test('ignores an element named like an object property, in a line and in the order facts', () => {
    const read = readBasketXml(
      basket(
        item(`${LINE}<constructor>x</constructor><toString>y</toString>`),
        '<OrderInfo><constructor>x</constructor><__proto__>y</__proto__></OrderInfo>',
      ),
    );
    expect(read.ok && read.basket.lines[0]?.articleNumber).toBe('NR-1');
  });

  test('keeps the inner spaces of an article number, which the catalog matches exactly', () => {
    const read = readBasketXml(
      basket(
        item('<ArtNo> AB  42 </ArtNo><Qty>1</Qty><QU>PCE</QU>') +
          item('<ArtNo>AB 42</ArtNo><Qty>1</Qty><QU>PCE</QU>'),
      ),
    );
    expect(read.ok && read.basket.lines.map((line) => line.articleNumber)).toEqual(['AB  42', 'AB 42']);
  });

  test('reads the integer forms xs:integer allows as the plain number', () => {
    const read = readBasketXml(
      basket(
        item(`${LINE}<Fehlercode>+01</Fehlercode>`),
        '<OrderInfo><DeliveryWeek>+04</DeliveryWeek><DeliveryYear>+2027</DeliveryYear></OrderInfo>',
      ),
    );
    expect(read.ok && [read.basket.header.deliveryWeek, read.basket.header.deliveryYear]).toEqual([
      '4',
      '2027',
    ]);
    expect(read.ok && read.basket.lines[0]?.errorCode).toBe('1');
  });

  test('keeps only the text of a field itself, never an element nested in it', () => {
    const read = readBasketXml(
      basket(item(`${LINE}<Kurztext>Rohr<Langtext>Ausführlich</Langtext> 15 mm</Kurztext>`)),
    );
    expect(read.ok && read.basket.lines[0]?.shortText).toBe('Rohr 15 mm');
  });
});

describe('A refused basket', () => {
  test('refuses any DTD or entity declaration before parsing', async () => {
    expect(refusal(await scenarioXml('external-entity'))).toBe('dtd');
    expect(refusal(await scenarioXml('entity-bomb'))).toBe('dtd');
    expect(refusal('<!doctype Warenkorb><Warenkorb/>')).toBe('dtd');
    expect(refusal('<Warenkorb><!-- x --><!ENTITY a "b"></Warenkorb>')).toBe('dtd');
  });

  test('refuses an undefined entity and broken XML', () => {
    expect(refusal(basket(item(`${LINE}<Kurztext>&secret;</Kurztext>`)))).toBe('malformed');
    expect(refusal('<Warenkorb><Order>')).toBe('malformed');
    expect(refusal('')).toBe('malformed');
  });

  test('refuses a document that is no basket', () => {
    expect(refusal('<Bestellung><Order/></Bestellung>')).toBe('not_a_basket');
    expect(refusal('<Warenkorb><WarenkorbInfo/></Warenkorb>')).toBe('not_a_basket');
    expect(refusal('<Warenkorb><Order/><Order/></Warenkorb>')).toBe('malformed');
  });

  test('caps the nesting depth at 32', () => {
    const nested = (depth: number) => `${'<x>'.repeat(depth)}${'</x>'.repeat(depth)}`;
    expect(refusal(`<Warenkorb><Order>${nested(30)}</Order></Warenkorb>`)).toBe('read');
    expect(refusal(`<Warenkorb><Order>${nested(31)}</Order></Warenkorb>`)).toBe('too_deep');
  });

  test(`takes ${MAX_BASKET_LINES} lines and refuses one more`, async () => {
    expect(refusal(basket(item(LINE).repeat(MAX_BASKET_LINES)))).toBe('read');
    expect(refusal(await scenarioXml('too-many-lines'))).toBe('too_many_lines');
  });

  test('refuses a line without its required fields, with a field twice or with a value out of range', () => {
    expect(refusal(basket(item('<Qty>1</Qty><QU>PCE</QU>')))).toBe('invalid_line');
    expect(refusal(basket(item('<ArtNo>NR-1</ArtNo><QU>PCE</QU>')))).toBe('invalid_line');
    expect(refusal(basket(item(`${LINE}<Qty>2</Qty>`)))).toBe('invalid_line');
    for (const bad of ['<Qty>0</Qty>', '<Qty>-1</Qty>', '<Qty>1,5</Qty>', '<Qty>1e40</Qty>']) {
      expect(refusal(basket(item(`<ArtNo>NR-1</ArtNo>${bad}<QU>PCE</QU>`))), bad).toBe('invalid_line');
    }
    expect(refusal(basket(item(`${LINE}<NetPrice>-1</NetPrice>`)))).toBe('invalid_line');
    expect(refusal(basket(item(`${LINE}<VAT>101</VAT>`)))).toBe('invalid_line');
    expect(refusal(basket(item(`${LINE}<Fehlercode>E1</Fehlercode>`)))).toBe('invalid_line');
    expect(refusal(basket(item(`<ArtNo>${'9'.repeat(101)}</ArtNo><Qty>1</Qty><QU>PCE</QU>`)))).toBe(
      'invalid_line',
    );
    expect(refusal(basket(item(LINE), '<OrderInfo><DeliveryWeek>54</DeliveryWeek></OrderInfo>'))).toBe(
      'invalid_line',
    );
    for (const bad of [
      '<DeliveryWeek>+54</DeliveryWeek>',
      '<DeliveryWeek>0</DeliveryWeek>',
      '<DeliveryYear>27</DeliveryYear>',
      '<DeliveryYear>-123</DeliveryYear>',
    ]) {
      expect(refusal(basket(item(LINE), `<OrderInfo>${bad}</OrderInfo>`)), bad).toBe('invalid_line');
    }
  });
});
