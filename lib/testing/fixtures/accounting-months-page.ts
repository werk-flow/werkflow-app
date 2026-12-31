import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from './page-render';

const world = await installPageWorld({
  accounting_mapping_versions: [{ organization_id: ORGANIZATION_B, version: 1 }],
});
const { default: AccountingMonthsPage } = await import('@/app/(app)/rechnungen/buchhaltung/page');
const { AccountingMonthsContent } = await import('@/components/rechnungen/accounting-months-content');
const { readAccountingMonths } = await import('@/lib/accounting/months-read');

const newer = { month: '2025-11-01', state: 'open', document_count: 2, sum_cents: 34700, finding_count: 1 };
const older = { ...newer, month: '2025-10-01', finding_count: null };
let answer: 'ok' | 'empty' | 'failed' | 'malformed' = 'ok';
world.rpc = ({ name, args }) => {
  assert.equal(name, 'list_accounting_months');
  if (args.p_organization_id === ORGANIZATION_B || (answer === 'failed' && args.p_before)) {
    return { data: null, error: { code: 'P0001', message: 'not_authorized' } };
  }
  if (answer === 'empty') return { data: { rows: [], next_before: null }, error: null };
  if (!args.p_before) return { data: { rows: [newer], next_before: newer.month }, error: null };
  return { data: { rows: [answer === 'malformed' ? {} : older], next_before: null }, error: null };
};

async function shown() {
  world.rpcCalls.length = 0;
  const content = (await renderTree(AccountingMonthsPage)).find(
    (element) => element.type === AccountingMonthsContent,
  );
  assert.ok(content, 'the page rendered no list');
  assert.equal(content.key, ORGANIZATION_A, 'retained months must reset with the organization');
  return field(content, 'props', 'result');
}

for (const role of ['employee', null] as const) {
  signInAs(world, role);
  world.adminClientRequests = 0;
  assert.match(await refusal(AccountingMonthsPage), role ? /^redirect:\/dashboard$/ : /^redirect:/);
  assert.equal(world.adminClientRequests, 0);
}

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.activeOrganizationCookie = ORGANIZATION_B;
  assert.deepEqual(await shown(), { kind: 'months', rows: [newer, older] });
  assert.deepEqual(
    world.rpcCalls.map(({ args }) => [args.p_actor_id, args.p_organization_id, args.p_before]),
    [
      [CALLER_ID, ORGANIZATION_A, undefined],
      [CALLER_ID, ORGANIZATION_A, newer.month],
    ],
  );
}
await assert.rejects(readAccountingMonths(CALLER_ID, ORGANIZATION_B), /accounting_months_read_failed/);
assert.equal(world.rpcCalls.at(-1)?.args.p_organization_id, ORGANIZATION_B);
answer = 'failed';
assert.equal(await shown(), null, 'a failed second page left the first page standing');
answer = 'malformed';
assert.equal(await shown(), null, 'a malformed row disappeared');
answer = 'empty';
assert.deepEqual(await shown(), { kind: 'no-accounts' }, 'a foreign mapping counted as our own');
world.tables.accounting_mapping_versions = [
  { organization_id: ORGANIZATION_A, version: 1, customer_invoices_from: '2025-01-01' },
];
assert.equal(field(await shown(), 'kind'), 'no-months');
