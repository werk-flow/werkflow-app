import { beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { temporaryDirectory } from '../testing/temporary-directory';
import { fixtureDocument } from '../testing/fixtures/document-structure-layout';
import { FIXTURE_DOCUMENTS, MADE_UP_VALUES } from '@/lib/testing/fixtures/document-structure';
import { filesUnder, runProbe, type ProbeResult } from './probe';
import { isAllowedWord } from './redact';

// The probe end to end on the synthetic documents, with the extractor
// replaced by their word layout, so CI needs none of the binaries.

let workspace = '';
let output = '';
let result: ProbeResult;
const WRITTEN = FIXTURE_DOCUMENTS.map((_, index) => `doc-00${index + 1}`);
const SOURCE_NAMES = FIXTURE_DOCUMENTS.map(
  (fixture, index) => `Ordner ${index}/Mustermann ${fixture.name}.pdf`,
);

const structureOf = (id: string) => {
  const found = result.outcomes.find((outcome) => outcome.id === id);
  if (found?.status !== 'ok') throw new Error(`${id} was not written`);
  return found.structure;
};

beforeAll(() => {
  workspace = temporaryDirectory('structure-probe-');
  const input = join(workspace, 'dokumente');
  output = join(workspace, 'struktur');
  SOURCE_NAMES.forEach((name) => {
    mkdirSync(join(input, name, '..'), { recursive: true });
    writeFileSync(join(input, name), '');
  });
  writeFileSync(join(input, 'Foto Mustermann.heic'), '');
  writeFileSync(join(input, 'Notiz.mustermann'), '');
  writeFileSync(join(input, 'kaputt.pdf'), '');
  result = runProbe(input, output, (file) => {
    const fixture = FIXTURE_DOCUMENTS.find((candidate) => file.endsWith(` ${candidate.name}.pdf`));
    return fixture === undefined
      ? { ok: false, step: 'pdftotext', exitCode: 1 }
      : { ok: true, document: fixtureDocument(fixture) };
  });
});

describe('structure probe output', () => {
  test('documents are doc-NNN in path order, a failed one is named by step and exit code', () => {
    expect(result.outcomes.map((outcome) => outcome.id)).toEqual([...WRITTEN, 'doc-007']);
    expect(result.outcomes[6]).toEqual({ id: 'doc-007', status: 'failed', step: 'pdftotext', exitCode: 1 });
    expect(readdirSync(output).sort()).toEqual([...WRITTEN, 'summary.md']);
    expect(result.unsupported).toEqual(
      new Map([
        ['.heic', 1],
        ['(other)', 1],
      ]),
    );
  });

  test('the name index lies beside the output folder, and no output names a source file', () => {
    expect(result.indexPath).toBe(`${output}.index.tsv`);
    expect(readFileSync(result.indexPath, 'utf8').split('\n')[0]).toBe(`doc-001\t${SOURCE_NAMES[0]}`);
    const written = filesUnder(output)
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    expect(written).not.toContain('Ordner');
    expect(written).not.toContain('kaputt');
  });

  test('no made-up name, street, number, email or IBAN survives in any output file', () => {
    for (const file of filesUnder(output)) {
      const text = readFileSync(file, 'utf8').toLocaleLowerCase('de');
      const survivors = MADE_UP_VALUES.filter((value) => text.includes(value.toLocaleLowerCase('de')));
      expect({ file: file.slice(output.length), survivors }).toEqual({
        file: file.slice(output.length),
        survivors: [],
      });
    }
  });

  test('redacted.txt holds only allow-list words, punctuation and placeholders', () => {
    for (const id of WRITTEN) {
      const text = readFileSync(join(output, id, 'redacted.txt'), 'utf8')
        .replace(/^--- page \d+ ---$/gm, '')
        .replace(/\[[^\]\n]*\]/g, ' ');
      const outside = (text.match(/[\p{L}\p{N}][\p{L}\p{N}.'-]*/gu) ?? []).filter(
        (word) => !isAllowedWord(word),
      );
      expect({ id, outside }).toEqual({ id, outside: [] });
    }
  });

  test('the name index is readable by its owner only', () => {
    expect(statSync(result.indexPath).mode & 0o777).toBe(0o600);
  });

  test.each(
    FIXTURE_DOCUMENTS.map((fixture, index) => [fixture.name, fixture, `doc-00${index + 1}`] as const),
  )('%s: type guess, field labels, table columns and rows', (_name, fixture, id) => {
    const structure = structureOf(id);
    expect(structure.typeGuess.type).toBe(fixture.type);
    expect(structure.fields.map((field) => field.label)).toEqual(expect.arrayContaining([...fixture.labels]));
    const table = structure.tables[0];
    if (fixture.table === null) expect(structure.tables).toEqual([]);
    else
      expect({ columns: table?.columns.map((column) => column.label), rows: table?.rows }).toEqual({
        columns: [...fixture.table.columns],
        rows: fixture.table.rows,
      });
  });

  test('value shapes are counted per field and per table column', () => {
    const list = structureOf('doc-001');
    expect(list.tables[0]?.columns.map((column) => column.shapes)).toEqual(
      ['[ZAHL-4]', '[NAME?]', '[NAME?]', '[ADRESSE]', '[ZAHL-5]', '[NAME?]', '[TELEFON]', '[EMAIL]'].map(
        (shape) => [{ shape, count: 4 }],
      ),
    );
    const offer = structureOf('doc-002');
    expect(offer.fields.find((field) => field.label === 'Kundennummer')).toEqual({
      label: 'Kundennummer',
      count: 1,
      shapes: [{ shape: '[ZAHL-5]', count: 1 }],
    });
    expect(readFileSync(join(output, 'doc-002', 'structure.json'), 'utf8')).toContain('"box":[');
  });

  test('summary.md lists every document, the field labels and the checklist', () => {
    const summary = readFileSync(join(output, 'summary.md'), 'utf8');
    expect(summary).toContain('| doc-001 | pdf | kundenliste (7) | 1 |');
    expect(summary).toContain('| doc-007 | – | – | – | – | – | – | pdftotext failed (exit 1) |');
    expect(summary).toContain('| Kundennummer | 1 | 1 |');
    expect(summary).toContain('Unsupported files, not read: 1 × .heic, 1 × (other).');
    expect(summary).toContain('## Before you copy this folder');
  });

  test('only known labels become fields, so a trade word used as a name at a line start stays out of the summary', () => {
    expect(readFileSync(join(output, 'summary.md'), 'utf8')).not.toContain('Holz');
    expect(structureOf('doc-002').fields.map((field) => field.label)).not.toContain('Holz');
  });

  test('an ImageMagick failure carries its class, never its message, into the outcome and summary.md', () => {
    const failed = join(workspace, 'imagemagick', 'struktur');
    const failedResult = runProbe(join(workspace, 'dokumente'), failed, () => ({
      ok: false,
      step: 'imagemagick',
      exitCode: 1,
      failure: 'resource limit',
    }));
    expect(failedResult.outcomes[0]).toEqual({
      id: 'doc-001',
      status: 'failed',
      step: 'imagemagick',
      exitCode: 1,
      failure: 'resource limit',
    });
    expect(readFileSync(join(failed, 'summary.md'), 'utf8')).toContain(
      '| doc-001 | – | – | – | – | – | – | imagemagick failed (exit 1, resource limit) |',
    );
  });

  test('an output folder below missing folders is created, its index beside it', () => {
    const nested = join(workspace, 'neu', 'tiefer', 'struktur');
    const nestedResult = runProbe(join(workspace, 'dokumente'), nested, () => ({
      ok: false,
      step: 'read',
      exitCode: null,
    }));
    expect(nestedResult.indexPath).toBe(`${nested}.index.tsv`);
    expect(readdirSync(nested)).toEqual(['summary.md']);
  });

  test('a second run refuses while the name index exists', () => {
    expect(existsSync(result.indexPath)).toBe(true);
    expect(() => runProbe(join(workspace, 'dokumente'), join(workspace, 'struktur'))).toThrow(
      'the index file exists already',
    );
  });
});

/** Every number in a structure.json with more than three decimals or sixteen integer digits. */
function longNumbers(json: string): number[] {
  const numbers: number[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'number') numbers.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(walk);
  };
  walk(JSON.parse(json));
  return numbers.filter((value) => !/^-?\d{1,16}(?:\.\d{1,3})?$/.test(String(value)));
}

describe('structure probe: no output number reads as a phone number', () => {
  // The self-check's phone pattern reads „0.0645161290…“ as „0645 161290…“,
  // and „1.012345678e+21“ as „012345678“. It needs a 0 or + before eight
  // digits in a row; an integer part never starts with 0, so a number
  // without an exponent and with three decimals at most can never match.
  test('every number in a written structure.json has at most three decimals', () => {
    for (const id of WRITTEN) {
      expect({ id, long: longNumbers(readFileSync(join(output, id, 'structure.json'), 'utf8')) }).toEqual({
        id,
        long: [],
      });
    }
  });

  test('a document with a low kept share, a far-off word and a foreign phone number is written, the number as [TELEFON]', () => {
    const input = join(workspace, 'ausland');
    const foreignOutput = join(workspace, 'ausland-struktur');
    mkdirSync(input);
    writeFileSync(join(input, 'brief.pdf'), '');
    const foreign = runProbe(input, foreignOutput, () => ({
      ok: true,
      document: fixtureDocument({
        name: 'ausland',
        type: 'unbekannt',
        labels: [],
        table: null,
        rows: [
          { y: 60, cells: [[50, 'Rechnung']] },
          { y: 90, cells: [[50, 'Tel. +43 664 1234567']] },
          { y: 120, cells: [[50, Array.from({ length: 24 }, () => 'xq').join(' ')]] },
          // A large box that passes the self-check keeps its coordinates.
          { y: 135, cells: [[1_000_000, 'xq']] },
          // A box this wide would print as 1.012345678e+21.
          { y: 150, cells: [[1.012345678e21, 'xq']] },
        ],
      }),
    }));
    const [outcome] = foreign.outcomes;
    if (outcome?.status !== 'ok') throw new Error(`doc-001 was ${outcome?.status ?? 'missing'}`);
    // Unrounded, 2 of 31 kept words is 0.06451612903225806: a phone shape to the self-check.
    // The structure keeps the exact share for summary.md; only structure.json rounds it.
    expect({ words: outcome.structure.words, keptShare: outcome.structure.keptShare }).toEqual({
      words: 31,
      keptShare: 2 / 31,
    });
    const json = readFileSync(join(foreignOutput, 'doc-001', 'structure.json'), 'utf8');
    expect(json).toContain('"keptShare": 0.065,');
    expect(json).toMatch(/"box":\[1000000,\d+,10000[1-9]\d,/);
    expect(longNumbers(json)).toEqual([]);
    expect(readFileSync(join(foreignOutput, 'doc-001', 'redacted.txt'), 'utf8')).toContain('Tel. [TELEFON]');
  });
});
