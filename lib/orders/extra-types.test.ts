import { describe, expect, test } from 'bun:test';
import type { ChargingBasisVersion } from './charging-basis';
import {
  extraOfferWork,
  fieldExtraStateSchema,
  newExtraOffer,
  type FieldExtraState,
  type OfficeOrderExtra,
} from './extra-types';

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

describe('whether the office may start a Nachtragsangebot', () => {
  type OfferFacts = Pick<OfficeOrderExtra, 'leadState' | 'decision' | 'offers' | 'events' | 'revisionNumber'>;
  const reported: OfferFacts = {
    leadState: 'reported',
    decision: 'open',
    offers: [],
    events: [],
    revisionNumber: 1,
  };
  const ready = { baseline: true, customer: true };

  test('offers it on work with a baseline and a customer', () => {
    expect(newExtraOffer(reported, ready)).toBe('ready');
  });

  test('says why not on work without a customer, which create_extra_offer refuses', () => {
    expect(newExtraOffer(reported, { baseline: true, customer: false })).toBe('no_customer');
  });

  test('says why not once neither an order nor a Festpreis applies to the work', () => {
    expect(newExtraOffer(reported, { baseline: false, customer: true })).toBe('no_baseline');
    expect(newExtraOffer(reported, { baseline: false, customer: false })).toBe('no_baseline');
  });

  test('takes none for a withdrawn or declined Nachtrag, or a revision offered or agreed „nach Aufwand“', () => {
    expect(newExtraOffer({ ...reported, leadState: 'withdrawn' }, ready)).toBe('none');
    expect(newExtraOffer({ ...reported, decision: 'declined' }, ready)).toBe('none');
    const open: OfficeOrderExtra['offers'][number] = {
      offerId: crypto.randomUUID(),
      offerNumber: 'ANG-1',
      status: 'gesendet',
      current: true,
    };
    expect(newExtraOffer({ ...reported, offers: [open] }, ready)).toBe('none');
    expect(newExtraOffer({ ...reported, offers: [{ ...open, current: false }] }, ready)).toBe('ready');
    const frozen: OfficeOrderExtra['events'][number] = {
      id: crypto.randomUUID(),
      type: 'agreed',
      reason: null,
      createdAt: '2026-12-11T09:00:00Z',
      revisionNumber: 1,
      actorName: null,
      priceStatus: 'agreed',
      amountCents: null,
    };
    expect(newExtraOffer({ ...reported, events: [frozen] }, ready)).toBe('none');
  });
});

describe("the pre-check of a Nachtragsangebot from the page's reads", () => {
  const festpreis: Pick<ChargingBasisVersion, 'basis'> = {
    basis: { kind: 'festpreis', fixedPriceCents: 48000, fixedPriceText: 'Spülkasten' },
  };
  const aufwand: Pick<ChargingBasisVersion, 'basis'> = {
    basis: { kind: 'nach_aufwand', pricing: { condition: null, materialDiscountTenths: 0, rates: [] } },
  };

  test('an order, or a Festpreis as the newest version, is a baseline; „nach Aufwand“ or none is not', () => {
    expect(extraOfferWork({ ordered: true, versions: [aufwand], customer: true }).baseline).toBe(true);
    expect(extraOfferWork({ ordered: false, versions: [festpreis, aufwand], customer: true }).baseline).toBe(
      true,
    );
    expect(extraOfferWork({ ordered: false, versions: [aufwand, festpreis], customer: true }).baseline).toBe(
      false,
    );
    expect(extraOfferWork({ ordered: false, versions: [], customer: true }).baseline).toBe(false);
  });

  test('a read that failed leaves its half to the server', () => {
    expect(extraOfferWork({ ordered: false, versions: null, customer: null })).toEqual({
      baseline: true,
      customer: true,
    });
    expect(extraOfferWork({ ordered: true, versions: [], customer: false }).customer).toBe(false);
  });
});
