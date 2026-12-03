import { describe, expect, test } from 'bun:test';
import { fieldExtraStateSchema, type FieldExtraState } from './extra-types';

// The keys of a type and of every object type inside it.
type DeepKeys<T> = T extends readonly (infer Item)[]
  ? DeepKeys<Item>
  : T extends object
    ? { [Key in keyof T]-?: Key | DeepKeys<T[Key]> }[keyof T]
    : never;
type MoneyWord = 'cent' | 'price' | 'cost' | 'amount' | 'total' | 'margin' | 'net' | 'gross' | 'version';
type MoneyKey = `${string}${MoneyWord | Capitalize<MoneyWord>}${string}` | MoneyWord;

describe('where a Nachtrag stands for the field and the project lead', () => {
  test('its type holds no price status, amount or version at any depth', () => {
    const moneyKeys: [Extract<DeepKeys<FieldExtraState>, MoneyKey>] extends [never] ? true : false = true;
    expect(moneyKeys).toBe(true);
  });

  test('drops a price status, an amount, a version and the steps the database answers', () => {
    const parsed = fieldExtraStateSchema.parse({
      leadState: 'confirmed',
      decision: 'released',
      returnReason: null,
      priceStatus: 'agreed',
      amountCents: 45000,
      version: 7,
      events: [{ type: 'priced', amountCents: 45000 }],
    });
    expect(parsed).toEqual({ leadState: 'confirmed', decision: 'released', returnReason: null });
  });
});
