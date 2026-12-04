import { layoutOf, redactedText, type LayoutCell, type Layout, type Row, type RowWord } from './layout';
import { FIELD_LABELS, isHeaderRow, labelKey, NAME_LABELS, TOTAL_WORDS } from './labels';
import { boxOf, type PageBox, type ExtractedDocument } from './types';

// The structure of one document, built only from redacted tokens: a type
// guess, layout blocks, field labels with value shapes, and tables with
// their columns and the shapes beneath them.

const DOCUMENT_TYPES = [
  'angebot',
  'rechnung',
  'regiebericht',
  'wartungsvertrag',
  'ausschreibung',
  'kundenliste',
] as const;

/**
 * A document's type guess. Exported for the synthetic fixtures in lib/testing.
 *
 * @internal
 */
export type DocumentType = (typeof DOCUMENT_TYPES)[number] | 'unbekannt';

// A title word scores 3, a supporting word 1; each counts once per document.
const TYPE_KEYWORDS: Record<(typeof DOCUMENT_TYPES)[number], string> = {
  angebot:
    'angebot:3 kostenvoranschlag:3 angebotsnummer angebotsdatum angebotssumme bindefrist angebotsgültigkeit',
  rechnung:
    'rechnung:3 schlussrechnung:3 abschlagsrechnung:3 rechnungsnummer rechnungsdatum rechnungsbetrag zahlungsziel leistungsdatum fällig',
  regiebericht:
    'regiebericht:3 stundenbericht:3 arbeitsnachweis:3 arbeitsbericht:3 stundenzettel:3 arbeitszeit gesamtstunden monteur pause',
  wartungsvertrag:
    'wartungsvertrag:3 vertragsbeginn laufzeit kündigung kündigungsfrist intervall wartungsintervall vertragsnummer vertragspartner',
  ausschreibung:
    'ausschreibung:3 leistungsverzeichnis:3 submission vergabenummer einheitspreis ordnungszahl oz kurztext langtext bieter angebotsabgabe',
  kundenliste: 'kundenliste:3 kundennummer kunden-nr. kd.-nr. vorname nachname telefon e-mail plz',
};

type ShapeCount = { shape: string; count: number };
type FieldStat = { label: string; count: number; shapes: ShapeCount[] };
type TableColumn = { label: string; x0: number; x1: number; shapes: ShapeCount[] };
type TableStat = { page: number; box: PageBox; rows: number; columns: TableColumn[] };
type TypeGuess = { type: DocumentType; score: number; scores: Record<string, number> };

const keptKeys = (cell: LayoutCell) =>
  cell.words.filter((word) => word.redacted.kept).map((word) => labelKey(word.redacted.text));
const shapeOf = (text: string) => (text.length > 60 ? `${text.slice(0, 60)}…` : text);

function countShapes(shapes: readonly string[]): ShapeCount[] {
  const counts = new Map<string, number>();
  for (const shape of shapes) counts.set(shape, (counts.get(shape) ?? 0) + 1);
  return [...counts]
    .map(([shape, count]) => ({ shape, count }))
    .sort((first, second) => second.count - first.count || first.shape.localeCompare(second.shape));
}

/** The document type whose keywords score highest; a tie or no keyword is `unbekannt`. */
function guessType(rows: readonly Row[]): TypeGuess {
  const present = new Set(rows.flatMap((row) => row.cells.flatMap(keptKeys)));
  const scores: Record<string, number> = {};
  for (const type of DOCUMENT_TYPES) {
    scores[type] = TYPE_KEYWORDS[type].split(' ').reduce((sum, entry) => {
      const [word = '', weight = '1'] = entry.split(':');
      return present.has(word) ? sum + Number(weight) : sum;
    }, 0);
  }
  const ranked = Object.entries(scores).sort((first, second) => second[1] - first[1]);
  const [best, second] = ranked;
  const type = DOCUMENT_TYPES.find((candidate) => candidate === best?.[0]);
  if (type === undefined || best === undefined || best[1] === 0 || best[1] === second?.[1])
    return { type: 'unbekannt', score: 0, scores };
  return { type, score: best[1], scores };
}

