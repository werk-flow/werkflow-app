import { inflateSync } from 'node:zlib';

import { decodeText } from '@/lib/export-profile/text-decoding';
import { directObjectStarts, lastMatch, objectStreams, packedObject } from '@/lib/pdf/bounded-objects';
import { isJsonRecord } from '@/lib/supabase/json';

import { refuseInvoice } from './model';
import { readPdfObject, type PdfDictionary, type PdfValue } from './pdf-object';
import { MAX_XML_BYTES } from './xml-tree';

// The invoice XML inside a ZUGFeRD PDF someone else wrote. pdf-lib's own
// loader unpacks every object stream without a limit, so a crafted file of a
// few kilobytes could fill the server's memory; this reader follows only the
// catalog's list of embedded files (PDF 32000-1, 7.7.4 and 7.11.4) through
// lib/pdf/bounded-objects.ts, reads one bounded object at a time (pdf-object.ts)
// and unpacks the XML within its cap. The invoice core reads its own finished
// PDFs back with lib/invoicing/embedded-xml.ts.

/** ZUGFeRD 2 and Factur-X, its XRechnung profile, ZUGFeRD 2.0 and 1.0; compared without case. */
const INVOICE_FILE_NAMES = new Set(['factur-x.xml', 'xrechnung.xml', 'zugferd-invoice.xml']);
/** The largest PDF read. Our choice, the same as for the XML: the scan of its bytes holds the server's one thread. */
const MAX_PDF_BYTES = 20 * 1024 * 1024;
/** Objects read by reference in one file. */
const MAX_OBJECT_READS = 40;
const MAX_TREE_DEPTH = 8;

/** The value when it is of that kind; undefined for any other. */
function ofKind<Kind extends 'name' | 'reference' | 'string'>(value: PdfValue | undefined, kind: Kind) {
  const isKind = (candidate: PdfValue | undefined): candidate is Extract<PdfValue, { kind: Kind }> =>
    typeof candidate === 'object' && candidate !== null && 'kind' in candidate && candidate.kind === kind;
  return isKind(value) ? value : undefined;
}

const isDictionary = (value: PdfValue | undefined): value is PdfDictionary => value instanceof Map;
const isPdfArray = (value: PdfValue): value is readonly PdfValue[] => Array.isArray(value);

function pdfText(value: PdfValue | undefined): string | null {
  const string = ofKind(value, 'string');
  return string ? decodeText(Buffer.from(string.bytes, 'latin1')).text : null;
}

class PdfFile {
  private readonly buffer: Buffer;
  private readonly text: string;
  private readonly streams: NonNullable<ReturnType<typeof objectStreams>>;
  /** Where the objects begin that lie directly in the file. */
  private readonly starts: ReadonlyMap<number, number>;
  private reads = 0;

  constructor(bytes: Uint8Array) {
    if (bytes.byteLength > MAX_PDF_BYTES) refuseInvoice('too_large');
    this.buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.text = this.buffer.toString('latin1');
    // An encrypted file hides its names, so it would pass for one without an invoice.
    if (/\/Encrypt[\0\t\n\f\r ]*(?:\d|<<)/.test(this.text)) refuseInvoice('pdf_unreadable');
    this.starts = directObjectStarts(this.text) ?? refuseInvoice('pdf_unreadable');
    this.streams = objectStreams(this.buffer, this.text) ?? refuseInvoice('pdf_unreadable');
  }

  private countRead(): void {
    this.reads += 1;
    if (this.reads > MAX_OBJECT_READS) refuseInvoice('pdf_unreadable');
  }

  /**
   * The text from where an object begins, in its latest revision: an update of a PDF is appended, so
   * the last one in the file counts, written directly or packed in an object stream.
   */
  private latestObject(number: number): string | null {
    const start = this.starts.get(number);
    const packed = this.streams.findLast((stream) => stream.offsets.has(number));
    if (packed && packed.at > (start ?? -1)) return packedObject(packed, number);
    return start === undefined ? null : this.text.slice(start);
  }

  /** The value itself, or the one a reference names. `null` counts as a missing entry (7.3.7). */
  resolve(value: PdfValue | undefined): PdfValue | undefined {
    const reference = ofKind(value, 'reference');
    if (!reference) return value ?? undefined;
    this.countRead();
    const text = this.latestObject(reference.number) ?? refuseInvoice('pdf_unreadable');
    return readPdfObject(text).value ?? undefined;
  }

  dictionary(value: PdfValue | undefined): PdfDictionary | null {
    const resolved = this.resolve(value);
    if (resolved === undefined) return null;
    return isDictionary(resolved) ? resolved : refuseInvoice('pdf_unreadable');
  }

