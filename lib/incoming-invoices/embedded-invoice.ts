import { inflateSync } from 'node:zlib';

import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObjectParser,
  PDFRef,
  PDFString,
  type PDFObject,
} from 'pdf-lib';

import {
  MAX_OBJECT_CHARS,
  directObjectStarts,
  lastMatch,
  objectStreams,
  objectTextAt,
  packedObject,
} from '@/lib/pdf/bounded-objects';
import { isJsonRecord } from '@/lib/supabase/json';

import { NotReadable, refuseInvoice } from './model';
import { MAX_XML_BYTES } from './xml-tree';

// The invoice XML inside a ZUGFeRD PDF someone else wrote. pdf-lib's own
// loader unpacks every object stream without a limit, so a crafted file of a
// few kilobytes could fill the server's memory; this reader follows only the
// catalog's list of embedded files (PDF 32000-1, 7.7.4 and 7.11.4) through
// lib/pdf/bounded-objects.ts, gives pdf-lib one short object at a time and
// unpacks the XML within its cap. The invoice core reads its own finished PDFs
// back with lib/invoicing/embedded-xml.ts.

/** ZUGFeRD 2 and Factur-X, its XRechnung profile, ZUGFeRD 2.0 and 1.0; compared without case. */
const INVOICE_FILE_NAMES = new Set(['factur-x.xml', 'xrechnung.xml', 'zugferd-invoice.xml']);
/** The largest PDF read. Our choice, the same as for the XML: the scan of its bytes holds the server's one thread. */
const MAX_PDF_BYTES = 20 * 1024 * 1024;
/** Objects read by reference in one file. */
const MAX_OBJECT_READS = 40;
/** What pdf-lib gets of one of them; a longer one is cut, so it is unreadable. */
const MAX_PARSED_CHARS = 16_384;
const MAX_TREE_DEPTH = 8;

const key = (name: string): PDFName => PDFName.of(name);
const pdfText = (value: PDFObject | undefined): string | null =>
  value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null;

