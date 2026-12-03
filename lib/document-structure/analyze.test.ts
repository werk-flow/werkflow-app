import { describe, expect, test } from 'bun:test';
import { fixtureDocument } from '../testing/fixtures/document-structure-layout';
import { analyzeDocument } from './analyze';
import type { FixtureDocument } from './fixtures';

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
  test('a company name after „Firma:“ is masked even when its words look like a table header', () => {
    const { shown } = analyze([
      60,
      [
        [50, 'Firma:'],
        [200, 'Anlage Material Service'],
      ],
    ]);
    expect(shown).not.toMatch(/Anlage|Material|Service/);
  });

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
});
