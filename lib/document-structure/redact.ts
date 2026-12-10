import { PHONE_SHAPE } from '../export-profile/personal-data';
import { ALLOW_LIST_ENTRIES } from './allow-list';
import { DENY_LIST_ENTRIES } from './deny-list';
import { FIELD_LABELS, isHeaderRow, labelKey, TABLE_HEADER_WORDS } from './labels';

// Allow-list redaction of extracted words. Every token becomes a typed
// placeholder unless it is a reviewed allow-list word; a name deny-list wins
// over the allow-list; contact, bank and address shapes are blanked first,
// whatever their words. The input is the words of each visual row in reading
// order; the output has one token per input word, so positions survive.

/** `text` is '' for a word absorbed into the placeholder of the word before it. */
export type RedactedToken = { text: string; kept: boolean; counted: boolean };

const normalizeWord = (word: string): string => word.normalize('NFC').toLocaleLowerCase('de');
const ALLOWED = new Set(ALLOW_LIST_ENTRIES.map(normalizeWord));
const DENIED = new Set(DENY_LIST_ENTRIES.map(normalizeWord));

/** True when the word is on the allow-list and neither it nor a hyphen part is on the deny-list. */
export function isAllowedWord(word: string): boolean {
  const normalized = normalizeWord(word);
  const forms =
    normalized.length > 1 && normalized.endsWith('.') ? [normalized, normalized.slice(0, -1)] : [normalized];
  const parts = (forms.at(-1) ?? '').split('-');
  if (forms.some((form) => DENIED.has(form)) || parts.some((part) => DENIED.has(part))) return false;
  if (forms.some((form) => ALLOWED.has(form))) return true;
  return parts.length > 1 && parts.every((part) => ALLOWED.has(part));
}

const SUFFIX =
  '(?:[Ss]tra(?:ß|ss)e|[Ss]tr\\.|[Ww]eg|[Gg]asse|[Pp]latz|[Aa]llee|[Rr]ing|[Dd]amm|[Uu]fer|[Cc]haussee)';
const HOUSE_NUMBER = '\\s*\\d{1,4}(?:\\s?[a-zA-Z](?!\\p{L}))?(?:\\s?[-/–]\\s?\\d{1,4}[a-zA-Z]?)?(?!\\p{N})';