function parseObject(source: string): PDFObject {
  // pdf-lib prints a number past the safe integers to the log, and nothing read here is that long. A
  // hexadecimal string can hold the file's name, so it stays, without the white space pdf-lib would
  // decode wrongly. Joined, it cannot move a number out of a comment either.
  const quiet = source.replace(/<[\dA-Fa-f\0\t\n\f\r ]*>|\d{16,}/g, (match) =>
    match.startsWith('<') ? match.replace(/[\0\t\n\f\r ]/g, '') : '0'.repeat(match.length),
  );
  return PDFObjectParser.forBytes(Buffer.from(quiet, 'latin1'), PDFContext.create()).parseObject();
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
   * The text of an object in its latest revision: an update of a PDF is appended, so the last one in
   * the file counts, written directly or packed in an object stream.
   */
  private latestObject(number: number): string | null {
    const start = this.starts.get(number);
    const packed = this.streams.findLast((stream) => stream.offsets.has(number));
    if (packed && packed.at > (start ?? -1)) return packedObject(packed, number);
    return start === undefined ? null : objectTextAt(this.text, start);
  }

  /** The object itself, or the one a reference names. */
  resolve(value: PDFObject | undefined): PDFObject | undefined {
    if (!(value instanceof PDFRef)) return value;
    this.countRead();
    const text = this.latestObject(value.objectNumber) ?? refuseInvoice('pdf_unreadable');
    return parseObject(text.slice(0, MAX_PARSED_CHARS));
  }

  dictionary(value: PDFObject | undefined): PDFDict | null {
    const resolved = this.resolve(value);
    if (resolved === undefined) return null;
    return resolved instanceof PDFDict ? resolved : refuseInvoice('pdf_unreadable');
  }

  array(value: PDFObject | undefined): PDFObject[] {
    const resolved = this.resolve(value);
    if (resolved === undefined) return [];
    return resolved instanceof PDFArray ? resolved.asArray() : refuseInvoice('pdf_unreadable');
  }

  /** The catalog of the file's latest revision. */
  catalog(): PDFDict {
    const root = lastMatch(this.text, /\/Root\s+(\d+)\s+\d+\s+R/g);
    return (root && this.dictionary(PDFRef.of(Number(root[1])))) || refuseInvoice('pdf_unreadable');
  }

  /** Where the stream's data ends: as declared if `endstream` follows there, else at the next one. */
  private streamEnd(begin: number, dictionary: PDFDict): number {
    const entry = dictionary.get(key('Length'));
    const isMissing = entry instanceof PDFRef && this.latestObject(entry.objectNumber) === null;
    const length = isMissing ? undefined : this.resolve(entry);
    const declared = begin + (length instanceof PDFNumber ? length.asNumber() : Number.NaN);
    return /^(?:\r\n|\n|\r)?endstream/.test(this.text.slice(declared, declared + 11))
      ? declared
      : this.text.indexOf('endstream', begin);
  }

  /** The bytes of a stream, which always lies directly in the file: plain or packed with Flate alone. */
  streamBytes(reference: PDFObject | undefined): Uint8Array {
    this.countRead();
    const start = reference instanceof PDFRef ? this.starts.get(reference.objectNumber) : undefined;
    if (start === undefined) return refuseInvoice('pdf_unreadable');
    const head = this.text.slice(start, start + MAX_OBJECT_CHARS);
    const opening = />>[\0\t\n\f\r ]*stream(?:\r\n|\n|\r)/.exec(head);
    if (!opening) return refuseInvoice('pdf_unreadable');
    const dictionary = this.dictionary(parseObject(head.slice(0, opening.index + 2)));
    const begin = start + opening.index + opening[0].length;
    const end = dictionary ? this.streamEnd(begin, dictionary) : -1;
    if (!dictionary || end < 0) return refuseInvoice('pdf_unreadable');
    const packed = this.buffer.subarray(begin, end);
    const filter = this.resolve(dictionary.get(key('Filter')));
    if (filter === undefined) return packed;
    const [only, second] = filter instanceof PDFArray ? filter.asArray() : [filter];
    if (only !== key('FlateDecode') || second) return refuseInvoice('pdf_unreadable');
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
  node: PDFDict,
  depth = 0,
): Array<{ name: string | null; file: PDFObject }> {
  if (depth > MAX_TREE_DEPTH) refuseInvoice('pdf_unreadable');
  const pairs = pdf.array(node.get(key('Names')));
  const own = pairs.flatMap((file, index) =>
    index % 2 === 1 ? [{ name: pdfText(pairs[index - 1]), file }] : [],
  );
  const below = pdf.array(node.get(key('Kids'))).flatMap((kid) => {
    const child = pdf.dictionary(kid);
    return child ? embeddedFiles(pdf, child, depth + 1) : [];
  });
  return [...own, ...below];
}

const isInvoiceName = (name: string | null): boolean =>
  name !== null && INVOICE_FILE_NAMES.has(name.trim().toLowerCase());

function invoiceXml(pdf: PdfFile): Uint8Array | null {
  const names = pdf.dictionary(pdf.catalog().get(key('Names')));
  const tree = names && pdf.dictionary(names.get(key('EmbeddedFiles')));
  if (!tree) return null;
  const found = embeddedFiles(pdf, tree).flatMap(({ name, file }) => {
    const specification = pdf.dictionary(file);
    if (!specification) return [];
    const fileNames = [name, ...['UF', 'F'].map((entry) => pdfText(specification.get(key(entry))))];
    return fileNames.some(isInvoiceName) ? [specification] : [];
  });
  const [specification, second] = found;
  if (second) refuseInvoice('several_embedded_invoices');
  if (!specification) return null;
  const contents = pdf.dictionary(specification.get(key('EF')));
  return pdf.streamBytes(contents?.get(key('F')) ?? contents?.get(key('UF')));
}

/** The invoice XML the PDF carries, or null for a PDF without one. */
export function readEmbeddedInvoice(bytes: Uint8Array): Uint8Array | null {
  try {
    return invoiceXml(new PdfFile(bytes));
  } catch (error) {
    if (error instanceof NotReadable) throw error;
    // pdf-lib refused one of the file's objects.
    return refuseInvoice('pdf_unreadable');
  }
}
