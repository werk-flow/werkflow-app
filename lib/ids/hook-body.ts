import { Buffer } from 'node:buffer';

// The body of a shop's basket post (werk-flow/werkflow-planning#736, design
// section 3, steps 4 and 5). The shop posts a form „as in OCI“: multipart, as the
// IDS description asks, or urlencoded, as OCI-style shops send. The XML is the
// field `warenkorb`, or else the only field whose value starts with `<`. Its
// bytes are decoded by the encoding the XML declaration names: UTF-8 (also when
// none is named), ISO-8859-1 or windows-1252. Anything else is unreadable.

/** The largest body read; 500 lines with long texts fit well below it. */
const HOOK_BODY_LIMIT = 2 * 1024 * 1024;

export type HookBody = { ok: true; xml: string } | { ok: false; reason: 'too_large' | 'unreadable' };

const MAX_PARTS = 100;
const FIELD_NAME = 'warenkorb';
const CR = 0x0d;
const LF = 0x0a;
const LATIN1 = new TextDecoder('latin1');

/** Whether the declared length already passes the limit, so nothing needs to be read. */
export function declaresOversizedBody(headers: Headers): boolean {
  const declared = headers.get('content-length');
  if (declared === null || !/^\d+$/.test(declared.trim())) return false;
  return Number(declared.trim()) > HOOK_BODY_LIMIT;
}

/** Reads the body and returns the basket XML as text, never reading past the limit. */
export async function readHookBody(request: Request): Promise<HookBody> {
  const bytes = await readCappedBody(request.body, HOOK_BODY_LIMIT);
  if (bytes === 'too_large') return { ok: false, reason: 'too_large' };
  if (bytes === 'unreadable') return { ok: false, reason: 'unreadable' };
  const fields = readFormFields(bytes, request.headers.get('content-type'));
  const value = fields && pickBasketField(fields);
  const xml = value ? decodeXml(value) : null;
  return xml === null ? { ok: false, reason: 'unreadable' } : { ok: true, xml };
}

/**
 * A counting reader of a request body: it stops past `limit` bytes whether or
 * not the request declared a length, also for the shop opening's form post.
 */
export async function readCappedBody(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<Uint8Array<ArrayBuffer> | 'too_large' | 'unreadable'> {
  if (body === null) return 'unreadable';
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        // eslint-disable-next-line no-restricted-syntax -- releasing an over-limit body is best effort; the answer is too_large either way.
        await reader.cancel().catch(() => undefined);
        return 'too_large';
      }
      chunks.push(value);
    }
  } catch {
    return 'unreadable';
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

type FormField = { name: string; value: Uint8Array };

function readFormFields(bytes: Uint8Array, contentType: string | null): FormField[] | null {
  const [mediaType = '', ...parameters] = (contentType ?? '').split(';');
  const type = mediaType.trim().toLowerCase();
  if (type === 'application/x-www-form-urlencoded') return readUrlencoded(bytes);
  if (type !== 'multipart/form-data') return null;
  const boundary = parameters
    .map((parameter) => /^\s*boundary\s*=\s*(?:"([^"]{1,70})"|([^\s";]{1,70}))\s*$/i.exec(parameter))
    .find((match) => match !== null);
  const value = boundary?.[1] ?? boundary?.[2];
  return value ? readMultipart(bytes, value) : null;
}

function readUrlencoded(bytes: Uint8Array): FormField[] | null {
  const fields: FormField[] = [];
  const text = LATIN1.decode(bytes);
  for (const pair of text.split('&')) {
    if (pair === '') continue;
    if (fields.length >= MAX_PARTS) return null;
    const separator = pair.indexOf('=');
    const name = percentDecode(separator === -1 ? pair : pair.slice(0, separator));
    const value = percentDecode(separator === -1 ? '' : pair.slice(separator + 1));
    if (name === null || value === null) return null;
    fields.push({ name: LATIN1.decode(name), value });
  }
  return fields;
}

// Percent-decoding to bytes, `+` as a space; the XML's encoding decodes them later.
function percentDecode(text: string): Uint8Array | null {
  const out: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 0x2b) {
      out.push(0x20);
    } else if (code === 0x25) {
      const hex = text.slice(index + 1, index + 3);
      if (!/^[0-9A-Fa-f]{2}$/.test(hex)) return null;
      out.push(Number.parseInt(hex, 16));
      index += 2;
    } else {
      out.push(code);
    }
  }
  return Uint8Array.from(out);
}

// A delimiter is `--boundary` at the start of the body or of a line, followed by
// a line break, `--` or transport padding; the same text inside a value is content.
function indexOfDelimiter(bytes: Uint8Array, delimiter: Uint8Array, from: number): number {
  for (
    let index = indexOf(bytes, delimiter, from);
    index !== -1;
    index = indexOf(bytes, delimiter, index + 1)
  ) {
    const after = bytes[index + delimiter.length];
    const atLineStart = index === 0 || bytes[index - 1] === LF;
    if (atLineStart && (after === CR || after === LF || after === 0x2d || after === 0x20 || after === 0x09))
      return index;
  }
  return -1;
}

