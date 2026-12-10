import { describe, expect, test } from 'bun:test';
import { fixtureDocument } from '../testing/fixtures/document-structure-layout';
import { analyzeDocument } from './analyze';
import type { Page } from './types';
import type { FixtureDocument } from '@/lib/testing/fixtures/document-structure';

// Table and field edge cases that once leaked a name or miscounted rows.

type Cells = readonly (readonly [number, string])[];

function analyze(...rows: (readonly [number, Cells])[]) {
  const fixture: FixtureDocument = {
    name: 'grenzfall',
    type: 'unbekannt',
    labels: [],
    table: null,
    rows: rows.map(([y, cells]) => ({ y, cells })),
  };
  const structure = analyzeDocument(fixtureDocument(fixture));
  const shown = [structure.redactedText, ...structure.blocks.map((block) => block.text)].join('\n');
  return { structure, shown };
}

describe('structure probe tables and fields', () => {
  test.each<readonly [string, Cells]>([
    [
      'attached',
      [
        [50, 'Firma:'],
        [200, 'Anlage Material Service Rohr'],
      ],
    ],
    [
      'a word of its own',
      [
        [50, 'Firma :'],
        [200, 'Anlage Material Service Rohr'],
      ],
    ],
    [
      'a cell of its own',
      [
        [50, 'Firma'],
        [100, ':'],
        [200, 'Anlage Material Service Rohr'],
      ],
    ],
  ])(
    'a company name after „Firma“ is masked whole, its colon %s, though its words look like a header',
    (_colon, cells) => {
      expect(analyze([60, cells]).shown).not.toMatch(/Anlage|Material|Service|Rohr/);
    },
  );

  test('an item whose first cell is a field label stays a table row, and is no field', () => {
    const { structure } = analyze(
      [
        60,
        [
          [50, 'Leistung'],
          [200, 'Menge'],
          [260, 'Einheit'],
        ],
      ],
      [
        78,
        [
          [50, 'Material'],
          [200, '3'],
          [260, 'Stk'],
        ],
      ],
      [
        96,
        [
          [50, 'Montage'],
          [200, '2'],
          [260, 'Std'],
        ],
      ],
    );
    expect(structure.tables.map((table) => table.rows)).toEqual([2]);
    expect(structure.fields).toEqual([]);
  });

  test('a label inside an item stays in its table, so the place column below stays masked', () => {
    const { structure, shown } = analyze(
      [
        60,
        [
          [30, 'Name'],
          [150, 'Ort'],
          [250, 'Bemerkung'],
        ],
      ],
      [
        78,
        [
          [30, 'Mustermann'],
          [150, 'Bogen'],
          [250, 'Hinweis: anrufen'],
        ],
      ],
      [
        96,
        [
          [30, 'Musterfrau'],
          [150, 'Bogen'],
          [250, 'ok'],
        ],
      ],
    );
    expect(structure.tables.map((table) => table.rows)).toEqual([2]);
    expect(shown).not.toContain('Bogen');
  });

  test('an item that opens with a label and a colon fills its columns and is counted', () => {
    const { structure } = analyze(
      [
        60,
        [
          [50, 'Leistung'],
          [200, 'Menge'],
          [260, 'Einheit'],
        ],
      ],
      [
        78,
        [
          [50, 'Material: Rohr'],
          [200, '3'],
          [260, 'Stk'],
        ],
      ],
    );
    expect(structure.tables.map((table) => table.rows)).toEqual([1]);
  });

  test('each page is measured in its own units, so a scanned page in pixels keeps the table of the text page', () => {
    const document = fixtureDocument({
      name: 'grenzfall',
      type: 'unbekannt',
      labels: [],
      table: null,
      rows: [
        {
          y: 60,
          // Gaps of 20 to 35 points: wide in points, narrow against a word height in pixels.
          cells: [
            [30, 'Name'],
            [80, 'Ort'],
            [130, 'Bemerkung'],
          ],
        },
        {
          y: 78,
          cells: [
            [30, 'Muster'],
            [80, 'Bogen'],
            [130, 'ok'],
          ],
        },
      ],
    });
    const scanWords = Array.from({ length: 40 }, (_, index) => ({
      text: 'Wartung',
      box: [
        100 + (index % 8) * 280,
        200 + Math.floor(index / 8) * 90,
        340 + (index % 8) * 280,
        250 + Math.floor(index / 8) * 90,
      ] as const,
      confidence: 90,
    }));
    const scan: Page = {
      number: 2,
      width: 2480,
      height: 3508,
      blocks: [{ lines: [{ words: scanWords }] }],
      ocr: { rotation: 0, rotationConfidence: 5, rotationChosenBy: 'osd', contrastRaised: false },
    };
    const structure = analyzeDocument({ kind: 'pdf', pages: [...document.pages, scan] });
    expect(structure.tables.map((table) => table.rows)).toEqual([1]);
    expect(structure.redactedText).not.toContain('Bogen');
  });

  test('a cell too wide for its column stops the row count, not the masking of name and place columns', () => {
    const { structure, shown } = analyze(
      [
        60,
        [
          [30, 'Name'],
          [150, 'Ort'],
          [250, 'Telefon'],
        ],
      ],
      [
        78,
        [
          [30, 'Mustermann'],
          [150, 'Groß-Beispielhausen-Nord'],
          [300, '0123 456789'],
        ],
      ],
      [
        96,
        [
          [30, 'Musterfrau'],
          [150, 'Bogen'],
          [300, '0987 654321'],
        ],
      ],
    );
    expect(structure.tables.map((table) => table.rows)).toEqual([0]);
    expect(shown).not.toContain('Bogen');
  });

  test('a name value ends only at a label with its own colon; a label without one stays masked inside it', () => {
    const { structure, shown } = analyze([
      60,
      [
        [50, 'Firma:'],
        [200, 'Anlage Service Rohr Material Wasser'],
      ],
    ]);
    expect(shown).not.toMatch(/Anlage|Service|Rohr|Material|Wasser/);
    expect(structure.fields.map((field) => field.label)).toEqual(['Firma']);
    const next = analyze([60, [[50, 'Firma: Anlage Rohr Datum: 03.12.2026']]]);
    expect(next.structure.fields.map((field) => field.label)).toEqual(['Datum', 'Firma']);
  });

  test('a customer row that opens with a totals word stays in its table, its name and place cells masked', () => {
    const { structure, shown } = analyze(
      [
        60,
        [
          [30, 'Firma'],
          [150, 'Ort'],
          [250, 'Telefon'],
        ],
      ],
      [
        78,
        [
          [30, 'Mustermann'],
          [150, 'Bogen'],
          [250, '0123 456789'],
        ],
      ],
      [
        96,
        [
          [30, 'Netto'],
          [150, 'Bogen'],
          [250, '0123 456789'],
        ],
      ],
      [
        114,
        [
          [30, 'Musterfrau'],
          [150, 'Bogen'],
          [250, '0987 654321'],
        ],
      ],
    );
    expect(structure.tables.map((table) => table.rows)).toEqual([3]);
    expect(shown).not.toMatch(/Netto|Bogen/);
  });

  test('a totals row stops the row count, not the masking of name and place columns', () => {
    const { structure, shown } = analyze(
      [
        60,
        [
          [30, 'Firma'],
          [150, 'Ort'],
          [250, 'Betrag'],
        ],
      ],
      [
        78,
        [
          [30, 'Mustermann'],
          [150, 'Musterstadt'],
          [250, '400,00 €'],
        ],
      ],
      [
        96,
        [
          [30, 'Netto'],
          [250, '400,00 €'],
        ],
      ],
      [
        114,
        [
          [30, 'Musterfrau'],
          [150, 'Bogen'],
          [250, '100,00 €'],
        ],
      ],
    );
    expect(structure.tables.map((table) => table.rows)).toEqual([1]);
    expect(shown).not.toMatch(/Netto|Bogen/);
  });
});