  array(value: PdfValue | undefined): readonly PdfValue[] {
    const resolved = this.resolve(value) ?? [];
    return isPdfArray(resolved) ? resolved : refuseInvoice('pdf_unreadable');
  }

  /** The catalog of the file's latest revision. */
  catalog(): PdfDictionary {
    const root = lastMatch(this.text, /\/Root\s+(\d+)\s+\d+\s+R/g);
    const reference = root && { kind: 'reference' as const, number: Number(root[1]), generation: 0 };
    return (reference && this.dictionary(reference)) || refuseInvoice('pdf_unreadable');
  }

  /** Where the stream's data ends: as declared if `endstream` follows there, else at the next one. */
  private streamEnd(begin: number, dictionary: PdfDictionary): number {
    const entry = dictionary.get('Length');
    const reference = ofKind(entry, 'reference');
    const isMissing = reference && this.latestObject(reference.number) === null;
    const length = isMissing ? undefined : this.resolve(entry);
    const declared = begin + (typeof length === 'number' ? length : Number.NaN);
    return /^(?:\r\n|\n|\r)?endstream/.test(this.text.slice(declared, declared + 11))
      ? declared
      : this.text.indexOf('endstream', begin);
  }

  /** The bytes of a stream, which always lies directly in the file: plain or packed with Flate alone. */
  streamBytes(value: PdfValue | undefined): Uint8Array {
    this.countRead();
    const start = this.starts.get(ofKind(value, 'reference')?.number ?? -1);
    if (start === undefined) return refuseInvoice('pdf_unreadable');
    const { value: dictionary, end } = readPdfObject(this.text.slice(start));
    const opening = /^stream(?:\r\n|\n|\r)/.exec(this.text.slice(start + end, start + end + 8));
    if (!opening || !isDictionary(dictionary)) return refuseInvoice('pdf_unreadable');
    const begin = start + end + opening[0].length;
    const dataEnd = this.streamEnd(begin, dictionary);
    if (dataEnd < 0) return refuseInvoice('pdf_unreadable');
    const packed = this.buffer.subarray(begin, dataEnd);
    const filter = this.resolve(dictionary.get('Filter'));
    if (filter === undefined) return packed;
    const [only, second] = isPdfArray(filter) ? filter : [filter];
    if (ofKind(only, 'name')?.name !== 'FlateDecode' || second !== undefined)
      return refuseInvoice('pdf_unreadable');
    try {
      return inflateSync(packed, { maxOutputLength: MAX_XML_BYTES });
    } catch (error) {
      const isPastCap = isJsonRecord(error) && error.code === 'ERR_BUFFER_TOO_LARGE';
      return refuseInvoice(isPastCap ? 'too_large' : 'pdf_unreadable');
    }
  }
}

/** The file specifications of a name tree with their keys, in order. */
function embeddedFiles(
  pdf: PdfFile,
  node: PdfDictionary,
  depth = 0,
): Array<{ name: string | null; file: PdfValue }> {
  if (depth > MAX_TREE_DEPTH) refuseInvoice('pdf_unreadable');
  const pairs = pdf.array(node.get('Names'));
  const own = pairs.flatMap((file, index) =>
    index % 2 === 1 ? [{ name: pdfText(pairs[index - 1]), file }] : [],
  );
  const below = pdf.array(node.get('Kids')).flatMap((kid) => {
    const child = pdf.dictionary(kid);
    return child ? embeddedFiles(pdf, child, depth + 1) : [];
  });
  return [...own, ...below];
}

const isInvoiceName = (name: string | null): boolean =>
  name !== null && INVOICE_FILE_NAMES.has(name.trim().toLowerCase());

function invoiceXml(pdf: PdfFile): Uint8Array | null {
  const names = pdf.dictionary(pdf.catalog().get('Names'));
  const tree = names && pdf.dictionary(names.get('EmbeddedFiles'));
  if (!tree) return null;
  const found = embeddedFiles(pdf, tree).flatMap(({ name, file }) => {
    const specification = pdf.dictionary(file);
    if (!specification) return [];
    const fileNames = [name, ...['UF', 'F'].map((entry) => pdfText(specification.get(entry)))];
    return fileNames.some(isInvoiceName) ? [specification] : [];
  });
  const [specification, second] = found;
  if (second) refuseInvoice('several_embedded_invoices');
  if (!specification) return null;
  const contents = pdf.dictionary(specification.get('EF'));
  return pdf.streamBytes(contents?.get('F') ?? contents?.get('UF'));
}

/** The invoice XML the PDF carries, or null for a PDF without one. */
export function readEmbeddedInvoice(bytes: Uint8Array): Uint8Array | null {
  return invoiceXml(new PdfFile(bytes));
}
