import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  signInAs,
} from '@/lib/testing/fixtures/action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from '@/lib/testing/fixtures/page-render';

setSystemTime(new Date('2026-11-30T23:01:00Z'));
const world = await installPageWorld({});
const { default: Page } = await import('@/app/(app)/rechnungen/(record)/buchhaltung/[monat]/page');
const { readAccountingMonth } = await import('@/lib/accounting/month-read');
const month = '2026-11';
const page =
  (monat = month) =>
  () =>
    Page({ params: Promise.resolve({ monat }) });
for (const role of ['employee', null] as const) {
  signInAs(world, role);
  assert.equal(await refusal(page()), 'redirect:/dashboard');
  assert.equal(await readAccountingMonth(ORGANIZATION_A, month), 'not_authorized');
}
signInAs(world, 'admin');
assert.equal(await readAccountingMonth(ORGANIZATION_B, month), 'not_authorized');
for (const invalid of ['2026-12', '2027-01', '2026-1', '2026-13', '1999-12']) {
  assert.equal(await refusal(page(invalid)), 'notFound');
}
assert.equal(world.adminClientRequests, 0);
const period = { period_from: '2026-11-01', period_to: '2026-11-30' };
const empty = { documents: 0, bookings: 0, debit_cents: 0, credit_cents: 0, open_change_cents: 0 };
const preview = {
  ...period,
  covered_kinds: ['customer_invoice'],
  totals: { customer_invoice: empty },
  sum_cents: 0,
  document_count: 0,
  documents: [],
  findings: [],
  fingerprint: 'ab'.repeat(32),
  replaces_export_id: null,
  changes: null,
};
let answer: unknown = preview;
let listed = '2026-11-01';
world.rpc = ({ name }) => ({
  data:
    name === 'list_accounting_months'
      ? {
          rows: [{ month: listed, state: 'open', finding_count: null, document_count: 1, sum_cents: 100 }],
          next_before: null,
        }
      : answer,
  error: null,
});
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.activeOrganizationCookie = ORGANIZATION_B;
  world.rpcCalls.length = 0;
  const parts = await renderTree(page());
  assert.ok(parts.some((part) => field(part, 'props', 'result') === 'empty'));
  const actor = { p_actor_id: CALLER_ID, p_organization_id: ORGANIZATION_A };
  assert.deepEqual(world.rpcCalls, [
    { name: 'list_accounting_months', args: { ...actor, p_before: '2026-12-01', p_limit: 1 } },
    {
      name: 'preview_accounting_export',
      args: { ...actor, p_period_from: period.period_from, p_period_to: period.period_to, p_tax_splits: [] },
    },
  ]);
}
const read = () => readAccountingMonth(ORGANIZATION_A, month);
answer = { ...preview, covered_kinds: ['customer_payment'], totals: { customer_payment: empty } };
assert.equal(await read(), 'unsupported');
answer = { ...preview, period_from: '2026-11-02' };
assert.equal(await read(), null);
answer = {};
assert.equal(await read(), null);
listed = '2026-10-01';
assert.equal(await read(), 'empty');
assert.equal(world.rpcCalls.at(-1)?.name, 'list_accounting_months');
world.rpc = () => ({ data: null, error: { message: 'not_authorized' } });
assert.equal(await read(), 'not_authorized');
world.rpc = () => ({ data: null, error: { message: 'connection failure' } });
assert.equal(await read(), null);
