import { SaxesParser } from 'saxes';

import { NotReadable, refuseInvoice } from './model';

// One received invoice XML as a small tree. The file is a stranger's: a DTD or
// entity declaration refuses it before parsing, so nothing expands, and saxes
// is strict and refuses an undefined entity too (as in lib/ids/basket-xml.ts).
// Bytes, depth and elements are capped. Only elements of the invoice's own
// namespaces are kept, as the EN 16931 rules see them; an attached file's text
// is dropped. A parser message can quote the file, so every refusal is a code.

/** The bytes of an XML file, or of one unpacked from a PDF. An attachment inside it counts. */
export const MAX_XML_BYTES = 20 * 1024 * 1024;
const MAX_DEPTH = 32;
/** About 5,000 lines. */
const MAX_ELEMENTS = 200_000;
/**
 * What makes the parser slow at a size the bytes allow: it holds the server's one thread, and 20 MB of
 * nothing but attributes took 14 seconds. Our measured choice, with room for a file of MAX_ELEMENTS.
 */
const MAX_MARKS = 600_000;
const MAX_BREAKS = 2_000_000;
const MAX_ATTRIBUTES = 100_000;

const KEPT_ATTRIBUTES = ['schemeID', 'unitCode', 'currencyID', 'format'] as const;
const ATTACHED_FILES = new Set(['AttachmentBinaryObject', 'EmbeddedDocumentBinaryObject']);

export type XmlElement = {
  name: string;
  attributes: { readonly [Name in (typeof KEPT_ATTRIBUTES)[number]]?: string };
  text: string;
  /** The kept ones. */
  children: XmlElement[];
  /** Any at all, a dropped one included: then `text` is not the whole content. */
  hasChildren: boolean;
  /** In another namespace than the schema's for its name: the EN 16931 rules do not see it there. */
  isMisplaced: boolean;
};

/** The namespaces of one syntax: what they start with, and the one of an element the reader looks for. */
export type XmlFamily = { family: string; namespaceOf: (name: string) => string };

export type XmlDocument = {
  text: string;
  namespace: string;
  root: XmlElement;
  elements: number;
  attributes: number;
  /** Tags, comments, entities and the like. */
  marks: number;
};

/** The byte order mark tells UTF-16, which must have one; everything else is UTF-8. */
function decode(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_XML_BYTES) refuseInvoice('too_large');
  const [first, second] = bytes;
  const isBigEndian = first === 0xfe && second === 0xff;
  const isLittleEndian = first === 0xff && second === 0xfe;
  try {
    return new TextDecoder(isBigEndian ? 'utf-16be' : isLittleEndian ? 'utf-16le' : 'utf-8', {
      fatal: true,
    }).decode(bytes);
  } catch {
    return refuseInvoice('malformed');
  }
}

/** Counts tags, comments and entities by their first character; the parser joins the breaks one by one. */
function countMarks(text: string): number {
  let marks = 0;
  let breaks = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === '<' || char === '&') marks += 1;
    else if (char === '\n' || char === '\r' || char === '\t') breaks += 1;
  }
  return marks > MAX_MARKS || breaks > MAX_BREAKS ? refuseInvoice('too_large') : marks;
}

/** Parses the file; `families` are the known syntaxes, and only the root's own is kept. */
export function readXmlTree(bytes: Uint8Array, families: readonly XmlFamily[]): XmlDocument {
  const text = decode(bytes);
  const marks = countMarks(text);
  if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(text)) refuseInvoice('dtd');

  const parser = new SaxesParser({ xmlns: true });
  /** The open elements; null for one outside the invoice's namespaces, whose content is dropped too. */
  const open: Array<XmlElement | null> = [];
  let root: XmlElement | null = null;
  let namespace = '';
  let known: XmlFamily | undefined;
  let elements = 0;
  let attributes = 0;

  parser.on('doctype', () => refuseInvoice('dtd'));
  parser.on('attribute', () => {
    attributes += 1;
    if (attributes > MAX_ATTRIBUTES) refuseInvoice('too_large');
  });
  parser.on('opentag', (tag) => {
    elements += 1;
    if (elements > MAX_ELEMENTS) refuseInvoice('too_large');
    if (open.length >= MAX_DEPTH) refuseInvoice('too_deep');
    if (open.length === 0) {
      namespace = tag.uri;
      known = families.find(({ family }) => tag.uri.startsWith(family));
      if (known === undefined) refuseInvoice('syntax_not_accepted');
    }
    const parent = open.at(-1);
    if (parent) parent.hasChildren = true;
    if (parent === null || known === undefined || !tag.uri.startsWith(known.family)) {
      open.push(null);
      return;
    }
    const kept: { [Name in (typeof KEPT_ATTRIBUTES)[number]]?: string } = {};
    for (const name of KEPT_ATTRIBUTES) {
      const attribute = Object.hasOwn(tag.attributes, name) ? tag.attributes[name] : undefined;
      if (attribute !== undefined) kept[name] = attribute.value;
    }
    const element: XmlElement = {
      name: tag.local,
      attributes: kept,
      text: '',
      children: [],
      hasChildren: false,
      isMisplaced: parent !== undefined && tag.uri !== known.namespaceOf(tag.local),
    };
    if (parent) parent.children.push(element);
    else root = element;
    open.push(element);
  });
  const collect = (part: string) => {
    const element = open.at(-1);
    if (element && !ATTACHED_FILES.has(element.name)) element.text += part;
  };
  parser.on('text', collect);
  parser.on('cdata', collect);
  parser.on('closetag', () => {
    open.pop();
  });
  try {
    parser.write(text).close();
  } catch (error) {
    if (error instanceof NotReadable) throw error;
    refuseInvoice('malformed');
  }
  return root ? { text, namespace, root, elements, attributes, marks } : refuseInvoice('malformed');
}
