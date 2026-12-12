// The stand-in wholesaler shop's basket return (werk-flow/werkflow-planning#736,
// design section 5): the post a shop sends to WerkFlow's return address. Every
// name is made up („Großhandel Nordrohr“, „Haustechnik Sonnenberg GmbH“), and
// each fixture basket is written by hand from our own reading of ITEK's public
// IDS 2.5 description. No real shop, login or basket is used anywhere.
//
// The shop itself (startIdsStandIn) answers the opening post: `LI` names the
// login fields it asks for, `SV` the versions it runs, and `WKE` renders a
// made-up shop page that lists which login fields arrived, by name only, and
// offers „Warenkorb zurückgeben“ and „Bestellen und zurückgeben“, each a form
// posting a fixture basket to the received return address. The posted user name
// picks the scenario (`szenario-<name>`). The `LI` and `SV` answers are our own
// minimal XML: nothing in WerkFlow reads them; a wholesaler's `LI` answer is
// recorded as data when it joins the known list.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

export type StandInScenario =
  | 'three-lines'
  | 'ordered'
  | 'flag-missing'
  | 'empty'
  | 'latin1'
  | 'exponent-decimals'
  | 'net-price-per-basis'
  | 'unmapped-unit'
  | 'error-line'
  | 'external-entity'
  | 'entity-bomb'
  | 'too-many-lines'
  | 'too-large'
  | 'no-warenkorb-field';

type StandInLine = {
  artNo: string;
  qty: string;
  qu: string;
  kurztext: string;
  netPrice?: string;
  priceBasis?: string;
  extra?: string;
};

const RETURN_ONLY = 'Warenkorbrückgabe';
const RETURN_AND_ORDER = 'Warenkorbrückgabe mit Bestellung';

const THREE_LINES: readonly StandInLine[] = [
  {
    artNo: 'NR-1001',
    qty: '10',
    qu: 'MTR',
    kurztext: 'Kupferrohr 15 mm',
    netPrice: '42.70',
    priceBasis: '1',
  },
  {
    artNo: 'NR-2002',
    qty: '4',
    qu: 'PCE',
    kurztext: 'Pressfitting Bogen 15 mm',
    netPrice: '11.96',
    priceBasis: '1',
  },
  {
    artNo: 'NR-9999',
    qty: '1',
    qu: 'SET',
    kurztext: 'Montageset Waschtisch',
    netPrice: '18.50',
    priceBasis: '1',
  },
];

function lineXml(line: StandInLine, position: number): string {
  return [
    '<OrderItem>',
    '<ItemChara>normal</ItemChara>',
    `<RefItems><Customer>${position}</Customer><Supplier>S-${position}</Supplier></RefItems>`,
    `<ArtNo>${line.artNo}</ArtNo>`,
    `<Qty>${line.qty}</Qty>`,
    `<QU>${line.qu}</QU>`,
    `<Kurztext>${line.kurztext}</Kurztext>`,
    '<Langtext>Ausführliche Beschreibung des Großhändlers</Langtext>',
    line.netPrice === undefined ? '' : `<NetPrice>${line.netPrice}</NetPrice>`,
    line.priceBasis === undefined ? '' : `<PriceBasis>${line.priceBasis}</PriceBasis>`,
    '<VAT>19</VAT>',
    line.extra ?? '',
    '</OrderItem>',
  ].join('');
}

/** A basket document with the given return flag (none when null) and lines. */
function basketXml(returnFlag: string | null, lines: readonly StandInLine[], encoding = 'UTF-8'): string {
  return [
    `<?xml version="1.0" encoding="${encoding}"?>`,
    '<Warenkorb xmlns="http://www.itek.de/Shop-Anbindung/Warenkorb/">',
    '<WarenkorbInfo><Date>2027-01-12</Date><Time>09:30:00</Time>',
    returnFlag === null ? '' : `<RueckgabeKZ>${returnFlag}</RueckgabeKZ>`,
    '<Version>2.5</Version></WarenkorbInfo>',
    '<Order><OrderInfo>',
    '<PartNo>A-4711</PartNo><OrderConfNo>AB-77001</OrderConfNo>',
    '<ModeOfShipment>Lieferung</ModeOfShipment><Cur>EUR</Cur>',
    '<ZusatzText>Bitte an der Rampe abladen</ZusatzText><Kommission>Baustelle Lindenweg</Kommission>',
    '</OrderInfo>',
    '<CustomerInfo><IDNo>40711</IDNo><Address><Name1>Haustechnik Sonnenberg GmbH</Name1>',
    '<Street>Musterstraße 1</Street><PCode>12345</PCode><City>Musterstadt</City>',
    '<Contact>Erika Musterfrau</Contact><Phone>0123 456789</Phone><Email>einkauf@sonnenberg.example</Email>',
    '</Address></CustomerInfo>',
    ...lines.map(lineXml),
    '</Order>',
    '</Warenkorb>',
  ].join('');
}