function readMultipart(bytes: Uint8Array, boundary: string): FormField[] | null {
  const delimiter = Uint8Array.from(Array.from(`--${boundary}`, (character) => character.charCodeAt(0)));
  let position = indexOfDelimiter(bytes, delimiter, 0);
  if (position === -1) return null;
  const fields: FormField[] = [];
  for (;;) {
    position += delimiter.length;
    if (bytes[position] === 0x2d && bytes[position + 1] === 0x2d) return fields;
    while (bytes[position] === 0x20 || bytes[position] === 0x09) position += 1;
    position = skipLineBreak(bytes, position);
    if (position === -1 || fields.length >= MAX_PARTS) return null;
    const headerEnd = indexOfBlankLine(bytes, position);
    if (headerEnd === null) return null;
    const headers = LATIN1.decode(bytes.subarray(position, headerEnd.start));
    const next = indexOfDelimiter(bytes, delimiter, headerEnd.end);
    if (next === -1) return null;
    // The line break before the delimiter belongs to the delimiter.
    let end = next;
    if (end > headerEnd.end && bytes[end - 1] === LF) end -= 1;
    if (end > headerEnd.end && bytes[end - 1] === CR) end -= 1;
    const disposition = /^content-disposition:[^\r\n]*?;\s*name=(?:"([^"]*)"|([^;\s"]+))/im.exec(headers);
    const name = disposition?.[1] ?? disposition?.[2];
    if (name === undefined) return null;
    fields.push({ name, value: bytes.subarray(headerEnd.end, end) });
    position = next;
  }
}

function skipLineBreak(bytes: Uint8Array, position: number): number {
  if (bytes[position] === CR && bytes[position + 1] === LF) return position + 2;
  if (bytes[position] === LF) return position + 1;
  return -1;
}

function indexOfBlankLine(bytes: Uint8Array, from: number): { start: number; end: number } | null {
  for (let index = from; index < bytes.length; index += 1) {
    if (bytes[index] !== LF) continue;
    if (bytes[index + 1] === LF) return { start: index, end: index + 2 };
    if (bytes[index + 1] === CR && bytes[index + 2] === LF) return { start: index, end: index + 3 };
  }
  return null;
}

// A native search: a JavaScript byte loop would let a crafted body cost a quadratic scan.
function indexOf(bytes: Uint8Array, needle: Uint8Array, from: number): number {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).indexOf(needle, from);
}

function pickBasketField(fields: readonly FormField[]): Uint8Array | null {
  const named = fields.filter((field) => field.name.toLowerCase() === FIELD_NAME);
  if (named.length > 0) return named.length === 1 && named[0] ? named[0].value : null;
  const xmlLike = fields.filter((field) => startsWithMarkup(field.value));
  return xmlLike.length === 1 && xmlLike[0] ? xmlLike[0].value : null;
}

function startsWithMarkup(value: Uint8Array): boolean {
  let index = hasUtf8Bom(value) ? 3 : 0;
  while (index < value.length && [0x20, 0x09, CR, LF].includes(value[index] ?? 0)) index += 1;
  return value[index] === 0x3c;
}

function hasUtf8Bom(value: Uint8Array): boolean {
  return value[0] === 0xef && value[1] === 0xbb && value[2] === 0xbf;
}

const UTF8_NAMES = new Set(['utf-8', 'utf8']);
const LATIN_NAMES = new Set(['iso-8859-1', 'iso8859-1', 'iso_8859-1', 'latin1', 'windows-1252', 'cp1252']);

/** The XML as text, decoded by its declaration; null for another encoding or bytes it does not allow. */
const DECLARATION_END = Uint8Array.of(0x3f, 0x3e);

function decodeXml(value: Uint8Array): string | null {
  const bom = hasUtf8Bom(value);
  const bytes = bom ? value.subarray(3) : value;
  // UTF-16 is no encoding this reader takes.
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe)) return null;
  // The declaration up to its `?>`, however long; without one the regex finds no encoding.
  const declarationEnd = indexOf(bytes, DECLARATION_END, 0);
  const head = LATIN1.decode(bytes.subarray(0, declarationEnd === -1 ? 0 : declarationEnd + 2));
  const declared = /^\s*<\?xml\s[^>]*?\bencoding\s*=\s*["']([A-Za-z0-9._-]{1,40})["']/.exec(head)?.[1];
  const encoding = (declared ?? 'utf-8').toLowerCase();
  try {
    if (UTF8_NAMES.has(encoding)) return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (LATIN_NAMES.has(encoding) && !bom) return new TextDecoder('windows-1252').decode(bytes);
  } catch {
    return null;
  }
  return null;
}
