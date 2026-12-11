import { describe, expect, test } from 'bun:test';
import { standInBasketRequest } from '@/lib/testing/ids-stand-in';
import { declaresOversizedBody, readHookBody } from './hook-body';

// The body of a shop's basket post (werk-flow/werkflow-planning#736, design
// section 3, steps 4 and 5): counted to 2 MiB, multipart or urlencoded, the
// field `warenkorb` or the only field that starts with `<`, decoded by the XML
// declaration's encoding.

// The design's cap on a basket post's body: 2 MiB.
const HOOK_BODY_LIMIT = 2 * 1024 * 1024;

const HOOK = 'https://app.example.test/api/ids/warenkorb/token';
const XML = '<?xml version="1.0"?><Warenkorb/>';

function post(body: BodyInit, contentType: string, headers: Record<string, string> = {}): Request {
  return new Request(HOOK, { method: 'POST', headers: { 'content-type': contentType, ...headers }, body });
}

/** A body the server receives in chunks with no declared length. */
function streamed(bytes: Uint8Array, chunk = 64 * 1024): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.subarray(offset, offset + chunk));
      offset += chunk;
    },
  });
}

describe('A basket post body', () => {
  test('reads the field warenkorb of a multipart form', async () => {
    const body = await readHookBody(standInBasketRequest(HOOK, 'three-lines'));
    expect(body.ok && body.xml.includes('<ArtNo>NR-1001</ArtNo>')).toBe(true);
  });

  test('reads a boundary-like text inside a value as content, and an unquoted field name', async () => {
    const xml = '<Warenkorb><Kurztext>Rohr --example 15 mm</Kurztext></Warenkorb>';
    const form = (disposition: string) =>
      post(
        `--example\r\nContent-Disposition: form-data; ${disposition}\r\n\r\n${xml}\r\n--example--\r\n`,
        'multipart/form-data; boundary=example',
      );
    expect(await readHookBody(form('name="warenkorb"'))).toEqual({ ok: true, xml });
    expect(await readHookBody(form('name=warenkorb'))).toEqual({ ok: true, xml });
  });

  test('reads an urlencoded form, or the only field that starts with <', async () => {
    const named = await readHookBody(
      post(`version=2.5&warenkorb=${encodeURIComponent(XML)}`, 'application/x-www-form-urlencoded'),
    );
    expect(named).toEqual({ ok: true, xml: XML });
    const unnamed = await readHookBody(
      post(
        `version=2.5&basket=+${encodeURIComponent(XML)}`,
        'application/x-www-form-urlencoded; charset=UTF-8',
      ),
    );
    expect(unnamed).toEqual({ ok: true, xml: ` ${XML}` });
  });

  test('decodes by the declared encoding: ISO-8859-1 umlauts and UTF-8 with a byte order mark', async () => {
    const latin = await readHookBody(standInBasketRequest(HOOK, 'latin1'));
    expect(latin.ok && latin.xml.includes('Kugelhahn ¾" Größe')).toBe(true);
    const withBom = await readHookBody(
      post(
        `warenkorb=%EF%BB%BF${encodeURIComponent('<Warenkorb>Größe</Warenkorb>')}`,
        'application/x-www-form-urlencoded',
      ),
    );
    expect(withBom).toEqual({ ok: true, xml: '<Warenkorb>Größe</Warenkorb>' });
  });

  test('reads the encoding of a long XML declaration', async () => {
    const xml = `<?xml version="1.0"${' '.repeat(300)}encoding="ISO-8859-1"?><Warenkorb>Größe</Warenkorb>`;
    const latin1 = Uint8Array.from(xml, (character) => character.charCodeAt(0));
    const percent = Array.from(latin1, (byte) => `%${byte.toString(16).padStart(2, '0')}`).join('');
    expect(await readHookBody(post(`warenkorb=${percent}`, 'application/x-www-form-urlencoded'))).toEqual({
      ok: true,
      xml,
    });
  });

  test('refuses another encoding, invalid UTF-8 and UTF-16', async () => {
    const form = (value: string) => post(`warenkorb=${value}`, 'application/x-www-form-urlencoded');
    const unreadable: { ok: false; reason: 'unreadable' } = { ok: false, reason: 'unreadable' };
    expect(
      await readHookBody(form(encodeURIComponent('<?xml version="1.0" encoding="Shift_JIS"?><Warenkorb/>'))),
    ).toEqual(unreadable);
    expect(await readHookBody(form('%3CWarenkorb%3E%C3%28%3C%2FWarenkorb%3E'))).toEqual(unreadable);
    expect(await readHookBody(form('%FF%FE%3C%00'))).toEqual(unreadable);
  });

  test('refuses a body with no basket field, two candidates, or another content type', async () => {
    const unreadable: { ok: false; reason: 'unreadable' } = { ok: false, reason: 'unreadable' };
    expect(await readHookBody(standInBasketRequest(HOOK, 'no-warenkorb-field'))).toEqual(unreadable);
    expect(
      await readHookBody(
        post(
          `a=${encodeURIComponent(XML)}&b=${encodeURIComponent(XML)}`,
          'application/x-www-form-urlencoded',
        ),
      ),
    ).toEqual(unreadable);
    expect(await readHookBody(post(XML, 'text/xml'))).toEqual(unreadable);
    expect(await readHookBody(post(JSON.stringify({ warenkorb: XML }), 'application/json'))).toEqual(
      unreadable,
    );
    expect(await readHookBody(post('warenkorb=%ZZ', 'application/x-www-form-urlencoded'))).toEqual(
      unreadable,
    );
    expect(await readHookBody(post('--x\r\nno headers', 'multipart/form-data; boundary=x'))).toEqual(
      unreadable,
    );
  });

  test('stops reading past 2 MiB, also without a declared length', async () => {
    expect(await readHookBody(standInBasketRequest(HOOK, 'too-large'))).toEqual({
      ok: false,
      reason: 'too_large',
    });
    const bytes = new Uint8Array(HOOK_BODY_LIMIT + 1).fill(0x61);
    const chunked = new Request(HOOK, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: streamed(bytes),
    });
    expect(chunked.headers.get('content-length')).toBeNull();
    expect(await readHookBody(chunked)).toEqual({ ok: false, reason: 'too_large' });
  });

  test('refuses a declared length over 2 MiB before reading', () => {
    expect(declaresOversizedBody(new Headers({ 'content-length': String(HOOK_BODY_LIMIT + 1) }))).toBe(true);
    expect(declaresOversizedBody(new Headers({ 'content-length': String(HOOK_BODY_LIMIT) }))).toBe(false);
    expect(declaresOversizedBody(new Headers())).toBe(false);
  });
});
