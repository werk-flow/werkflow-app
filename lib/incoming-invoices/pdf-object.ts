import { refuseInvoice } from './model';

// Reads one object of a PDF someone else wrote (PDF 32000-1, 7.3) into plain
// values. The file may be crafted, so the reader looks at a bounded text, stops
// at a bounded depth, prints nothing and keeps nothing after the file. pdf-lib
// is no choice here: it keeps every name and reference it ever parsed, for all
// later files, and prints a long number to the log.

/** A text's bytes, one per character. */
type PdfString = { kind: 'string'; bytes: string };
type PdfName = { kind: 'name'; name: string };
type PdfReference = { kind: 'reference'; number: number; generation: number };
export type PdfDictionary = ReadonlyMap<string, PdfValue>;
export type PdfValue =
  | null
  | boolean
  | number
  | PdfString
  | PdfName
  | PdfReference
  | readonly PdfValue[]
  | PdfDictionary;

/** The longest object read; one that goes on past it is refused, never read in part. */
const MAX_OBJECT_CHARS = 16_384;
const MAX_DEPTH = 32;

// PDF white space is NUL, tab, line feed, form feed, carriage return and space (7.2.2). Each pattern
// is sticky: it matches where the reader stands or not at all.
const GAP = /(?:[\0\t\n\f\r ]+|%[^\n\r]*)*/y;
/** A number, a keyword, or a name after its slash. */
const WORD = /[^\0\t\n\f\r ()<>[\]{}/%]+/y;
const HEX_STRING = /<[\0\t\n\f\r \dA-Fa-f]*>/y;
const PLAIN_TEXT = /[^()\\]+/y;
const OCTAL = /[0-7]{1,3}/y;
const LINE_END = /\r\n|\n|\r/y;

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const WHOLE_NUMBER = /^\d+$/;
const KEYWORDS: ReadonlyMap<string, PdfValue> = new Map([
  ['true', true],
  ['false', false],
  ['null', null],
]);
const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['n', '\n'],
  ['r', '\r'],
  ['t', '\t'],
  ['b', '\b'],
  ['f', '\f'],
]);

const refuseObject = () => refuseInvoice('pdf_unreadable');

class ObjectReader {
  at = 0;

  constructor(private readonly text: string) {}

  /** What the pattern matches here, and steps over it; empty for no match. */
  private take(pattern: RegExp): string {
    pattern.lastIndex = this.at;
    const [match = ''] = pattern.exec(this.text) ?? [];
    this.at += match.length;
    return match;
  }

  private skip(mark: string): boolean {
    const isHere = this.text.startsWith(mark, this.at);
    if (isHere) this.at += mark.length;
    return isHere;
  }

  skipGap(): void {
    this.take(GAP);
  }

  value(depth = 0): PdfValue {
    if (depth > MAX_DEPTH) refuseObject();
    this.skipGap();
    if (this.skip('<<')) return this.dictionary(depth);
    if (this.skip('[')) return this.array(depth);
    if (this.skip('(')) return this.literalString();
    if (this.skip('/')) return { kind: 'name', name: this.name() };
    return this.text[this.at] === '<' ? this.hexString() : this.numberOrKeyword();
  }

  private dictionary(depth: number): PdfDictionary {
    const entries = new Map<string, PdfValue>();
    for (this.skipGap(); !this.skip('>>'); this.skipGap()) {
      if (!this.skip('/')) refuseObject();
      entries.set(this.name(), this.value(depth + 1));
    }
    return entries;
  }

  private array(depth: number): PdfValue[] {
    const elements: PdfValue[] = [];
    for (this.skipGap(); !this.skip(']'); this.skipGap()) elements.push(this.value(depth + 1));
    return elements;
  }

  private name(): string {
    return this.take(WORD).replace(/#([\dA-Fa-f]{2})/g, (_, code: string) =>
      String.fromCharCode(parseInt(code, 16)),
    );
  }

  private hexString(): PdfString {
    const digits = (this.take(HEX_STRING) || refuseObject()).replace(/[^\dA-Fa-f]/g, '');
    // A missing last digit counts as zero.
    const bytes = Buffer.from(digits.length % 2 ? `${digits}0` : digits, 'hex');
    return { kind: 'string', bytes: bytes.toString('latin1') };
  }

  /** After its opening parenthesis; the ones inside need no escape when they pair up. */
  private literalString(): PdfString {
    let bytes = '';
    for (let open = 1; open > 0; ) {
      bytes += this.take(PLAIN_TEXT);
      if (this.skip('\\')) {
        bytes += this.escaped();
      } else if (this.skip('(')) {
        open += 1;
        bytes += '(';
      } else if (this.skip(')')) {
        open -= 1;
        if (open > 0) bytes += ')';
      } else {
        refuseObject();
      }
    }
    return { kind: 'string', bytes };
  }

  /** After the backslash. Before a line end it joins the lines; before any other character it counts for nothing. */
  private escaped(): string {
    const octal = this.take(OCTAL);
    if (octal) return String.fromCharCode(parseInt(octal, 8) % 256);
    if (this.take(LINE_END)) return '';
    const char = this.text[this.at] ?? refuseObject();
    this.at += 1;
    return ESCAPES.get(char) ?? char;
  }

  private numberOrKeyword(): PdfValue {
    const word = this.take(WORD);
    const keyword = KEYWORDS.get(word);
    if (keyword !== undefined) return keyword;
    if (!NUMBER.test(word)) refuseObject();
    return (WHOLE_NUMBER.test(word) && this.referenceTo(word)) || Number(word);
  }

  /** `12 0 R` is one value. Without the rest it is a number, and the reader stays behind it. */
  private referenceTo(word: string): PdfReference | null {
    const behindNumber = this.at;
    this.skipGap();
    const generation = this.take(WORD);
    this.skipGap();
    if (WHOLE_NUMBER.test(generation) && this.take(WORD) === 'R')
      return { kind: 'reference', number: Number(word), generation: Number(generation) };
    this.at = behindNumber;
    return null;
  }
}

/** The object at the start of `text`, and where the next thing after it begins. */
export function readPdfObject(text: string): { value: PdfValue; end: number } {
  const reader = new ObjectReader(text.slice(0, MAX_OBJECT_CHARS + 1));
  const value = reader.value();
  if (reader.at > MAX_OBJECT_CHARS) refuseObject();
  reader.skipGap();
  return { value, end: reader.at };
}