const isLabel = (word: RowWord) => word.redacted.kept && FIELD_LABELS.has(labelKey(word.redacted.text));
const hasColon = (word: RowWord) => /:\W*$/u.test(word.redacted.text);

/** Masks every word an allow-list kept in a value that names someone („Firma: Holz Bau“). */
function maskNames(words: readonly RowWord[]): void {
  for (const { redacted } of words.filter((word) => word.redacted.kept)) {
    redacted.text = '[NAME?]';
    redacted.kept = false;
  }
}

/** The value after the field label at this place, or null when the word starts no field. */
function fieldValue(row: Row, cellIndex: number, wordIndex: number): RowWord[] | null {
  const cell = row.cells[cellIndex];
  const word = cell?.words[wordIndex];
  if (cell === undefined || word === undefined || !isLabel(word)) return null;
  // pdftotext may emit the colon as a word of its own: „Firma :“.
  const loneColon = cell.words[wordIndex + 1]?.redacted.text === ':';
  const rest = cell.words.slice(wordIndex + (loneColon ? 2 : 1));
  // …or as a cell of its own: „Firma   :   Anlage Material Service Rohr“.
  const colonCell =
    rest.length === 0 && row.cells[cellIndex + 1]?.words.map((next) => next.redacted.text).join('') === ':';
  const valueWords = rest.length > 0 ? rest : (row.cells[cellIndex + (colonCell ? 2 : 1)]?.words ?? []);
  // A name value ends only at a label with its own colon: „Firma: Rohr Material Wasser“ is one name.
  const endsValue = NAME_LABELS.has(labelKey(word.redacted.text))
    ? (next: RowWord, index: number) =>
        isLabel(next) && (hasColon(next) || valueWords[index + 1]?.redacted.text === ':')
    : isLabel;
  const end = valueWords.findIndex(endsValue);
  const value = end === -1 ? valueWords : valueWords.slice(0, end);
  // Without a colon, a label needs a redacted value: "Datum Monteur" is not a field.
  const colon = loneColon || colonCell || hasColon(word);
  return value.length === 0 || (!colon && value[0]?.redacted.kept === true) ? null : value;
}

/**
 * Known labels followed by a colon or by a value on the same row, with the
 * shapes of their values. The values of name, company and place fields are
 * masked in the document as they are found.
 */
function fieldStats(rows: readonly Row[]): FieldStat[] {
  const values = new Map<string, { label: string; shapes: string[] }>();
  for (const row of rows.filter((candidate) => !isHeader(candidate))) {
    row.cells.forEach((cell, cellIndex) => {
      cell.words.forEach((word, wordIndex) => {
        const value = fieldValue(row, cellIndex, wordIndex);
        if (value === null) return;
        const key = labelKey(word.redacted.text);
        if (NAME_LABELS.has(key)) maskNames(value);
        const entry = values.get(key) ?? { label: word.redacted.text.replace(/:$/, ''), shapes: [] };
        entry.shapes.push(shapeOf(redactedText(value)));
        values.set(key, entry);
      });
    });
  }
  return [...values.values()]
    .map(({ label, shapes }) => ({ label, count: shapes.length, shapes: countShapes(shapes) }))
    .sort((first, second) => first.label.localeCompare(second.label, 'de'));
}

function isHeader(row: Row): boolean {
  return isHeaderRow(
    row.cells
      .flatMap((cell) => cell.words)
      .map((word) => ({ text: word.redacted.text, canLabel: word.redacted.kept })),
  );
}

/** A gap, a new header or a row that opens with a field ends a table. */
const endsTable = (row: Row, above: Row, header: Row) =>
  row.box[1] - above.box[3] > 2 * header.wordHeight ||
  isHeader(row) ||
  // A row that opens with a field and fills few columns is a field („Datum   12.12.2026“,
  // „Zahlungsziel: 14 Tage“); one that fills its columns is an item („Material: Rohr | 3 | Stk“),
  // and a label inside a cell („Hinweis: anrufen“) is part of its item.
  (fieldValue(row, 0, 0) !== null && row.cells.length < Math.max(2, header.cells.length / 2));