const encoder = new TextEncoder();

/** ISO-8859-1 bytes of a text whose characters all lie in Latin-1. */
function latin1Bytes(text: string): Uint8Array {
  return Uint8Array.from(
    Array.from(text, (character) => {
      const code = character.charCodeAt(0);
      if (code > 0xff) throw new Error('not a Latin-1 text');
      return code;
    }),
  );
}

type SingleLineScenario = 'exponent-decimals' | 'net-price-per-basis' | 'unmapped-unit' | 'error-line';

// The one line of each scenario that differs from an ordinary basket only there.
const SINGLE_LINES: Record<SingleLineScenario, StandInLine> = {
  'exponent-decimals': {
    artNo: 'NR-1001',
    qty: '.25E+2',
    qu: 'MTR',
    kurztext: 'Kupferrohr 15 mm',
    netPrice: '4.27E0',
    priceBasis: '1E0',
  },
  'net-price-per-basis': {
    artNo: 'NR-4004',
    qty: '50',
    qu: 'MTR',
    kurztext: 'Mantelleitung 3x1,5',
    netPrice: '522.00',
    priceBasis: '1000',
  },
  'unmapped-unit': { artNo: 'NR-5005', qty: '2', qu: 'DZN', kurztext: 'Dichtungen 1/2"' },
  'error-line': {
    artNo: 'NR-0000',
    qty: '1',
    qu: 'PCE',
    kurztext: 'Unbekannter Artikel',
    extra: '<Fehlercode>1</Fehlercode><Fehlertext>Artikel nicht gefunden</Fehlertext>',
  },
};

/** The basket's form field bytes and field name for one scenario. */
function scenarioField(scenario: StandInScenario): { name: string; bytes: Uint8Array } {
  const field = (xml: string) => ({ name: 'warenkorb', bytes: encoder.encode(xml) });
  switch (scenario) {
    case 'three-lines':
      return field(basketXml(RETURN_ONLY, THREE_LINES));
    case 'ordered':
      return field(basketXml(RETURN_AND_ORDER, THREE_LINES));
    case 'flag-missing':
      return field(basketXml(null, THREE_LINES));
    case 'empty':
      return field(basketXml(RETURN_ONLY, []));
    case 'latin1':
      return {
        name: 'warenkorb',
        bytes: latin1Bytes(
          basketXml(
            RETURN_ONLY,
            [{ artNo: 'NR-3003', qty: '2', qu: 'PCE', kurztext: 'Kugelhahn ¾" Größe' }],
            'ISO-8859-1',
          ),
        ),
      };
    case 'external-entity':
      return field(
        '<?xml version="1.0"?><!DOCTYPE Warenkorb [<!ENTITY x SYSTEM "file:///etc/passwd">]><Warenkorb>&x;</Warenkorb>',
      );
    case 'entity-bomb':
      return field(
        '<?xml version="1.0"?><!DOCTYPE b [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]><Warenkorb>&b;</Warenkorb>',
      );
    case 'too-many-lines':
      return field(
        basketXml(
          RETURN_ONLY,
          Array.from({ length: 501 }, (_, index) => ({
            artNo: `NR-${index}`,
            qty: '1',
            qu: 'PCE',
            kurztext: 'Muffe',
          })),
        ),
      );
    case 'too-large':
      return field(
        basketXml(RETURN_ONLY, [
          { artNo: 'NR-6006', qty: '1', qu: 'PCE', kurztext: 'x'.repeat(3 * 1024 * 1024) },
        ]),
      );
    case 'no-warenkorb-field':
      return { name: 'cart', bytes: encoder.encode('kein Warenkorb') };
    case 'exponent-decimals':
    case 'net-price-per-basis':
    case 'unmapped-unit':
    case 'error-line':
      return field(basketXml(RETURN_ONLY, [SINGLE_LINES[scenario]]));
  }
}

const BOUNDARY = 'StandInNordrohrBoundary7f3a';

/** The multipart body of the shop's return form, with a second, ordinary field as shops send. */
function multipartBody(field: { name: string; bytes: Uint8Array }): Uint8Array<ArrayBuffer> {
  const head = encoder.encode(
    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="version"\r\n\r\n2.5\r\n` +
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${field.name}"\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${BOUNDARY}--\r\n`);
  const body = new Uint8Array(head.length + field.bytes.length + tail.length);
  body.set(head, 0);
  body.set(field.bytes, head.length);
  body.set(tail, head.length + field.bytes.length);
  return body;
}