const SHAPES: readonly (readonly [string, RegExp])[] = [
  ['[EMAIL]', /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu],
  [
    '[URL]',
    /(?:https?:\/\/|www\.)\S+|(?<![\p{L}\p{N}@.-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:de|com|net|org|eu|info|biz|at|ch|io|app|online|shop)(?![\p{L}\p{N}])(?:\/\S*)?/gu,
  ],
  ['[IBAN]', /(?<![\p{L}\p{N}])[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?(?![\p{L}\p{N}])/gu],
  // Every number the self-check calls a phone number, and the wider forms below.
  ['[TELEFON]', PHONE_SHAPE],
  // Any country code, a „(0)“, a dash or a run of short groups with six digits at least.
  [
    '[TELEFON]',
    /(?:\+\s?\d{1,3}|\(0\d{2,5}\)|(?<![\p{L}\p{N}])0\d{1,5})[\s/()–-]*\d[\d\s/()–-]{4,}\d(?!\p{N})/gu,
  ],
  [
    '[ADRESSE]',
    new RegExp(
      `(?<![\\p{L}\\p{N}])(?:\\p{Lu}[\\p{L}\\p{M}-]*\\s+${SUFFIX}|[\\p{L}\\p{M}-]*${SUFFIX})${HOUSE_NUMBER}`,
      'gu',
    ),
  ],
];

// Salutations, addressee markers and the labels of name fields: the words after them name someone.
const MARKERS = new Set(
  (
    'herr herrn hr. frau fr. familie fam. firma ansprechpartner ansprechpartnerin inhaber inhaberin monteur ' +
    'techniker unterschrift gez. name vorname nachname kunde kundin auftraggeber bauherr bauherrin eigentümer ' +
    'mieter empfänger rechnungsempfänger mitarbeiter mitarbeiterin bearbeiter sachbearbeiter ort ' +
    'geschäftsführer geschäftsführerin'
  ).split(' '),
);
const TWO_WORD_MARKERS = new Set(['z. hd.', 'zu händen']);
const TITLES = new Set(['dr.', 'prof.', 'ing.', 'dipl.', 'dipl.-ing.']);
const NAMES_AFTER_MARKER = 3;

const DATE = /^(?:\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2})$/;
const TIME = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const MONEY = /^[-+]?(?:€|EUR)?(?:\d{1,3}(?:\.\d{3})+|\d+),(?:\d{2}|-)(?:€|EUR)?$/;
const PERCENT = /^\d{1,3}(?:,\d{1,2})?%$/;
const LEADING = /^[([{"'„“”‚‘’«»]+/;
// Punctuation the probe shows as it is. Any other symbol (Ⓜ, emoji, a control) becomes a placeholder.
const SAFE_PUNCTUATION = /^[\s.,;:!?\-–—/\\()[\]{}"'„“”‚‘’«»&+*#%€$§°·…_=<>|~^@]*$/u;
const TRAILING = /[)\]}"'„“”‚‘’«»,;:!?]+$/;

type Parts = { leading: string; core: string; trailing: string };

function split(token: string): Parts {
  const leading = LEADING.exec(token)?.[0] ?? '';
  const rest = token.slice(leading.length);
  let trailing = TRAILING.exec(rest)?.[0] ?? '';
  let core = rest.slice(0, rest.length - trailing.length);
  // A full stop after a number ends the sentence; after a word it may be part of it (Str., Pos.).
  if (core.length > 1 && core.endsWith('.') && !/\p{L}/u.test(core)) {
    core = core.slice(0, -1);
    trailing = `.${trailing}`;
  }
  return { leading, core, trailing };
}

/**
 * A value as its shape: every letter A, every digit 9, whitespace a space,
 * plain punctuation kept, any other character ?. It tells only which
 * characters are letters, digits or punctuation.
 */
export function characterShape(value: string): string {
  return [...value]
    .map((character) =>
      /\p{L}/u.test(character)
        ? 'A'
        : /\p{N}/u.test(character)
          ? '9'
          : /\s/u.test(character)
            ? ' '
            : SAFE_PUNCTUATION.test(character)
              ? character
              : '?',
    )
    .join('');
}

/** An order or customer code as its shape. */
function codeShape(core: string): string {
  const shape = characterShape(core.replace(/\s/gu, ''));
  return `[CODE:${shape.length > 24 ? `${shape.slice(0, 24)}…` : shape}]`;
}

function numberPlaceholder(core: string): string {
  if (DATE.test(core)) return '[DATUM]';
  if (TIME.test(core)) return '[UHRZEIT]';
  if (MONEY.test(core)) return '[BETRAG]';
  if (PERCENT.test(core)) return '[PROZENT]';
  return /^\d+$/.test(core) ? `[ZAHL-${core.length}]` : codeShape(core);
}

const isNameCandidate = (core: string) => /^\p{L}/u.test(core) && !/\p{N}/u.test(core);
const hasValue = (text: string) => !SAFE_PUNCTUATION.test(text);
const startsUpper = (core: string) => /^\p{Lu}/u.test(core);

/** Whether a name after a marker ends at this token: a comma or colon, or a sentence's full stop. */
function endsNameRun({ core, trailing }: Parts): boolean {
  if (trailing !== '') return true;
  const normalized = normalizeWord(core);
  return normalized.endsWith('.') && normalized.length > 3 && !TITLES.has(normalized);
}

type ShapeHit = { first: number; last: number; text: string };
type ShapePart = { placeholder: string; start: number; end: number };
type ShapeSpan = { first: number; last: number; parts: ShapePart[] };

const clashes = (one: ShapePart, other: ShapePart) => one.start < other.end && other.start < one.end;

/**
 * The contact, bank and address spans of one row, each a token range with
 * its placeholders. Values that share a token without sharing a character
 * keep a placeholder each („info@example.test,+49 1234567“). A match over
 * another's characters is that value again: a phone match extends a phone
 * span („0123 4567 – 89“) or cuts the tail of another value, any other
 * is dropped.
 */
function shapeHits(tokens: readonly string[]): ShapeHit[] {
  const starts: number[] = [];
  let line = '';
  for (const token of tokens) {
    starts.push(line.length + (line === '' ? 0 : 1));
    line = line === '' ? token : `${line} ${token}`;
  }
  const tokenAt = (offset: number) => starts.findLastIndex((start) => start <= offset);
  let spans: ShapeSpan[] = [];
  for (const [placeholder, pattern] of SHAPES) {
    for (const match of line.normalize('NFC').matchAll(pattern)) {
      if (pattern !== PHONE_SHAPE && placeholder === '[TELEFON]' && (match[0].match(/\d/g) ?? []).length < 6)
        continue;
      const part = { placeholder, start: match.index, end: match.index + match[0].length };
      const first = tokenAt(part.start);
      const last = tokenAt(part.end - 1);
      const overlapping = spans.filter((span) => span.first <= last && first <= span.last);
      const others = overlapping.flatMap((span) => span.parts);
      const clashing = others.filter((other) => clashes(other, part));
      const isPhone = placeholder === '[TELEFON]';
      // A phone number glued to another value's tail, with no space before it and running past
      // its end, cuts that value short: „www.example.test,+49 1234567“. One that starts a token
      // (an IBAN) or ends inside the value (info+491234567@example.test) is part of it.
      const glued = isPhone && (starts[first] ?? 0) < part.start;
      const cut = clashing.filter(
        (other) =>
          glued && other.placeholder !== placeholder && other.start < part.start && other.end < part.end,
      );
      const extended = clashing.filter((other) => isPhone && other.placeholder === placeholder);
      if (cut.length + extended.length < clashing.length) continue;
      for (const other of cut) {
        other.end = part.start;
        while (other.end > other.start + 1 && SAFE_PUNCTUATION.test(line.charAt(other.end - 1)))
          other.end -= 1;
      }
      const merged = {
        placeholder,
        start: Math.min(part.start, ...extended.map((other) => other.start)),
        end: Math.max(part.end, ...extended.map((other) => other.end)),
      };
      spans = [
        ...spans.filter((span) => !overlapping.includes(span)),
        {
          first: Math.min(first, ...overlapping.map((span) => span.first)),
          last: Math.max(last, ...overlapping.map((span) => span.last)),
          parts: [...others.filter((other) => !extended.includes(other)), merged].sort(
            (one, other) => one.start - other.start,
          ),
        },
      ];
    }
  }
  const keep = (edge: string) => (SAFE_PUNCTUATION.test(edge) ? edge : '');
  return spans.map(({ first, last, parts }) => {
    let text = '';
    let cursor = starts[first] ?? 0;
    for (const part of parts) {
      text += `${keep(line.slice(cursor, part.start))}${part.placeholder}`;
      cursor = part.end;
    }
    text += keep(line.slice(cursor, (starts[last] ?? 0) + (tokens[last] ?? '').length));
    return { first, last, text };
  });
}

/** A five-digit number and the capitalized word after it in the same cell. */
function plzAndOrt(tokens: readonly string[], index: number, nextInCell: boolean): boolean {
  const next = tokens[index + 1];
  if (next === undefined || !nextInCell || !/^\d{5}$/.test(split(tokens[index] ?? '').core)) return false;
  const { core } = split(next);
  // Stricter than an allow-list check: „12345 Bogen“ is a place even though Bogen is a trade word.
  // Only a label is no place: „10023 Pos.“.
  const key = labelKey(core);
  return startsUpper(core) && isNameCandidate(core) && !FIELD_LABELS.has(key) && !TABLE_HEADER_WORDS.has(key);
}

type RowState = { namesLeft: number };

function redactRow(cells: readonly (readonly string[])[], state: RowState): RedactedToken[] {
  const tokens = cells.flat();
  const out: (RedactedToken | undefined)[] = tokens.map(() => undefined);
  const cellStarts: number[] = [];
  for (const cell of cells) {
    const offset =
      cellStarts.length === 0 ? 0 : (cellStarts.at(-1) ?? 0) + (cells[cellStarts.length - 1]?.length ?? 0);
    cellStarts.push(offset);
    // A shape never spans a wide gap: two number columns are not one phone number.
    for (const hit of shapeHits(cell)) {
      for (let index = hit.first; index <= hit.last; index += 1)
        out[offset + index] = {
          text: index === hit.first ? hit.text : '',
          kept: false,
          counted: /[\p{L}\p{N}]/u.test(cell[index] ?? ''),
        };
    }
  }
  // A name run crosses a gap („Firma:   Material Rohr“), except in a table header („Monteur   von“).
  const headerRow = isHeaderRow(tokens.map((token) => ({ text: token, canLabel: true })));
  if (headerRow) state.namesLeft = 0;
  let previous = '';
  tokens.forEach((token, index) => {
    const nextInCell = !cellStarts.includes(index + 1);
    if (out[index] !== undefined) state.namesLeft = 0;
    else out[index] = redactToken({ tokens, index, previous, nextInCell }, state, out);
    previous = normalizeWord(split(token).core);
    if (headerRow && !nextInCell) state.namesLeft = 0;
  });
  return out.map((token) => token ?? { text: '', kept: false, counted: false });
}

type TokenContext = { tokens: readonly string[]; index: number; previous: string; nextInCell: boolean };

function redactToken(
  { tokens, index, previous, nextInCell }: TokenContext,
  state: RowState,
  out: (RedactedToken | undefined)[],
): RedactedToken {
  const token = tokens[index] ?? '';
  const parts = split(token);
  const counted = /[\p{L}\p{N}]/u.test(parts.core);
  const wrap = (text: string, kept = false): RedactedToken => ({
    text: `${parts.leading}${text}${parts.trailing}`,
    kept,
    counted,
  });
  const normalized = normalizeWord(parts.core);
  const isMarker = MARKERS.has(normalized) || TWO_WORD_MARKERS.has(`${previous} ${normalized}`);
  // Only a next token no contact or address shape claimed: „12345 Lindenweg 12“ is no PLZ and Ort.
  if (out[index + 1] === undefined && plzAndOrt(tokens, index, nextInCell)) {
    const next = split(tokens[index + 1] ?? '');
    out[index + 1] = { text: `${next.leading}[ORT]${next.trailing}`, kept: false, counted: true };
    state.namesLeft = 0;
    return wrap('[PLZ]');
  }
  if (!counted)
    return hasValue(token)
      ? { text: '[ZEICHEN]', kept: false, counted: true }
      : { text: token, kept: false, counted: false };
  if (!isNameCandidate(parts.core)) {
    state.namesLeft = 0;
    // A reviewed unit with a digit or superscript (CO2, m³) stays; any other is a code.
    const unit = /^\p{L}/u.test(parts.core) && isAllowedWord(parts.core);
    return unit ? wrap(parts.core, true) : wrap(numberPlaceholder(parts.core));
  }
  // A field label with its own colon ends a name, in its row or the next: „Firma: Holz“ / „Datum: …“.
  const ownColon = parts.trailing.includes(':') || tokens[index + 1] === ':';
  if (state.namesLeft > 0 && !(ownColon && FIELD_LABELS.has(labelKey(parts.core)))) {
    // A marker inside a name is part of it and starts the count again: „Name:   Kunde Rohr“.
    state.namesLeft = endsNameRun(parts) ? 0 : isMarker ? NAMES_AFTER_MARKER : state.namesLeft - 1;
    return wrap('[NAME?]');
  }
  const allowed = isAllowedWord(parts.core);
  // „Ort, Datum“ under a signature line: a marker closed by a comma names no one.
  state.namesLeft = isMarker && !/[,;]/.test(parts.trailing) ? NAMES_AFTER_MARKER : 0;
  return wrap(allowed ? parts.core : startsUpper(parts.core) ? '[NAME?]' : '[WORT]', allowed);
}

/** A row of words, split into the cells a wide gap separates. */
export type TokenRow = readonly (readonly string[])[];

/**
 * Redacts rows of words. A marker (Herr, Frau, Firma, Monteur, gez. …) turns
 * up to three following words into [NAME?], allow-listed or not, until a
 * comma, colon or full stop, across wide gaps and rows except into or
 * within a table header row.
 */
export function redactRows(rows: readonly TokenRow[]): RedactedToken[][] {
  const state: RowState = { namesLeft: 0 };
  return rows.map((row) =>
    redactRow(
      row.map((cell) => cell.map((token) => token.normalize('NFC'))),
      state,
    ),
  );
}
