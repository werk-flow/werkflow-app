import { expect, test } from 'bun:test';

import { cappedCustomerPhoto } from '@/lib/ai/extract/customer-photo';

const NOTHING = { hersteller: null, modell: null, baujahr: null, fehlercode: null };
const readable = (fields: object) => ({ ergebnis: 'lesbar', ...NOTHING, ...fields });

test('a value that is no name, year or code is none, never cut', () => {
  const plate = (fields: object) => cappedCustomerPhoto('typenschild', readable(fields));
  expect(plate({ hersteller: ' Muster\n wärme\u200b ' })?.manufacturer).toBe('Muster wärme');
  expect(plate({ hersteller: 'x'.repeat(61), modell: '\u202e', baujahr: 24 })).toEqual({
    readability: 'lesbar',
    manufacturer: null,
    model: null,
    builtYear: null,
    errorCode: null,
  });
  expect(plate({ baujahr: 2014.5 })?.builtYear).toBeNull();
  const code = (fehlercode: string) =>
    cappedCustomerPhoto('anzeige', readable({ fehlercode }))?.errorCode ?? null;
  expect(['F.28', 'E 133', '2E-207', '<b>F1</b>', 'https://x', 'F28!'].map(code)).toEqual([
    'F.28',
    'E 133',
    '2E-207',
    null,
    null,
    null,
  ]);
});

test('an answer that is not whole, unknown or contradicts itself is no result', () => {
  for (const answer of [
    null,
    'unscharf',
    {},
    { ...NOTHING },
    { ergebnis: 'unscharf' },
    { ...NOTHING, ergebnis: 'lesbar', baujahr: '2014' },
    { ergebnis: 'gut', ...NOTHING },
    { ergebnis: ['unscharf'], ...NOTHING },
    { ergebnis: 'nicht_zu_sehen', ...NOTHING, hersteller: 'Musterwärme' },
    { ergebnis: 'unscharf', ...NOTHING, fehlercode: 'F.28' },
    // Also when the value would not be kept.
    { ergebnis: 'unscharf', ...NOTHING, hersteller: 'x'.repeat(61) },
  ])
    expect(cappedCustomerPhoto('typenschild', answer), JSON.stringify(answer)).toBeNull();
  expect(cappedCustomerPhoto('typenschild', { ergebnis: 'unscharf', ...NOTHING })?.readability).toBe(
    'unscharf',
  );
});