const AMOUNT = /\[(?:BETRAG|PROZENT|ZAHL-\d+)\]/u;
const TOTAL_COMPANIONS = new Set(['eur', 'inkl.']);

/**
 * A totals row opens with a totals word, holds an amount, and holds nothing
 * else but totals words, EUR, inkl. and amounts: „Netto   4.764,80 €“, not
 * „Netto   Bogen   0123 456789“.
 */
function isTotalsRow(row: Row): boolean {
  const words = row.cells.flatMap((cell) => cell.words).filter((word) => word.redacted.counted);
  const isTotal = (word: RowWord) => word.redacted.kept && TOTAL_WORDS.has(labelKey(word.redacted.text));
  const isAmount = (word: RowWord) => !word.redacted.kept && AMOUNT.test(word.redacted.text);
  return (
    words[0] !== undefined &&
    isTotal(words[0]) &&
    words.some(isAmount) &&
    words.every(
      (word) =>
        isTotal(word) ||
        isAmount(word) ||
        (word.redacted.kept && TOTAL_COMPANIONS.has(labelKey(word.redacted.text))),
    )
  );
}

/**
 * Tables: a header row of label words, and the rows beneath whose cells each
 * fit one column, until a gap, a header or a field row. A one-cell row
 * continues the row above and is not counted. Counting stops at a totals row
 * and at the first row that does not fit; masking does not: every cell that
 * reaches into a name or place column is masked to the table's end.
 */
function tableStats(layout: Layout): { tables: TableStat[]; tableRows: Set<Row> } {
  const tables: TableStat[] = [];
  const tableRows = new Set<Row>();
  layout.rows.forEach((header, headerIndex) => {
    if (!isHeader(header)) return;
    const slack = header.wordHeight;
    // A column reaches from the middle of the gap before its label to the next label's start.
    const bounds = header.cells.map((cell, index) => {
      const previous = header.cells[index - 1];
      const next = header.cells[index + 1];
      return {
        start: previous === undefined ? -Infinity : (previous.box[2] + cell.box[0]) / 2 - slack,
        end: next === undefined ? Infinity : next.box[0],
      };
    });
    const columnOf = (cell: LayoutCell) =>
      bounds.findIndex((bound) => cell.box[0] >= bound.start && cell.box[2] <= bound.end);
    const nameBounds = bounds.filter((_, index) =>
      (header.cells[index]?.words ?? []).some(
        (word) => word.redacted.kept && NAME_LABELS.has(labelKey(word.redacted.text)),
      ),
    );
    const shapes: string[][] = header.cells.map(() => []);
    let rows = 0;
    let counting = true;
    let above = header;
    for (const row of layout.rows.slice(headerIndex + 1)) {
      if (row.page !== header.page || endsTable(row, above, header)) break;
      above = row;
      // Before the masking below, which may hide its totals word.
      const totals = isTotalsRow(row);
      for (const cell of row.cells)
        if (nameBounds.some((bound) => cell.box[2] > bound.start && cell.box[0] < bound.end))
          maskNames(cell.words);
      const columns = row.cells.map(columnOf);
      if (totals || columns.some((column) => column === -1)) counting = false;
      if (!counting) continue;
      tableRows.add(row);
      columns.forEach((column, index) => {
        if (row.cells.length > 1) shapes[column]?.push(shapeOf(redactedText(row.cells[index]?.words ?? [])));
      });
      if (row.cells.length > 1) rows += 1;
    }
    tables.push({
      page: header.page,
      box: header.box,
      rows,
      columns: header.cells.map((cell, index) => ({
        label: redactedText(cell.words),
        x0: cell.box[0],
        x1: cell.box[2],
        shapes: countShapes(shapes[index] ?? []).slice(0, 5),
      })),
    });
  });
  return { tables, tableRows };
}

