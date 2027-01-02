import { expect, test } from 'bun:test';
import { mapTradeUnitCode, tradeUnitCodeTable, tradeUnitOf } from './trade-unit-codes';

test.each([
  ['PCE', 'piece'],
  ['H87', 'piece'],
  ['C62', 'piece'],
  ['MTR', 'meter'],
  ['KGM', 'kilogram'],
  ['LTR', 'liter'],
  ['MTK', 'square_meter'],
  ['MTQ', 'cubic_meter'],
  ['KTM', 'kilometer'],
  ['PR', 'pair'],
  ['SET', 'set'],
] as const)('unit %s maps exactly to %s', (code, unit) => {
  expect(mapTradeUnitCode(code)).toEqual({ success: true, unit });
});

test.each(['DZN', 'GRM', 'HLT', 'TNE', 'MMT', 'CMT', 'CMK', 'CMQ', 'unknown', '__proto__'])(
  'unit %s is refused without conversion or Stück fallback',
  (code) => {
    expect(mapTradeUnitCode(code)).toEqual({ success: false, error: 'unknown_unit' });
  },
);

test('a mapped code counts in its unit under the unit list label', () => {
  expect(tradeUnitOf('MTR')).toEqual({ unit: 'meter', label: 'Meter' });
  for (const code of ['PCE', 'H87', 'C62'])
    expect(tradeUnitOf(code)).toEqual({ unit: 'piece', label: 'Stück' });
});

test('an unmapped code keeps its German label and counts in no unit, never Stück', () => {
  expect(tradeUnitOf('HUR')).toEqual({ unit: null, label: 'Std.' });
  expect(tradeUnitOf('XPK')).toEqual({ unit: null, label: 'Packung' });
  expect(tradeUnitOf('DZN')).toEqual({ unit: null, label: 'Dutzend' });
  expect(tradeUnitOf('GRM')).toEqual({ unit: null, label: 'Gramm' });
  // A code nobody named stays as the shop sent it.
  expect(tradeUnitOf('XYZ')).toEqual({ unit: null, label: 'XYZ' });
  expect(tradeUnitOf('constructor')).toEqual({ unit: null, label: 'constructor' });
});

test('the table the database reads holds every named code and agrees with the mapping', () => {
  const table = tradeUnitCodeTable();
  expect(Object.keys(table).sort()).toEqual(
    [
      'PCE',
      'H87',
      'C62',
      'MTR',
      'KGM',
      'LTR',
      'MTK',
      'MTQ',
      'KTM',
      'PR',
      'SET',
      'HUR',
      'MIN',
      'DAY',
      'WEE',
      'MON',
      'ANN',
      'LS',
      'KMT',
      'MLT',
      'KWH',
      'XRO',
      'XPK',
      'XCT',
      'XSA',
      'XCQ',
      'XBE',
      'XPX',
      'XRD',
      'XRG',
      'DZN',
      'GRM',
      'HLT',
      'TNE',
      'MMT',
      'CMT',
      'CMK',
      'CMQ',
    ].sort(),
  );
  for (const [code, entry] of Object.entries(table)) expect(entry).toEqual(tradeUnitOf(code));
});
