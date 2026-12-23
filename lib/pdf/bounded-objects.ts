import { inflateSync } from 'node:zlib';

// The objects of a PDF someone else wrote, read without a PDF parser: the file
// may be crafted, so the reader scans forward only, decodes at most a fixed
// budget, prints nothing and keeps no state. An object lies in the file or in a
// Flate object stream (PDF 32000-1, 7.5.7). WerkFlow KI counts pages with it
// (lib/ai/files/pdf-pages.ts), and the supplier invoice reader finds the XML a
// ZUGFeRD PDF carries (lib/incoming-invoices/embedded-invoice.ts).

/** Bytes the object streams of one file may decode to, all together. */
const DECODED_BUDGET_BYTES = 50 * 1024 * 1024;
/** Mentions of /ObjStm one file may hold; past them the count is unknown, which bounds the scan's work. */
const MAX_OBJECT_STREAM_MENTIONS = 10_000;
/** How far an object stream's dictionary may lie from its /ObjStm. */
const DICTIONARY_REACH = 4_096;
/** The longest object text the reader looks into. */
export const MAX_OBJECT_CHARS = 65_536;
/** Objects the indexes of all object streams of one file may list together, bounding what the reader keeps of them. */
const MAX_INDEX_ENTRIES = 100_000;
/**
 * A Flate filter, as a name or as an array of that one name (PDF 32000-1,
 * 7.3.8.2). The name ends at PDF white space (NUL, tab, line feed, form feed,
 * carriage return, space), a delimiter or the end (7.2.2), so a longer name
 * such as /FlateDecode-X is not Flate.
 */
const FLATE_FILTER =
  /\/Filter[\0\t\n\f\r ]*(?:\/FlateDecode(?=[\0\t\n\f\r ()<>[\]{}/%]|$)|\[[\0\t\n\f\r ]*\/FlateDecode[\0\t\n\f\r ]*\])/;

/** `at` is where the stream lies in the file, so a caller can tell a later revision of an object. */
type ObjectStream = { at: number; decoded: string; first: number; offsets: Map<number, number> };

export function lastMatch(text: string, pattern: RegExp): RegExpExecArray | null {
  let last: RegExpExecArray | null = null;
  for (const match of text.matchAll(pattern)) last = match;
  return last;
}

/** Where object `number` begins that the file holds directly, in its latest revision. */
export function directObjectStart(text: string, number: number): number | null {
  const header = lastMatch(
    text,
    new RegExp(`(?<![0-9])${number}[ \\t\\r\\n]+\\d+[ \\t\\r\\n]+obj(?![A-Za-z])`, 'g'),
  );
  return header ? header.index + header[0].length : null;
}

/** The text of object `number` written directly in the file, its latest revision. */
function directObject(text: string, number: number): string | null {
  const start = directObjectStart(text, number);
  if (start === null) return null;
  const end = text.indexOf('endobj', start);
  return text.slice(start, end < 0 ? start + MAX_OBJECT_CHARS : Math.min(end, start + MAX_OBJECT_CHARS));
}

/**
 * The offsets of an object stream's objects: at most `count` pairs of object
 * number and offset, read one pair at a time from the index before `first`,
 * so an index longer than its declared count allocates nothing more.
 */
function streamOffsets(decoded: string, first: number, count: number): Map<number, number> {
  const pair = /\s*(\d{1,10})\s+(\d{1,10})/y;
  const offsets = new Map<number, number>();
  for (let read = 0; read < count; read += 1) {
    const match = pair.exec(decoded);
    if (!match || pair.lastIndex > first) break;
    offsets.set(Number(match[1]), Number(match[2]));
  }
  return offsets;
}

/** Every Flate object stream of the file, decoded within the budget; null when one cannot be. */
export function objectStreams(buffer: Buffer, text: string): ObjectStream[] | null {
  const streams: ObjectStream[] = [];
  let budget = DECODED_BUDGET_BYTES;
  let entries = MAX_INDEX_ENTRIES;
  let mentions = 0;
  for (let at = text.indexOf('/ObjStm'); at >= 0; at = text.indexOf('/ObjStm', at + 1)) {
    mentions += 1;
    if (mentions > MAX_OBJECT_STREAM_MENTIONS) return null;
    // The dictionary around the mention, each side read at most DICTIONARY_REACH far.
    const before = Math.max(0, at - DICTIONARY_REACH);
    const opening = text.slice(before, at).lastIndexOf('<<');
    const ahead = text.slice(at, at + DICTIONARY_REACH).indexOf('stream');
    // A mention outside an object stream's dictionary, such as in a text string.
    if (opening < 0 || ahead < 0) continue;
    const keyword = at + ahead;
    const dictionary = text.slice(before + opening, keyword);
    const first = Number(/\/First\s+(\d+)/.exec(dictionary)?.[1] ?? Number.NaN);
    const count = Number(/\/N\s+(\d+)/.exec(dictionary)?.[1] ?? Number.NaN);
    // The index is bounded before anything of it is decoded or kept.
    if (
      !FLATE_FILTER.test(dictionary) ||
      !Number.isSafeInteger(first) ||
      !Number.isSafeInteger(count) ||
      count > entries
    )
      return null;
    entries -= count;
    const start = keyword + (text.startsWith('stream\r\n', keyword) ? 8 : 7);
    const end = text.indexOf('endstream', start);
    if (end < 0) return null;
    let decoded: string;
    try {
      const bytes = inflateSync(buffer.subarray(start, end), { maxOutputLength: budget });
      budget -= bytes.byteLength;
      decoded = bytes.toString('latin1');
    } catch {
      // Past the budget, encrypted or broken: the tree cannot be followed.
      return null;
    }
    streams.push({ at: start, decoded, first, offsets: streamOffsets(decoded, first, count) });
    // Forward only: the stream's own bytes are never scanned again.
    at = end;
  }
  return streams;
}

/** The text of object `number`, written directly or inside an object stream. */
export function objectText(text: string, streams: readonly ObjectStream[], number: number): string | null {
  const direct = directObject(text, number);
  if (direct !== null) return direct;
  for (const stream of streams) {
    const offset = stream.offsets.get(number);
    if (offset === undefined) continue;
    const start = stream.first + offset;
    return stream.decoded.slice(start, start + MAX_OBJECT_CHARS);
  }
  return null;
}