/** The stand-in shop's post of one scenario's basket to a return address. */
export function standInBasketRequest(
  hookUrl: string,
  scenario: StandInScenario,
  headers: Readonly<Record<string, string>> = {},
): Request {
  return new Request(hookUrl, {
    method: 'POST',
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}`, ...headers },
    body: multipartBody(scenarioField(scenario)),
  });
}

const STAND_IN_LOGIN_FIELDS = ['kndnr', 'name_kunde', 'pw_kunde'] as const;

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

/** The scenario a user name picks; an unknown or Latin-1 one, which a page form cannot carry, takes three lines. */
function scenarioOf(userName: string | null): StandInScenario {
  const name = userName?.startsWith('szenario-') ? userName.slice('szenario-'.length) : '';
  const known: readonly StandInScenario[] = [
    'three-lines',
    'ordered',
    'flag-missing',
    'empty',
    'exponent-decimals',
    'net-price-per-basis',
    'unmapped-unit',
    'error-line',
    'external-entity',
    'entity-bomb',
    'too-many-lines',
    'no-warenkorb-field',
  ];
  return known.find((scenario) => scenario === name) ?? 'three-lines';
}

/** One button's form: the scenario's basket as a multipart post to the return address. */
function returnForm(hookUrl: string, scenario: StandInScenario, label: string): string {
  const field = scenarioField(scenario);
  return `<form method="post" enctype="multipart/form-data" accept-charset="UTF-8" action="${escapeText(hookUrl)}"><input type="hidden" name="version" value="2.5"><input type="hidden" name="${escapeText(field.name)}" value="${escapeText(new TextDecoder().decode(field.bytes))}"><button type="submit">${label}</button></form>`;
}

function shopPage(form: FormData): string {
  const arrived = STAND_IN_LOGIN_FIELDS.filter((name) => form.has(name));
  const hookUrl = String(form.get('hookurl') ?? '');
  const scenario = scenarioOf(
    typeof form.get('name_kunde') === 'string' ? String(form.get('name_kunde')) : null,
  );
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Großhandel Nordrohr (Stand-in)</title></head><body><h1>Großhandel Nordrohr</h1><p>Angekommene Anmeldefelder: <span id="login-fields">${arrived.join(', ') || 'keine'}</span></p>${returnForm(hookUrl, scenario, 'Warenkorb zurückgeben')}${returnForm(hookUrl, scenario === 'three-lines' ? 'ordered' : scenario, 'Bestellen und zurückgeben')}</body></html>`;
}

/** What one post to the stand-in shop carried: its action and the names of the login fields, never their values. */
type StandInVisit = { action: string | null; loginFields: string[]; hookUrl: string | null };

async function answerShopRequest(
  request: IncomingMessage,
  response: ServerResponse,
  visits: StandInVisit[],
): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  const form = await new Request('http://stand-in/', {
    method: 'POST',
    headers: { 'content-type': request.headers['content-type'] ?? '' },
    body: Buffer.concat(chunks),
  })
    .formData()
    .catch(() => new FormData());
  const action = typeof form.get('action') === 'string' ? String(form.get('action')) : null;
  visits.push({
    action,
    loginFields: STAND_IN_LOGIN_FIELDS.filter((name) => form.has(name)),
    hookUrl: typeof form.get('hookurl') === 'string' ? String(form.get('hookurl')) : null,
  });
  if (request.method !== 'POST') {
    response.writeHead(405, { Allow: 'POST' }).end();
    return;
  }
  if (action === 'LI' || action === 'SV') {
    const body =
      action === 'LI'
        ? `<LoginInfo>${STAND_IN_LOGIN_FIELDS.map((name) => `<Feld>${name}</Feld>`).join('')}</LoginInfo>`
        : '<Versionen><Version>2.5</Version></Versionen>';
    response.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    response.end(`<?xml version="1.0" encoding="UTF-8"?>${body}`);
    return;
  }
  if (action !== 'WKE') {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Unbekannte Aktion');
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(shopPage(form));
}

/** The local, made-up IDS shop on a random port; every post is recorded without login values. */
export async function startIdsStandIn(): Promise<{
  url: string;
  visits: StandInVisit[];
  close: () => Promise<void>;
}> {
  const visits: StandInVisit[] = [];
  const server = createServer((request, response) => void answerShopRequest(request, response, visits));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('IDS stand-in has no TCP address.');
  return {
    url: `http://127.0.0.1:${address.port}/ids`,
    visits,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
