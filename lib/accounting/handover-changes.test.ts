import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { SKR03_EXPORT } from '@/lib/testing/fixtures/accounting-export';
import type { z } from '@/lib/zod';
import { handoverChangesSchema } from './handover-changes';

const id = SKR03_EXPORT.id;
const side = SKR03_EXPORT.items[0];
if (!side) throw new Error('Missing booking');
const line = {
  purpose: 'deposit',
  tax_category: 'S',
  tax_rate_basis_points: 1900,
  before: side,
  after: { ...side, document_number: 'R-90', contra_account_number: '1712' },
};
const document = { source_id: id, is_reversal: false, document_number: 'R-90', bookings: [line] };
const changes = { is_changed: true, unchanged_count: 5, documents: [], partners: [], settings: {} };
test('the comparison retains changed numbers on the booking, added reversals and removed lines', () => {
  const reversal = { ...document, is_reversal: true, bookings: [{ ...line, before: null }] };
  const result = handoverChangesSchema.parse({
    ...changes,
    documents: [{ ...document, bookings: [line, { ...line, after: null }] }, reversal],
  });
  expect(result.documents).toHaveLength(2);
  expect(result.documents[0]?.bookings[0]).toMatchObject({
    before: { document_number: side.document_number },
    after: { document_number: 'R-90', contra_account_number: '1712' },
  });
  expect(result.documents[0]?.bookings[1]?.after).toBeNull();
  expect(result.documents[1]?.bookings[0]?.before).toBeNull();
  expect(result.unchanged_count).toBe(5);
});
test('the two sides keep integer cents without rounding', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 999999999999 }), (amount_cents) => {
      const result = handoverChangesSchema.parse({
        ...changes,
        documents: [
          { ...document, bookings: [{ ...line, after: { ...side, amount_cents, document_number: 'R-90' } }] },
        ],
      });
      expect(result.documents[0]?.bookings[0]?.after?.amount_cents).toBe(amount_cents);
    }),
  );
});
test('names, missing partners and settings change independently of bookings', () => {
  const saved = SKR03_EXPORT.partners[0];
  const partners = [{ holder_id: id, before: [saved], after: [{ ...saved, name: 'Erle' }] }];
  expect(handoverChangesSchema.parse({ ...changes, partners }).partners[0]?.after?.[0]?.name).toBe('Erle');
  expect(
    handoverChangesSchema.parse({ ...changes, partners: [{ ...partners[0], before: null }] }).partners[0]
      ?.before,
  ).toBeNull();
  const settings = {
    chart: { before: 'SKR03', after: 'SKR04' },
    adviser_number: { before: 1001, after: 1002 },
    client_number: { before: 3, after: 6 },
    account_length: { before: 4, after: 5 },
    fiscal_year_start_month: { before: 1, after: 3 },
    reversal_style: { before: 'general_reversal', after: 'reversed_booking' },
  } satisfies z.output<typeof handoverChangesSchema>['settings'];
  expect(handoverChangesSchema.parse({ ...changes, settings }).settings).toEqual(settings);
});
test('a malformed comparison cannot count as changed or unchanged', () => {
  for (const patch of [
    {},
    { settings: { unknown: { before: 5, after: 6 } } },
    { settings: { chart: { before: 'SKR03', after: 'other' } } },
    { settings: { chart: { before: 'SKR03', after: 'SKR03' } } },
    { settings: { client_number: { before: 3, after: 6 }, account_length: { before: 4, after: 4 } } },
    { is_changed: false, documents: [document] },
    ...[
      { before: null, after: null },
      { after: side },
      { after: { ...side, side: 'bad' } },
      { after: { ...side, amount_cents: 1.3 } },
      { after: { ...side, amount_cents: 2 ** 53 } },
    ].map((change) => ({ documents: [{ ...document, bookings: [{ ...line, ...change }] }] })),
  ])
    expect(handoverChangesSchema.safeParse({ ...changes, ...patch }).success).toBe(false);
});
