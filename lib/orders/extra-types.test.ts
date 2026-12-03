import { describe, expect, test } from 'bun:test';
import { fieldExtrasSchema, type FieldOrderExtra } from './extra-types';

// The keys of a type and of every object type inside it.
type DeepKeys<T> = T extends readonly (infer Item)[]
  ? DeepKeys<Item>
  : T extends object
    ? { [Key in keyof T]-?: Key | DeepKeys<T[Key]> }[keyof T]
    : never;
type MoneyWord = 'cent' | 'price' | 'cost' | 'amount' | 'total' | 'margin' | 'net' | 'gross';
type MoneyKey = `${string}${MoneyWord | Capitalize<MoneyWord>}${string}` | MoneyWord;

describe('the field projection of a Nachtrag', () => {
  test('its type holds no price status or amount at any depth, only the price basis', () => {
    const moneyKeys: [Exclude<Extract<DeepKeys<FieldOrderExtra>, MoneyKey>, 'priceBasis'>] extends [never]
      ? true
      : false = true;
    expect(moneyKeys).toBe(true);
  });

  test('drops a price status, an amount and a priced step amount the database answers', () => {
    const [parsed] = fieldExtrasSchema.parse([
      {
        id: '97100000-0000-4000-8000-000000000101',
        artifactId: '97100000-0000-4000-8000-000000000102',
        version: 2,
        leadState: 'confirmed',
        decision: 'released',
        createdAt: '2027-03-01T08:00:00Z',
        revisionNumber: 1,
        title: 'Zusätzlicher Heizkörper Bad',
        changeDescription: 'Heizkörper im Bad ergänzen',
        requestedBy: 'Erika Musterfrau',
        authorizationState: 'authorized',
        authorizedBy: 'Erika Musterfrau',
        authorizationChannel: 'written_on_record',
        authorizedOn: '2027-03-01',
        priceBasis: 'time_and_material',
        scheduleImpact: null,
        priceStatus: 'agreed',
        amountCents: 45000,
        events: [],
      },
    ]);
    expect(JSON.stringify(parsed)).not.toMatch(/priceStatus|amountCents|45000/);
    expect(parsed?.priceBasis).toBe('time_and_material');
  });
});
