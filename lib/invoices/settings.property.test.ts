import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  saveInvoiceNumberSeriesSchema,
  saveInvoiceSettingsSchema,
  type InvoiceTermsValues,
  type NumberSeriesValues,
} from './settings';

// Property tests (docs/technical/testing.md, "Property tests"). The settings are those of
// docs/features/commercial-and-finance.md, "Invoice settings"; their limits are the saves' own
// (settings.ts, checked again by the invoice_number_series and invoice_settings tables): a series' name of 1 to
// 60 characters, a prefix of up to 20 letters, digits and . _ / -, the year or not, 1 to 10 minimum digits and a
// next number from 1 to 999,999,999; a Zahlungsziel of 0 to 365 days; a Skonto with both percent and days, its
// days within the Zahlungsziel.

type Settings = InvoiceTermsValues & NumberSeriesValues;

const settingsArbitrary: fc.Arbitrary<Settings> = fc
  .record({
    name: fc.stringMatching(/^[A-Za-z0-9äöüÄÖÜß]([A-Za-z0-9äöüÄÖÜß -]{0,58}[A-Za-z0-9äöüÄÖÜß])?$/),
    numberPrefix: fc.stringMatching(/^[A-Za-z0-9._/-]{0,20}$/),
    numberWithYear: fc.boolean(),
    numberMinDigits: fc.integer({ min: 1, max: 10 }),
    nextNumber: fc.integer({ min: 1, max: 999_999_999 }),
    active: fc.boolean(),
    paymentDueDays: fc.integer({ min: 0, max: 365 }),
    discount: fc.option(
      fc.record({
        basisPoints: fc.integer({ min: 1, max: 9999 }),
        share: fc.double({ min: 0, max: 1, noNaN: true }),
      }),
      { nil: null },
    ),
  })
  .filter(({ discount, paymentDueDays }) => discount === null || paymentDueDays >= 1)
  .map(({ discount, ...settings }) => ({
    ...settings,
    discountDays:
      discount === null ? null : Math.max(1, Math.floor(discount.share * settings.paymentDueDays)),
    discountBasisPoints: discount === null ? null : discount.basisPoints,
    numberYear: 2037,
  }));

const ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001';
/** Whether both saves accept their part of `settings`. */
const accepted = (settings: Record<string, unknown>): boolean =>
  saveInvoiceSettingsSchema.safeParse({ organizationId: ORGANIZATION_ID, expectedVersion: 0, settings })
    .success &&
  saveInvoiceNumberSeriesSchema.safeParse({ organizationId: ORGANIZATION_ID, series: null, values: settings })
    .success;

/** One broken rule at a time, each on valid settings; null where the rule cannot break them. */
const violations: Array<[string, (settings: Settings) => Record<string, unknown> | null]> = [
  ['an empty name', (settings) => ({ ...settings, name: ' ' })],
  ['a name of 61 characters', (settings) => ({ ...settings, name: 'N'.repeat(61) })],
  ['a space in the prefix', (settings) => ({ ...settings, numberPrefix: 'RE 2037' })],
  ['a prefix of 21 characters', (settings) => ({ ...settings, numberPrefix: 'R'.repeat(21) })],
  ['no minimum digit', (settings) => ({ ...settings, numberMinDigits: 0 })],
  ['eleven minimum digits', (settings) => ({ ...settings, numberMinDigits: 11 })],
  ['a next number of 0', (settings) => ({ ...settings, nextNumber: 0 })],
  ['a next number past the series', (settings) => ({ ...settings, nextNumber: 1_000_000_000 })],
  ['a fractional next number', (settings) => ({ ...settings, nextNumber: 1.5 })],
  ['a Zahlungsziel beyond a year', (settings) => ({ ...settings, paymentDueDays: 366 })],
  ['a negative Zahlungsziel', (settings) => ({ ...settings, paymentDueDays: -1 })],
  [
    'Skonto days without a percentage',
    (settings) =>
      settings.paymentDueDays < 1 ? null : { ...settings, discountDays: 1, discountBasisPoints: null },
  ],
  [
    'a Skonto percentage without days',
    (settings) => ({ ...settings, discountDays: null, discountBasisPoints: 200 }),
  ],
  [
    'Skonto days past the Zahlungsziel',
    (settings) =>
      settings.paymentDueDays >= 365
        ? null
        : { ...settings, discountDays: settings.paymentDueDays + 1, discountBasisPoints: 200 },
  ],
  [
    'a Skonto of 100 %',
    (settings) => ({ ...settings, discountDays: 1, paymentDueDays: 14, discountBasisPoints: 10_000 }),
  ],
];

describe('The saves of the invoice settings', () => {
  test('accept every valid number series, Zahlungsziel and Skonto', () => {
    fc.assert(
      fc.property(settingsArbitrary, (settings) => {
        expect(accepted(settings)).toBe(true);
      }),
    );
  });

  test('refuses each broken rule on its own', () => {
    fc.assert(
      fc.property(settingsArbitrary, fc.constantFrom(...violations), (settings, [, violate]) => {
        const broken = violate(settings);
        fc.pre(broken !== null);
        expect(accepted(broken)).toBe(false);
      }),
    );
  });
});
