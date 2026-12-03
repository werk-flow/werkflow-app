import { redactRows, type RedactedToken } from './redact';
import { boxOf, type PageBox, type ExtractedDocument, type ExtractedWord } from './types';

// Visual rows and cells of a page. pdftotext puts each table cell in its own
// block, so rows are rebuilt from line boxes: lines whose vertical centres
// agree and whose horizontal extents do not overlap form one row. Every word
// is redacted in its row's context.

export type RowWord = { word: ExtractedWord; redacted: RedactedToken };

export type LayoutCell = { box: PageBox; words: RowWord[] };

/** `wordHeight` is the page's median word height: points on a PDF text page, pixels on a scan or photo. */
export type Row = { page: number; wordHeight: number; box: PageBox; cells: LayoutCell[] };

const height = (box: PageBox) => box[3] - box[1];
const centre = (box: PageBox) => (box[1] + box[3]) / 2;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function groupRows(lines: readonly ExtractedWord[][]): ExtractedWord[][] {
  const sorted = lines
    .map((words) => ({ words, box: boxOf(words.map((word) => word.box)) }))
    .sort((first, second) => centre(first.box) - centre(second.box) || first.box[0] - second.box[0]);
  const rows: { boxes: PageBox[]; words: ExtractedWord[] }[] = [];
  for (const line of sorted) {
    const row = rows.at(-1);
    const aligned =
      row !== undefined &&
      Math.abs(centre(boxOf(row.boxes)) - centre(line.box)) <
        0.5 * Math.min(height(line.box), height(boxOf(row.boxes))) &&
      row.boxes.every((box) => box[2] <= line.box[0] || line.box[2] <= box[0]);
    if (aligned) {
      row.boxes.push(line.box);
      row.words.push(...line.words);
    } else rows.push({ boxes: [line.box], words: [...line.words] });
  }
  return rows.map((row) => row.words.sort((first, second) => first.box[0] - second.box[0]));
}

/** Words of one row split where the gap is wider than most of a word's height. */
function cellsOf(words: readonly ExtractedWord[], gap: number): ExtractedWord[][] {
  const cells: { box: PageBox; words: ExtractedWord[] }[] = [];
  for (const word of words) {
    const cell = cells.at(-1);
    if (cell !== undefined && word.box[0] - cell.box[2] <= gap) {
      cell.words.push(word);
      cell.box = boxOf([cell.box, word.box]);
    } else cells.push({ box: word.box, words: [word] });
  }
  return cells.map((cell) => cell.words);
}

export type Layout = { rows: Row[]; redactedWords: Map<ExtractedWord, RedactedToken> };

/** Rows of every page in reading order, each word with its redacted token. */
export function layoutOf(document: ExtractedDocument): Layout {
  // Per page: a PDF's text page is measured in points, its scanned page in pixels.
  const pageRows = document.pages.flatMap((page) => {
    const lines = page.blocks.flatMap((block) => block.lines.map((line) => line.words));
    const wordHeight = median(lines.flat().map((word) => height(word.box)));
    return groupRows(lines).map((words) => ({
      page: page.number,
      wordHeight,
      cells: cellsOf(words, 0.8 * wordHeight),
    }));
  });
  const redactedRows = redactRows(
    pageRows.map((row) => row.cells.map((cell) => cell.map((word) => word.text))),
  );
  const redactedWords = new Map<ExtractedWord, RedactedToken>();
  const rows = pageRows.map(({ page, wordHeight, cells }, rowIndex): Row => {
    const tokens = redactedRows[rowIndex] ?? [];
    let position = 0;
    const rowCells = cells.map((words): LayoutCell => {
      const rowWords = words.map((word) => {
        const redacted = tokens[position] ?? { text: '', kept: false, counted: false };
        position += 1;
        redactedWords.set(word, redacted);
        return { word, redacted };
      });
      return { box: boxOf(words.map((word) => word.box)), words: rowWords };
    });
    return { page, wordHeight, box: boxOf(rowCells.map((cell) => cell.box)), cells: rowCells };
  });
  return { rows, redactedWords };
}

/** The redacted text of a run of words, absorbed words left out. */
export function redactedText(words: readonly RowWord[]): string {
  return words
    .map((word) => word.redacted.text)
    .filter((text) => text !== '')
    .join(' ');
}
