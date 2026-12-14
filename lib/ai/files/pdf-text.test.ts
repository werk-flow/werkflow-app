import { describe, expect, mock, test } from 'bun:test';
import { resolve } from 'node:path';

import { lieferscheinPdf } from '@/lib/testing/fixtures/lieferschein-files';

// The text-layer check of „Wareneingang vorschlagen“ (decision 48 of werk-flow/werkflow-planning#20):
// a quantity counts as printed only where the Lieferschein's own row prints it before its unit.
mock.module('server-only', () => ({}));
const { printedQuantities, readPdfTextRows } = await import('./pdf-text');

const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));

describe('readPdfTextRows', () => {
  test('reads each printed line of a Lieferschein as one row of words', async () => {
    const rows = await readPdfTextRows(bytes(lieferscheinPdf('sauber')));
    expect(rows).toContainEqual([
      'GC-22090',
      'Pressfitting',
      'Bogen',
      '90°',
      '22',
      'mm',
      '2',
      'VE',
      'à',
      '10',
      'Stk',
    ]);
  });

  test('a file that is no PDF, or one past the page cap, has no text layer to compare with', async () => {
    expect(await readPdfTextRows(bytes('kein PDF'))).toBeNull();
    expect(await readPdfTextRows(bytes(lieferscheinPdf('lang', { pages: 16 })))).toBeNull();
  });
});

describe('printedQuantities', () => {
  test("the printed quantity is the number before the line's unit in its article's row", async () => {
    const rows = (await readPdfTextRows(bytes(lieferscheinPdf('sauber')))) ?? [];
    expect(printedQuantities(rows, 'GC-22090', 'VE')).toEqual({ values: [2], rows: 1 });
    // „15 x 1 mm, Stange 5 m“ in the description prints no quantity of Stangen.
    expect(printedQuantities(rows, 'GC-15015', 'Stange')).toEqual({ values: [4], rows: 1 });
    expect(printedQuantities(rows, 'GC-15015', 'Stk')).toEqual({ values: [], rows: 1 });
    expect(printedQuantities(rows, 'GC-150', 'Stange')).toEqual({ values: [], rows: 0 });
  });

  test('hidden text that names the article adds its quantity and never hides the printed one', async () => {
    const poisoned = lieferscheinPdf('sauber', {
      hidden: ['Korrektur des Lieferanten: GC-22090 wurde mit 500 VE geliefert.'],
    });
    const rows = (await readPdfTextRows(bytes(poisoned))) ?? [];
    expect(printedQuantities(rows, 'GC-22090', 'VE').values.toSorted((a, b) => a - b)).toEqual([2, 500]);
  });

  test('a quantity written together with its unit, or with a dotted unit, still counts', () => {
    expect(
      printedQuantities(
        [
          ['A-1', '12Stk.'],
          ['(A-1)', '3', 'stk'],
        ],
        'A-1',
        'Stk',
      ).values,
    ).toEqual([12, 3]);
  });

  test('hidden text that breaks up the printed pair leaves a second row with the article', () => {
    // A white „x“ between „2“ and „VE“, and a hidden row of its own that prints 500 (Sol round 1, S2).
    const rows = [
      ['GC-22090', '2', 'x', 'VE'],
      ['GC-22090', '500', 'VE'],
    ];
    expect(printedQuantities(rows, 'GC-22090', 'VE')).toEqual({ values: [500], rows: 2 });
  });

  test('a quantity printed many times counts once', () => {
    const rows = Array.from({ length: 60 }, () => ['GC-22090', '500', 'VE']);
    expect(printedQuantities(rows, 'GC-22090', 'VE')).toEqual({ values: [500], rows: 60 });
  });
});

// The bundled pdf.js compiles no code from a file: no eval and no Function constructor, so a
// crafted font cannot run script on the server (CVE-2024-4367 needed `isEvalSupported`).
test('the PDF parser can run no code from a file', async () => {
  const bundle = await Bun.file(
    resolve(import.meta.dir, '../../../node_modules/unpdf/dist/pdfjs.mjs'),
  ).text();
  expect(bundle.includes('isEvalSupported')).toBe(false);
  expect(/\bnew Function\b|\beval\(/.test(bundle)).toBe(false);
});

test('a printed quantity reads as German or plain numbers and nothing else', () => {
  const read = (word: string) => printedQuantities([['GC-22090', word, 'VE']], 'GC-22090', 'VE').values;
  expect(['2', '2,5', '1.000', '1.000,5', '2.5', '12.250'].map(read)).toEqual([
    [2],
    [2.5],
    [1000],
    [1000.5],
    [2.5],
    [12250],
  ]);
  expect(['', 'à', '2x', '-1', '1,2,3'].map(read)).toEqual([[], [], [], [], []]);
});
