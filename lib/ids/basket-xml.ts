import { SaxesParser } from 'saxes';
import { isValidIsoDate } from '@/lib/calendar/date-range';
import { parseIdsDecimal, scaledIdsDecimal } from './ids-decimal';

// The reader of an IDS Connect basket (werk-flow/werkflow-planning#736, design
// section 3, steps 6 and 7), after ITEK's public „IDS Schnittstelle“ description,
// version 2.5 (https://itek.de/api/download/file/1526): a root `Warenkorb` with
// `WarenkorbInfo` and one `Order`, whose `OrderInfo` describes the order and whose
// `OrderItem`s are the lines.
//
// - A DTD or entity declaration refuses the document before parsing, so no
//   external or internal entity exists and nothing expands. saxes is strict and
//   non-validating; an undefined entity reference refuses the document too.
// - Elements match by local name, so a namespace prefix does not matter.
//   Unknown elements are ignored, the nesting depth is capped at 32, and the
//   501st line refuses the basket.
// - Only the fields below are kept. Supplier, customer and delivery addresses
//   with their contacts, the long text and the reference numbers are never read
//   into the result, so no personal data leaves the parser.
// - Decimals stay the text the shop sent, checked through exact integers.
// - A parser message can quote the document, so every refusal is a fixed code.

const MAX_BASKET_LINES = 500;
const MAX_DEPTH = 32;
const ROOT = 'Warenkorb';
// IDS's RueckgabeKZ, matched without regard to case like the form field `warenkorb`.
const RETURN_FLAG = 'rueckgabekz';

type BasketHeader = {
  supplierOrderNumber: string | null;
  kommission: string | null;
  deliveryDate: string | null;
  deliveryWeek: string | null;
  deliveryYear: string | null;
  modeOfShipment: string | null;
  driverNote: string | null;
};

type BasketLine = {
  /** `normal`, `alternate` or `provis` as the shop sent it. */
  kind: string | null;
  articleNumber: string;
  gtin: string | null;
  quantity: string;
  unitCode: string;
  shortText: string | null;
  offerPrice: string | null;
  netPrice: string | null;
  priceBasis: string | null;
  vatPercent: string | null;
  surchargePercent: string | null;
  technicalClarification: boolean;
  notice: string | null;
  errorCode: string | null;
  errorText: string | null;
  hasRawMaterialSurcharge: boolean;
  miscellaneous: boolean;
};

export type ReadBasket = {
  /** bestellt only when the shop says it also placed the order. */
  returnKind: 'warenkorb' | 'bestellt';
  returnFlagMissing: boolean;
  header: BasketHeader;
  lines: BasketLine[];
};

export type BasketRefusal =
  | 'dtd'
  | 'malformed'
  | 'not_a_basket'
  | 'too_deep'
  | 'too_many_lines'
  | 'invalid_line';

// An identifier keeps its inner spaces: the catalog matches article numbers exactly.
type TextRule = { maxLength: number; overflow: 'cut' | 'refuse'; identifier?: true };
type DecimalRule = { scale: number; min: bigint; minExclusive: boolean; max: bigint };

const HEADER_FIELDS: Record<string, { key: keyof BasketHeader; rule: TextRule | 'week' | 'year' | 'date' }> =
  {
    OrderConfNo: { key: 'supplierOrderNumber', rule: { maxLength: 100, overflow: 'refuse' } },
    Kommission: { key: 'kommission', rule: { maxLength: 200, overflow: 'cut' } },
    DeliveryDate: { key: 'deliveryDate', rule: 'date' },
    DeliveryWeek: { key: 'deliveryWeek', rule: 'week' },
    DeliveryYear: { key: 'deliveryYear', rule: 'year' },
    ModeOfShipment: { key: 'modeOfShipment', rule: { maxLength: 30, overflow: 'cut' } },
    ZusatzText: { key: 'driverNote', rule: { maxLength: 200, overflow: 'cut' } },
  };

const big = (value: number | string): bigint => BigInt(value);
// Bounds far beyond any real line, so an absurd value refuses instead of reaching an amount.
const DECIMAL_FIELDS: Record<
  string,
  {
    key: 'quantity' | 'offerPrice' | 'netPrice' | 'priceBasis' | 'vatPercent' | 'surchargePercent' | 'gtin';
    rule: DecimalRule;
  }
