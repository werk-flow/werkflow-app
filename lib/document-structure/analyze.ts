import { layoutOf, redactedText, type Cell, type Layout, type Row, type RowWord } from './layout';
import { boxOf, type Box, type ExtractedDocument } from './types';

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

const FIELD_LABELS = new Set(
  (
    'kundennummer kunden-nr. kd.-nr. rechnungsnummer rechnungs-nr. angebotsnummer angebots-nr. auftragsnummer auftrags-nr. ' +
    'vertragsnummer objektnummer datum rechnungsdatum angebotsdatum leistungsdatum telefon tel. fax mobil e-mail email ' +
    'iban bic ust-idnr. steuernummer zahlungsziel laufzeit intervall vertragsbeginn kündigungsfrist monteur ansprechpartner ' +
    'baustelle bauvorhaben objekt anlage seite uhrzeit arbeitszeit vergabenummer bindefrist kunde'
  ).split(' '),
);

const TABLE_HEADER_WORDS = new Set(
  (
    'pos. pos position menge einheit me bezeichnung beschreibung artikel artikelnummer art.-nr. einzelpreis ep ' +
    'gesamtpreis gp betrag preis summe name vorname nachname firma anschrift adresse straße str. plz ort telefon tel. ' +
    'e-mail email kundennummer kunden-nr. kd.-nr. nr. datum uhrzeit von bis pause std. std stunden arbeitszeit ' +
    'mitarbeiter monteur leistung material stk oz kurztext langtext einheitspreis mobil bemerkung objekt anlage ' +
    'intervall typ hersteller baujahr kunde'
  ).split(' '),
);

type ShapeCount = { shape: string; count: number };
type FieldStat = { label: string; count: number; shapes: ShapeCount[] };
type TableColumn = { label: string; x0: number; x1: number; shapes: ShapeCount[] };
type TableStat = { page: number; box: Box; rows: number; columns: TableColumn[] };
type TypeGuess = { type: DocumentType; score: number; scores: Record<string, number> };

const keyOf = (text: string) => text.toLocaleLowerCase('de').replace(/[^\p{L}\p{N}.-]+$/u, '');
const keptKeys = (cell: Cell) =>
  cell.words.filter((word) => word.redacted.kept).map((word) => keyOf(word.redacted.text));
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

const isLabel = (word: RowWord) =>
  word.redacted.kept && (word.redacted.text.endsWith(':') || FIELD_LABELS.has(keyOf(word.redacted.text)));

/** Labels followed by a colon or by a value on the same row, with the shapes of their values. */
function fieldStats(rows: readonly Row[]): FieldStat[] {
  const values = new Map<string, { label: string; shapes: string[] }>();
  for (const row of rows.filter((candidate) => !isHeader(candidate))) {
    row.cells.forEach((cell, cellIndex) => {
      cell.words.forEach((word, wordIndex) => {
        if (!isLabel(word)) return;
        const rest = cell.words.slice(wordIndex + 1);
        const valueWords = rest.length > 0 ? rest : (row.cells[cellIndex + 1]?.words ?? []);
        const end = valueWords.findIndex(isLabel);
        const value = end === -1 ? valueWords : valueWords.slice(0, end);
        // Without a colon, a label needs a redacted value: "Datum Monteur" is not a field.
        if (value.length === 0 || (!word.redacted.text.endsWith(':') && value[0]?.redacted.kept === true))
          return;
        const key = keyOf(word.redacted.text);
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
  const words = row.cells.flatMap((cell) => cell.words).filter((word) => word.redacted.counted);
  const headerWords = words.filter(
    (word) => word.redacted.kept && TABLE_HEADER_WORDS.has(keyOf(word.redacted.text)),
  );
  return headerWords.length >= 3 && headerWords.length >= 0.6 * words.length;
}

/** Tables: a header row of label words, and the rows beneath whose cells each fit one column. */
function tableStats(layout: Layout): TableStat[] {
  const tables: TableStat[] = [];
  const slack = layout.wordHeight;
  layout.rows.forEach((header, headerIndex) => {
    if (!isHeader(header)) return;
    // A column reaches from the middle of the gap before its label to the next label's start.
    const bounds = header.cells.map((cell, index) => {
      const previous = header.cells[index - 1];
      const next = header.cells[index + 1];
      return {
        start: previous === undefined ? -Infinity : (previous.box[2] + cell.box[0]) / 2 - slack,
        end: next === undefined ? Infinity : next.box[0],
      };
    });
    const columnOf = (cell: Cell) =>
      bounds.findIndex((bound) => cell.box[0] >= bound.start && cell.box[2] <= bound.end);
    const shapes: string[][] = header.cells.map(() => []);
    let rows = 0;
    for (const row of layout.rows.slice(headerIndex + 1)) {
      if (row.page !== header.page || isHeader(row)) break;
      const columns = row.cells.map(columnOf);
      if (columns.some((column) => column === -1)) break;
      columns.forEach((column, index) =>
        shapes[column]?.push(shapeOf(redactedText(row.cells[index]?.words ?? []))),
      );
      rows += 1;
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
  return tables;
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
  blocks: { page: number; box: Box; text: string }[];
  fields: FieldStat[];
  tables: TableStat[];
  redactedText: string;
};

function ocrSummary(document: ExtractedDocument): DocumentStructure['ocr'] {
  const ocrPages = document.pages.filter((page) => page.ocr !== null);
  if (ocrPages.length === 0) return null;
  const confidences = ocrPages
    .flatMap((page) => page.blocks.flatMap((block) => block.lines.flatMap((line) => line.words)))
    .flatMap((word) => (word.confidence === null ? [] : [word.confidence]))
    .sort((first, second) => first - second);
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    pages: ocrPages.map((page) => ({
      page: page.number,
      rotation: page.ocr?.rotation ?? 0,
      rotationConfidence: page.ocr?.rotationConfidence ?? null,
    })),
    meanConfidence:
      confidences.length === 0
        ? null
        : round(confidences.reduce((sum, value) => sum + value, 0) / confidences.length),
    medianConfidence:
      confidences.length === 0 ? null : round(confidences[Math.floor(confidences.length / 2)] ?? 0),
  };
}

const roundBox = (box: Box): Box => [
  Math.round(box[0]),
  Math.round(box[1]),
  Math.round(box[2]),
  Math.round(box[3]),
];

/** The redacted structure of one extracted document. */
export function analyzeDocument(document: ExtractedDocument): DocumentStructure {
  const layout = layoutOf(document);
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
    keptShare: tokens.length === 0 ? 0 : tokens.filter((token) => token.kept).length / tokens.length,
    typeGuess: guessType(layout.rows),
    ocr: ocrSummary(document),
    blocks,
    fields: fieldStats(layout.rows),
    tables: tableStats(layout).map((table) => ({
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