export type DocumentStructure = {
  kind: ExtractedDocument['kind'];
  pages: number;
  words: number;
  keptShare: number;
  typeGuess: TypeGuess;
  ocr: {
    pages: { page: number; rotation: number; rotationConfidence: number | null }[];
    meanConfidence: number | null;
    medianConfidence: number | null;
  } | null;
  blocks: { page: number; box: PageBox; text: string }[];
  fields: FieldStat[];
  tables: TableStat[];
  redactedText: string;
};

// A fraction rounded, so no number the probe writes has eight digits in a
// row: the self-check reads „0.0645161290“ as the phone number „0645 161290“.
const roundTo = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

function ocrSummary(document: ExtractedDocument): DocumentStructure['ocr'] {
  const ocrPages = document.pages.filter((page) => page.ocr !== null);
  if (ocrPages.length === 0) return null;
  const confidences = ocrPages
    .flatMap((page) => page.blocks.flatMap((block) => block.lines.flatMap((line) => line.words)))
    .flatMap((word) => (word.confidence === null ? [] : [word.confidence]))
    .sort((first, second) => first - second);
  return {
    pages: ocrPages.map((page) => {
      const rotationConfidence = page.ocr?.rotationConfidence ?? null;
      return {
        page: page.number,
        rotation: page.ocr?.rotation ?? 0,
        rotationConfidence: rotationConfidence === null ? null : roundTo(rotationConfidence, 2),
      };
    }),
    meanConfidence:
      confidences.length === 0
        ? null
        : roundTo(confidences.reduce((sum, value) => sum + value, 0) / confidences.length, 1),
    medianConfidence:
      confidences.length === 0 ? null : roundTo(confidences[Math.floor(confidences.length / 2)] ?? 0, 1),
  };
}

const roundBox = (box: PageBox): PageBox => [
  Math.round(box[0]),
  Math.round(box[1]),
  Math.round(box[2]),
  Math.round(box[3]),
];

/** The redacted structure of one extracted document. */
export function analyzeDocument(document: ExtractedDocument): DocumentStructure {
  const layout = layoutOf(document);
  // Tables and fields mask name values in the layout, so they come before any text is taken from it.
  const { tables, tableRows } = tableStats(layout);
  // A table's own rows hold items, not fields: „Material | 3 | Stk“.
  const fields = fieldStats(layout.rows.filter((row) => !tableRows.has(row)));
  const tokens = [...layout.redactedWords.values()].filter((token) => token.counted);
  const blocks = document.pages.flatMap((page) =>
    page.blocks.map((block) => {
      const words = block.lines.flatMap((line) => line.words);
      const text = block.lines
        .map((line) =>
          line.words
            .map((word) => layout.redactedWords.get(word)?.text ?? '')
            .filter((part) => part !== '')
            .join(' '),
        )
        .join('\n');
      return { page: page.number, box: roundBox(boxOf(words.map((word) => word.box))), text };
    }),
  );
  let text = '';
  let page = 0;
  for (const row of layout.rows) {
    if (row.page !== page) text += `${page === 0 ? '' : '\n'}--- page ${row.page} ---\n`;
    page = row.page;
    text += `${row.cells.map((cell) => redactedText(cell.words)).join('   ')}\n`;
  }
  return {
    kind: document.kind,
    pages: document.pages.length,
    words: tokens.length,
    keptShare:
      tokens.length === 0 ? 0 : roundTo(tokens.filter((token) => token.kept).length / tokens.length, 3),
    typeGuess: guessType(layout.rows),
    ocr: ocrSummary(document),
    blocks,
    fields,
    tables: tables.map((table) => ({
      ...table,
      box: roundBox(table.box),
      columns: table.columns.map((column) => ({
        ...column,
        x0: Math.round(column.x0),
        x1: Math.round(column.x1),
      })),
    })),
    redactedText: text,
  };
}