> = {
  Qty: { key: 'quantity', rule: { scale: 3, min: big(0), minExclusive: true, max: big('1000000000000') } },
  OfferPrice: {
    key: 'offerPrice',
    rule: { scale: 4, min: big(0), minExclusive: false, max: big('100000000000000') },
  },
  NetPrice: {
    key: 'netPrice',
    rule: { scale: 4, min: big(0), minExclusive: false, max: big('100000000000000') },
  },
  PriceBasis: {
    key: 'priceBasis',
    rule: { scale: 2, min: big(0), minExclusive: true, max: big('1000000000') },
  },
  VAT: { key: 'vatPercent', rule: { scale: 2, min: big(0), minExclusive: false, max: big(10000) } },
  Zuschlag: {
    key: 'surchargePercent',
    rule: { scale: 4, min: big(-1000000), minExclusive: false, max: big('100000000') },
  },
  EAN: { key: 'gtin', rule: { scale: 0, min: big(0), minExclusive: false, max: big('100000000000000') } },
};

const LINE_TEXT_FIELDS: Record<
  string,
  { key: 'kind' | 'articleNumber' | 'unitCode' | 'shortText' | 'notice' | 'errorText'; rule: TextRule }
> = {
  ItemChara: { key: 'kind', rule: { maxLength: 20, overflow: 'refuse' } },
  ArtNo: { key: 'articleNumber', rule: { maxLength: 100, overflow: 'refuse', identifier: true } },
  QU: { key: 'unitCode', rule: { maxLength: 10, overflow: 'refuse' } },
  Kurztext: { key: 'shortText', rule: { maxLength: 500, overflow: 'cut' } },
  Hinweis: { key: 'notice', rule: { maxLength: 1000, overflow: 'cut' } },
  Fehlertext: { key: 'errorText', rule: { maxLength: 500, overflow: 'cut' } },
};

const LINE_FLAG_FIELDS: Record<string, 'technicalClarification' | 'miscellaneous'> = {
  TechnClarification: 'technicalClarification',
  Divers: 'miscellaneous',
};

class Refused extends Error {
  constructor(readonly refusal: BasketRefusal) {
    super(refusal);
  }
}

const localName = (name: string): string => name.slice(name.indexOf(':') + 1);

// Whitespace runs collapse to one space; an empty value is no value.
function normalizeText(raw: string): string | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  return text === '' ? null : text;
}

// xs:integer allows a leading plus and leading zeros; the kept value is the plain number.
function readInteger(text: string, digits: number): string | null {
  const match = /^([+-]?)(\d+)$/.exec(text);
  if (!match) return null;
  const value = match[2]?.replace(/^0+(?=\d)/, '') ?? '';
  if (value.length > digits) return null;
  return match[1] === '-' && value !== '0' ? `-${value}` : value;
}

