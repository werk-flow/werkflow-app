import { describe, expect, test } from 'bun:test';

import { recordChargingBasisSchema, resolveChargingPricing } from './charging-basis';

const conditionId = '38930000-0000-4000-8000-000000000070';
const leistung = (
  id: string,
  kind: 'arbeit' | 'anfahrt',
  listPriceCents: number,
  ownPriceCents: number | null = null,
) => ({
  id: `38930000-0000-4000-8000-0000000000${id}`,
  kind,
  number: `L-${id}`,
  name: `Leistung ${id}`,
  unit: kind === 'arbeit' ? 'hour' : 'flat_rate',
  taxRateBasisPoints: 1900,
  priceVersionId: `38930000-0000-4000-8000-0000000001${id}`,
  listPriceCents,
  ownPriceCents,
});
const condition = (material: number, arbeit: number, anfahrt: number) => ({
  id: conditionId,
  version: 2,
  validFrom: '2026-03-01',
  materialDiscountTenths: material,
  arbeitDiscountTenths: arbeit,
  anfahrtDiscountTenths: anfahrt,
});

describe('a „nach Aufwand“ snapshot prices each rate as a new offer Position for the customer on the day', () => {
  test.each([
    ['no condition: the list price', null, leistung('80', 'arbeit', 7200), 7200, 'listenpreis'],
    [
      'a condition without discount: still the list price',
      condition(100, 0, 0),
      leistung('80', 'arbeit', 7200),
      7200,
      'listenpreis',
    ],
    [
      '12,5 % on Arbeit, rounded half away from zero once',
      condition(0, 125, 0),
      leistung('80', 'arbeit', 7250),
      6344,
      'kundenkondition',
    ],
    [
      'the Anfahrt discount, not the Arbeit one',
      condition(0, 500, 100),
      leistung('82', 'anfahrt', 4500),
      4050,
      'kundenkondition',
    ],
    [
      'an own price takes no discount',
      condition(0, 500, 500),
      leistung('82', 'anfahrt', 4500, 3900),
      3900,
      'kundenkondition',
    ],
    ['an own price of 0 stands', condition(0, 0, 0), leistung('81', 'arbeit', 5200, 0), 0, 'kundenkondition'],
    ['100 % off', condition(0, 1000, 0), leistung('81', 'arbeit', 5200), 0, 'kundenkondition'],
    [
      'an own price on a day without a list price',
      condition(0, 500, 0),
      { ...leistung('81', 'arbeit', 5200, 4800), listPriceCents: null, priceVersionId: null },
      4800,
      'kundenkondition',
    ],
  ] as const)('%s', (_label, dayCondition, input, priceCents, source) => {
    const pricing = resolveChargingPricing({ condition: dayCondition, leistungen: [input] });
    expect(pricing.rates).toEqual([
      {
        leistungId: input.id,
        kind: input.kind,
        number: input.number,
        name: input.name,
        unit: input.unit,
        unitLabel: input.kind === 'arbeit' ? 'Std' : 'psch',
        taxRateBasisPoints: 1900,
        priceVersionId: input.priceVersionId,
        listPriceCents: input.listPriceCents,
        priceCents,
        source,
      },
    ]);
  });

  test('the snapshot names the condition of the day and its material discount, 0 without one', () => {
    expect(resolveChargingPricing({ condition: condition(150, 0, 0), leistungen: [] })).toEqual({
      condition: { id: conditionId, version: 2, validFrom: '2026-03-01' },
      materialDiscountTenths: 150,
      rates: [],
    });
    expect(resolveChargingPricing({ condition: null, leistungen: [] })).toEqual({
      condition: null,
      materialDiscountTenths: 0,
      rates: [],
    });
  });

  test('a rate with neither a list price nor an own price is no snapshot', () => {
    expect(() =>
      resolveChargingPricing({
        condition: null,
        leistungen: [{ ...leistung('80', 'arbeit', 7200), listPriceCents: null, priceVersionId: null }],
      }),
    ).toThrow(RangeError);
  });

  test('a stored unit outside the list keeps its code as label', () => {
    const [rate] = resolveChargingPricing({
      condition: null,
      leistungen: [{ ...leistung('80', 'arbeit', 100), unit: 'mannstunde' }],
    }).rates;
    expect(rate?.unitLabel).toBe('mannstunde');
  });
});

describe('a recorded basis needs its facts, and a change its reason', () => {
  const base = {
    target: { targetType: 'job', targetId: '38930000-0000-4000-8000-000000000050' },
    expectedVersion: 0,
    attemptKey: '38930000-0000-4000-8000-0000000000a1',
    reason: '',
    orderedByName: 'Erika Musterfrau',
    orderedOn: '2026-07-15',
    orderChannel: 'telefon',
    note: '',
    basis: { kind: 'nach_aufwand' },
    skontoTiers: [],
  } as const;
  test.each([
    ['a first version without reason', base, true],
    [
      'the largest PostgreSQL integer version',
      { ...base, expectedVersion: 2147483647, reason: 'Change' },
      true,
    ],
    [
      'a version outside PostgreSQL integer range',
      { ...base, expectedVersion: 2147483648, reason: 'Change' },
      false,
    ],
    ['a change without reason', { ...base, expectedVersion: 1, reason: '  ' }, false],
    ['a change with reason', { ...base, expectedVersion: 1, reason: 'Festpreis vereinbart' }, true],
    ['no ordering person', { ...base, orderedByName: ' ' }, false],
    [
      'a Festpreis without text',
      { ...base, basis: { kind: 'festpreis', fixedPriceCents: 100, fixedPriceText: '' } },
      false,
    ],
    [
      'a negative Festpreis',
      { ...base, basis: { kind: 'festpreis', fixedPriceCents: -1, fixedPriceText: 'x' } },
      false,
    ],
    [
      'a Festpreis',
      { ...base, basis: { kind: 'festpreis', fixedPriceCents: 48000, fixedPriceText: 'Tausch' } },
      true,
    ],
  ] as const)('%s', (_label, input, valid) => {
    expect(recordChargingBasisSchema.safeParse(input).success).toBe(valid);
  });
});
