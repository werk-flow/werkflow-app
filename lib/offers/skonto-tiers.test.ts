import { expect, test } from 'bun:test';
import { parseSkontoTierForms, skontoTierFieldIds, skontoTierForms } from './skonto-tier-form';
import { skontoTermText, skontoTiersSchema } from './skonto-tiers';

const tier = (prepaymentShareBasisPoints: number, skontoBasisPoints: number) => ({
  prepaymentShareBasisPoints,
  skontoBasisPoints,
});

// The save takes tiers from 0,01 to 100 %, ordered by share and each share once, as the database's check does.
test('the tiers a save takes are each from 0,01 to 100 %, ordered by share and distinct, at most five', () => {
  const cases: Array<[string, unknown, boolean]> = [
    ['none', [], true],
    ['Willert-style two tiers', [tier(2000, 200), tier(5000, 500)], true],
    ['the bounds', [tier(1, 10_000), tier(10_000, 1)], true],
    ['five', [1, 2, 3, 4, 5].map((step) => tier(step * 1000, step * 100)), true],
    ['six', [1, 2, 3, 4, 5, 6].map((step) => tier(step * 1000, step * 100)), false],
    ['a share of 0', [tier(0, 200)], false],
    ['a Skonto of 0', [tier(2000, 0)], false],
    ['a share above 100 %', [tier(10_001, 200)], false],
    ['a Skonto above 100 %', [tier(2000, 10_001)], false],
    ['a fraction of a basis point', [tier(2000.5, 200)], false],
    ['out of order', [tier(5000, 500), tier(2000, 200)], false],
    ['a share twice', [tier(2000, 200), tier(2000, 300)], false],
    ['another key', [{ ...tier(2000, 200), chosen: true }], false],
    ['a missing key', [{ prepaymentShareBasisPoints: 2000 }], false],
  ];
  for (const [label, tiers, valid] of cases) {
    expect(skontoTiersSchema.safeParse(tiers).success, label).toBe(valid);
  }
});

// The form takes „20“, „2,5“ and „2,5 %“, sorts the tiers by share and marks each field at fault.
test('the tier form sorts typed tiers by share and marks each invalid or repeated field', () => {
  expect(
    parseSkontoTierForms([
      { share: '50', skonto: '5' },
      { share: '20 %', skonto: '2,5' },
    ]),
  ).toEqual({ tiers: [tier(2000, 250), tier(5000, 500)], errors: {} });

  const { tiers, errors } = parseSkontoTierForms([
    { share: '20', skonto: '2' },
    { share: '20', skonto: '3' },
    { share: '0', skonto: '101' },
    { share: '', skonto: '2,555' },
  ]);
  expect(tiers).toEqual([tier(2000, 200)]);
  expect(Object.keys(errors)).toEqual([
    skontoTierFieldIds(1).share,
    skontoTierFieldIds(2).share,
    skontoTierFieldIds(2).skonto,
    skontoTierFieldIds(3).share,
    skontoTierFieldIds(3).skonto,
  ]);
  expect(errors[skontoTierFieldIds(1).share]).toBe('Für diese Anzahlung gibt es schon eine Stufe.');
});

test('stored tiers fill the form as typed and print as one plain term', () => {
  const tiers = [tier(2000, 200), tier(5000, 550)];
  expect(skontoTierForms(tiers)).toEqual([
    { share: '20', skonto: '2' },
    { share: '50', skonto: '5,5' },
  ]);
  expect(parseSkontoTierForms(skontoTierForms(tiers)).tiers).toEqual(tiers);
  expect(skontoTermText(tiers)).toBe(
    'Skonto für Anzahlung: 2 % Skonto bei 20 % Anzahlung, 5,5 % Skonto bei 50 % Anzahlung.',
  );
  expect(skontoTermText([])).toBe('');
});