function keepText(raw: string, rule: TextRule): string | null {
  const trimmed = raw.trim();
  const text = rule.identifier ? (trimmed === '' ? null : trimmed) : normalizeText(raw);
  if (text === null || text.length <= rule.maxLength) return text;
  if (rule.overflow === 'refuse') throw new Refused('invalid_line');
  // Never cut a character in half: a lone surrogate is no valid JSON text for the database.
  const cut = text.slice(0, rule.maxLength);
  return (/[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut).trimEnd();
}

function keepDecimal(raw: string, rule: DecimalRule): string | null {
  const text = normalizeText(raw);
  if (text === null) return null;
  const decimal = parseIdsDecimal(text);
  if (!decimal) throw new Refused('invalid_line');
  const scaled = scaledIdsDecimal(decimal, rule.scale);
  const aboveMin = rule.minExclusive ? scaled > rule.min : scaled >= rule.min;
  if (!aboveMin || scaled >= rule.max) throw new Refused('invalid_line');
  return text;
}

// xs:date: a real calendar day, with an optional time zone of at most ±14:00.
function isXsDate(text: string): boolean {
  const match = /^(\d{4}-\d{2}-\d{2})(?:Z|[+-](\d{2}):(\d{2}))?$/.exec(text);
  if (!match?.[1] || !isValidIsoDate(match[1])) return false;
  const [, , hours, minutes] = match;
  if (hours === undefined || minutes === undefined) return true;
  return Number(minutes) <= 59 && Number(hours) * 60 + Number(minutes) <= 14 * 60;
}

function keepHeaderValue(raw: string, rule: TextRule | 'week' | 'year' | 'date'): string | null {
  if (typeof rule !== 'string') return keepText(raw, rule);
  const text = normalizeText(raw);
  if (text === null) return null;
  if (rule === 'date') {
    if (!isXsDate(text)) throw new Refused('invalid_line');
    return text;
  }
  const value = readInteger(text, rule === 'week' ? 2 : 4);
  const valid =
    value !== null &&
    !value.startsWith('-') &&
    (rule === 'week' ? Number(value) >= 1 && Number(value) <= 53 : value.length === 4);
  if (!valid) throw new Refused('invalid_line');
  return value;
}

function readFlag(raw: string): boolean {
  const text = normalizeText(raw)?.toLowerCase();
  return text === 'true' || text === 'yes' || text === '1';
}

function readReturnFlag(raw: string | null): ReadBasket['returnKind'] | null {
  const text = raw === null ? null : normalizeText(raw)?.toLowerCase();
  if (text === 'warenkorbrückgabe mit bestellung') return 'bestellt';
  if (text === 'warenkorbrückgabe') return 'warenkorb';
  return null;
}

type DraftLine = Omit<BasketLine, 'articleNumber' | 'quantity' | 'unitCode'> & {
  articleNumber: string | null;
  quantity: string | null;
  unitCode: string | null;
};

const newDraftLine = (): DraftLine => ({
  kind: null,
  articleNumber: null,
  gtin: null,
  quantity: null,
  unitCode: null,
  shortText: null,
  offerPrice: null,
  netPrice: null,
  priceBasis: null,
  vatPercent: null,
  surchargePercent: null,
  technicalClarification: false,
  notice: null,
  errorCode: null,
  errorText: null,
  hasRawMaterialSurcharge: false,
  miscellaneous: false,
});

// The interface requires the article number, the quantity and its unit.
function finishLine({ articleNumber, quantity, unitCode, ...rest }: DraftLine): BasketLine {
  if (articleNumber === null || quantity === null || unitCode === null) throw new Refused('invalid_line');
  return { ...rest, articleNumber, quantity, unitCode };
}

type ReadState = {
  /** Local names of the open elements, root first. */
  stack: string[];
  header: BasketHeader;
  /** The header fields read so far: each appears at most once. */
  seenHeader: Set<string>;
  lines: BasketLine[];
  line: DraftLine | null;
  /** The current line's fields read so far: each appears at most once. */
  seenLine: Set<string>;
  returnFlag: string | null;
  orders: number;
  /** The element whose text is collected, by its depth, and the text so far. */
  capture: { depth: number; text: string } | null;
};

// An own entry only: an element named like an Object.prototype member, such as
// `constructor`, is no field.
function ownEntry<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

const isKeptLineField = (field: string): boolean =>
  ownEntry(LINE_TEXT_FIELDS, field) !== undefined ||
  ownEntry(DECIMAL_FIELDS, field) !== undefined ||
  ownEntry(LINE_FLAG_FIELDS, field) !== undefined ||
  field === 'Fehlercode';

function openBasketElement(state: ReadState, tagName: string): void {
  const { stack } = state;
  stack.push(localName(tagName));
  if (stack.length > MAX_DEPTH) throw new Refused('too_deep');
  const [root, area, section, field] = stack;
  if (root !== ROOT) throw new Refused('not_a_basket');
  if (stack.length === 2 && area === 'Order') {
    state.orders += 1;
    if (state.orders > 1) throw new Refused('malformed');
  }
  if (stack.length === 3 && area === 'Order' && section === 'OrderItem') {
    if (state.lines.length >= MAX_BASKET_LINES) throw new Refused('too_many_lines');
    state.line = newDraftLine();
    state.seenLine = new Set();
    return;
  }
  if (state.capture !== null) return;
  if (stack.length === 3 && area === 'WarenkorbInfo' && section?.toLowerCase() === RETURN_FLAG) {
    state.capture = { depth: stack.length, text: '' };
  } else if (
    stack.length === 4 &&
    area === 'Order' &&
    section === 'OrderInfo' &&
    field &&
    ownEntry(HEADER_FIELDS, field) !== undefined
  ) {
    if (state.seenHeader.has(field)) throw new Refused('malformed');
    state.seenHeader.add(field);
    state.capture = { depth: stack.length, text: '' };
  } else if (stack.length === 4 && area === 'Order' && section === 'OrderItem' && state.line && field) {
    if (field === 'Rohstoffanteil') {
      state.line.hasRawMaterialSurcharge = true;
      return;
    }
    if (!isKeptLineField(field)) return;
    if (state.seenLine.has(field)) throw new Refused('invalid_line');
    state.seenLine.add(field);
    state.capture = { depth: stack.length, text: '' };
  }
}

function keepLineField(line: DraftLine, field: string, raw: string): void {
  const text = ownEntry(LINE_TEXT_FIELDS, field);
  const decimal = ownEntry(DECIMAL_FIELDS, field);
  const flag = ownEntry(LINE_FLAG_FIELDS, field);
  if (text) line[text.key] = keepText(raw, text.rule);
  else if (decimal) line[decimal.key] = keepDecimal(raw, decimal.rule);
  else if (flag) line[flag] = readFlag(raw);
  else if (field === 'Fehlercode') {
    const text = normalizeText(raw);
    const code = text === null ? null : readInteger(text, 9);
    if (text !== null && code === null) throw new Refused('invalid_line');
    line.errorCode = code;
  }
}

function closeBasketElement(state: ReadState): void {
  const { stack } = state;
  const [, area, section, field] = stack;
  if (state.capture !== null && state.capture.depth === stack.length) {
    const raw = state.capture.text;
    state.capture = null;
    if (area === 'WarenkorbInfo') {
      state.returnFlag = raw;
    } else if (section === 'OrderInfo' && field) {
      const target = ownEntry(HEADER_FIELDS, field);
      if (target) state.header[target.key] = keepHeaderValue(raw, target.rule);
    } else if (section === 'OrderItem' && state.line && field) {
      keepLineField(state.line, field, raw);
    }
  }
  if (stack.length === 3 && area === 'Order' && section === 'OrderItem' && state.line) {
    state.lines.push(finishLine(state.line));
    state.line = null;
  }
  stack.pop();
}

/** The kept content of one basket document, or a fixed refusal code. */
export function readBasketXml(
  xml: string,
): { ok: true; basket: ReadBasket } | { ok: false; refusal: BasketRefusal } {
  if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) return { ok: false, refusal: 'dtd' };
  const state: ReadState = {
    stack: [],
    header: {
      supplierOrderNumber: null,
      kommission: null,
      deliveryDate: null,
      deliveryWeek: null,
      deliveryYear: null,
      modeOfShipment: null,
      driverNote: null,
    },
    seenHeader: new Set(),
    lines: [],
    line: null,
    seenLine: new Set(),
    returnFlag: null,
    orders: 0,
    capture: null,
  };
  // Only a field's own text counts: an element nested in it, such as a Langtext, is dropped.
  const collect = (text: string) => {
    if (state.capture !== null && state.capture.depth === state.stack.length) state.capture.text += text;
  };

  const parser = new SaxesParser({ xmlns: false });
  parser.on('doctype', () => {
    throw new Refused('dtd');
  });
  parser.on('opentag', (tag) => openBasketElement(state, tag.name));
  parser.on('text', collect);
  parser.on('cdata', collect);
  parser.on('closetag', () => closeBasketElement(state));
  try {
    parser.write(xml).close();
  } catch (error) {
    return { ok: false, refusal: error instanceof Refused ? error.refusal : 'malformed' };
  }
  if (state.orders !== 1) return { ok: false, refusal: 'not_a_basket' };
  const returnKind = readReturnFlag(state.returnFlag);
  return {
    ok: true,
    basket: {
      returnKind: returnKind ?? 'warenkorb',
      returnFlagMissing: returnKind === null,
      header: state.header,
      lines: state.lines,
    },
  };
}
