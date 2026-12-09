import { expect, test } from 'bun:test';
import type { DocumentStructure } from './analyze';
import { structureJson } from './render';

const written = (words: number, keptShare: number): string =>
  structureJson('doc-001', {
    kind: 'pdf',
    pages: 1,
    words,
    keptShare,
    typeGuess: { type: 'unbekannt', score: 0, scores: {} },
    ocr: null,
    blocks: [{ page: 1, box: [0.1234567, 0, 1, 1], text: 'Rechnung' }],
    fields: [],
    tables: [],
    redactedText: '',
  } satisfies DocumentStructure);

// CodeRabbit on werk-flow/werkflow-app#857: rounding by multiplying with 1000 changed large integers.
test('structure.json keeps an integer exact up to the largest safe integer', () => {
  expect(written(9007199254740928, 0.5)).toContain('"words": 9007199254740928,');
  expect(written(2 ** 60, 0.5)).toContain(`"words": ${Number.MAX_SAFE_INTEGER},`);
});

test('structure.json rounds a fraction to three decimals', () => {
  const json = written(12, 0.064516129);
  expect(json).toContain('"keptShare": 0.065,');
  expect(json).toContain('"box":[0.123,0,1,1]');
});
