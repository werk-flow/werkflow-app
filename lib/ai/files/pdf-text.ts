import 'server-only';

import { getDocumentProxy } from 'unpdf';

import { logError } from '@/lib/logging';

// The text layer of a stored Lieferschein PDF (werk-flow/werkflow-planning#544, decision 48 of #20):
// a check the extractor cannot influence. Hidden text a model may fall for is still text here and
// adds its quantity; hidden text that breaks up the printed pair can hide it, so a second row with
// the article counts as a doubt too. The text layer is still the file's own claim: the person
// checks the paper. Only a file the thread stored and
// size-checked reaches it, inside an authenticated, released turn of „Wareneingang vorschlagen“.
// A PDF parser on the server is attack surface: it reads at most the extractor's pages.

/** Pages read at most: the extractor's limit of about fifteen pages (`AI_EXTRACT_LIMITS`). */
const MAX_PAGES = 15;

/** Text items whose baselines differ by at most this many points share a row. */
const ROW_TOLERANCE = 3;

/** One row of the text layer, its words left to right. */
export type PdfTextRow = readonly string[];

const tokens = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/**
 * The text rows of a PDF, top to bottom per page; null when the file has no
 * text layer, cannot be read, or has more pages than the extractor reads.
 * pdf.js runs without eval, system fonts or font faces.
 */
export async function readPdfTextRows(bytes: Uint8Array): Promise<PdfTextRow[] | null> {
  try {
    // pdf.js takes the buffer over: the caller's bytes stay as they were. The bundled pdf.js
    // has no eval path to switch off (pdf-text.test.ts checks it).
    const pdf = await getDocumentProxy(new Uint8Array(bytes), {
      useSystemFonts: false,
      disableFontFace: true,
      verbosity: 0,
    });
    try {
      if (pdf.numPages > MAX_PAGES) return null;
      const rows: PdfTextRow[] = [];
      for (let number = 1; number <= pdf.numPages; number += 1) {
        const content = await (await pdf.getPage(number)).getTextContent();
        const items = content.items.flatMap((item) =>
          'str' in item && item.str.trim() !== ''
            ? [{ text: item.str, x: coordinate(item.transform, 4), y: coordinate(item.transform, 5) }]
            : [],
        );
        const lines: Array<{ y: number; items: typeof items }> = [];
        for (const item of items.toSorted((left, right) => right.y - left.y)) {
          const line = lines.find((entry) => Math.abs(entry.y - item.y) <= ROW_TOLERANCE);
          if (line) line.items.push(item);
          else lines.push({ y: item.y, items: [item] });
        }
        for (const line of lines)
          rows.push(
            tokens(
              line.items
                .toSorted((left, right) => left.x - right.x)
                .map((item) => item.text)
                .join(' '),
            ),
          );
      }
      return rows.some((row) => row.length > 0) ? rows : null;
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch (error) {
    logError('readPdfTextRows: text layer unreadable', error);
    return null;
  }
}

// pdf.js types a text item's transform matrix loosely: [a, b, c, d, x, y].
function coordinate(transform: readonly unknown[], index: 4 | 5): number {
  const value = transform[index];
  return typeof value === 'number' ? value : 0;
}

/** A printed quantity: `2`, `2,5`, `1.000` and `1.000,5` as German prints them, or `2.5`; null for any other word. */
function printedNumber(word: string): number | null {
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$|^\d+(,\d+)?$/.test(word))
    return Number(word.replace(/\./g, '').replace(',', '.'));
  return /^\d+\.\d+$/.test(word) ? Number(word) : null;
}

const unitKey = (word: string): string => word.toLowerCase().replace(/[.:;,]+$/, '');
const bare = (word: string): string => word.replace(/^[(]+|[),;:]+$/g, '');

/**
 * Every distinct quantity the text layer prints directly before `unit` in a row
 * that carries `articleNumber` as a word, such as `2 VE` in the row of
 * `GC-22090`, and how many rows carry it: more than one row can hide a quantity.
 */
export function printedQuantities(
  rows: readonly PdfTextRow[],
  articleNumber: string,
  unit: string,
): { values: number[]; rows: number } {
  const wanted = unitKey(unit);
  const number = tokens(articleNumber);
  const carrying = rows
    .map((row) => row.map(bare))
    .filter((words) =>
      words.some((_, index) => number.every((part, offset) => words[index + offset] === part)),
    );
  const values = carrying.flatMap((words) =>
    wanted === ''
      ? []
      : words.flatMap((word, index) => {
          // `2VE` written as one word, or `2` followed by `VE`; a joined unit starts with a letter, so `2,5` stays a number.
          const joined = /^(\d[\d.,]*)(\p{L}.*)$/u.exec(word);
          const [quantity, after] = joined
            ? [joined[1] ?? '', joined[2] ?? '']
            : [word, words[index + 1] ?? ''];
          const value = unitKey(after) === wanted ? printedNumber(quantity) : null;
          return value === null ? [] : [value];
        }),
  );
  return { values: [...new Set(values)], rows: carrying.length };
}
