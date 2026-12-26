import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { SKR03_EXPORT } from '@/lib/testing/fixtures/accounting-export';
import { parseHandoverDetail } from './handover-detail';

const id = SKR03_EXPORT.id;
const organization_id = '10240000-0000-0000-0000-000000000001';
const target = { organizationId: organization_id, exportId: id, month: '2026-01' };
const parseSaved = (value: unknown) => parseHandoverDetail(value, target);
const link = { organization_id, export_id: id };
const event = (state: string, actor_name: string | null = null) => ({
  ...link,
  state,
  actor_name,
  reason: state === 'rejected' ? 'Bitte prüfen' : null,
  created_at: SKR03_EXPORT.created_at,
});
const batch = {
  ...SKR03_EXPORT,
  organization_id,
  replaces_export_id: null,
  state: 'draft',
  events: [event('draft', 'Ada Test')],
  mapping_id: id,
  mapping: { ...SKR03_EXPORT.mapping, id, organization_id, version: 4, fiscal_year_start_month: 1 },
  items: SKR03_EXPORT.items.map((item, index) => ({
    ...item,
    ...link,
    position: index + 1,
    source_id: id.slice(0, -1) + [1, 2, 2, 3, 4, 4, 5][index],
    kind: 'customer_invoice',
    purpose: [3, 4].includes(index) ? 'deposit' : 'revenue',
    tax_category: 'S',
    tax_rate_basis_points: index === 1 ? 700 : 1900,
  })),
  partners: SKR03_EXPORT.partners.map((partner, index) => ({
    ...partner,
    ...link,
    holder_id: id.slice(0, -1) + (index + 1),
  })),
  totals: {
    customer_invoice: { ...SKR03_EXPORT.totals.customer_invoice, documents: 5, open_change_cents: 136262 },
  },
};
test('saved partners, both VAT rows, deductions and Storno survive grouping without a live invoice kind', () => {
  const result = parseSaved(batch);
  expect(result.documents.map((d) => d.sum_cents)).toEqual([119000, 17262, 23800, 95200, -119000]);
  expect(result.documents[1]?.bookings).toHaveLength(2);
  expect(result.documents[1]?.partner).toMatchObject({ name: 'Mustermann', first_name: 'Erika' });
  expect(result.documents[3]?.directions).toEqual(['1718 an 10001', '10001 an 8400']);
  expect(result.documents[0]).not.toHaveProperty('invoice_kind');
  expect(result).not.toHaveProperty('items');
  expect(result.documents[0]?.partner).not.toHaveProperty('street');
});
test('supplier debit subtracts, credit adds and the reversal stays separate on the same source', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 999999999999 }), (amount_cents) => {
      const item = {
        ...batch.items[0],
        source_id: id,
        kind: 'supplier_invoice',
        purpose: 'expense',
        account_number: '70023',
        amount_cents,
      };
      const result = parseSaved({
        ...batch,
        covered_kinds: ['supplier_invoice'],
        partners: [{ ...batch.partners[0], account_number: '70023' }],
        items: [
          { ...item, side: 'credit' },
          { ...item, is_reversal: true, side: 'debit', position: 2 },
        ],
        totals: {
          supplier_invoice: {
            documents: 2,
            bookings: 2,
            debit_cents: amount_cents,
            credit_cents: amount_cents,
            open_change_cents: 0,
          },
        },
      });
      expect(result.documents.map((d) => d.sum_cents)).toEqual([amount_cents, -amount_cents]);
    }),
  );
});
test('only draft can be handed over, only handed over can be accepted and both allow rejection', () => {
  expect(parseSaved(batch).allowedAnswers).toEqual(['handed_over', 'rejected']);
  expect(
    parseSaved({ ...batch, state: 'handed_over', events: [...batch.events, event('handed_over')] })
      .allowedAnswers,
  ).toEqual(['accepted', 'rejected']);
  expect(
    parseSaved({ ...batch, state: 'rejected', events: [...batch.events, event('rejected')] }).allowedAnswers,
  ).toEqual([]);
});
test('a late rejection retains acceptance, ties never decide state, missing names stay null and replaced is terminal', () => {
  const events = [...batch.events, event('handed_over'), event('accepted', 'Max Test')];
  expect(parseSaved({ ...batch, state: 'accepted', events }).allowedAnswers).toEqual(['rejected']);
  const result = parseSaved({
    ...batch,
    state: 'replaced',
    events: [...events, event('rejected', 'Bea Test'), event('replaced')],
  });
  expect(result.allowedAnswers).toEqual([]);
  expect(result.events.map((e) => [e.state, e.actor_name])).toEqual([
    ['draft', 'Ada Test'],
    ['handed_over', null],
    ['accepted', 'Max Test'],
    ['rejected', 'Bea Test'],
    ['replaced', null],
  ]);
  expect(result.events[0]).not.toHaveProperty('organization_id');
  expect(result.events[1]).not.toHaveProperty('label');
  expect(result.events[3]?.reason).toBe('Bitte prüfen');
});
test('unknown states, incomplete history, blank rejection, mixed batches and invalid totals fail closed', () => {
  for (const patch of [
    { state: 'other' },
    { events: [event('other')] },
    { events: [] },
    { state: 'accepted', events: [event('draft'), event('accepted')] },
    { state: 'rejected', events: [event('draft'), { ...event('rejected'), reason: '  ' }] },
    { events: [{ ...event('draft'), export_id: organization_id }] },
    { partners: [] },
    { totals: {} },
    ...[
      { organization_id: id },
      { kind: 'other' },
      { amount_cents: 2 ** 53 },
      { side: 'other' },
      { account_number: '99999' },
      { amount_cents: 12 },
    ].map((change) => ({ items: [{ ...batch.items[0], ...change }, ...batch.items.slice(1)] })),
  ])
    expect(() => parseSaved({ ...batch, ...patch })).toThrow('accounting_handover_invalid');
});

test('a saved batch belongs to the requested organization, id and starting month even for legacy ranges', () => {
  for (const patch of [
    { month: '2026-02' },
    { month: '2026' },
    { organizationId: id },
    { exportId: organization_id },
  ])
    expect(() => parseHandoverDetail(batch, { ...target, ...patch })).toThrow('accounting_handover_invalid');
  expect(parseSaved({ ...batch, period_to: '2026-02-03' }).period_to).toBe('2026-02-03');
  expect(() => parseSaved({ ...batch, mapping_id: organization_id })).toThrow('accounting_handover_invalid');
});
