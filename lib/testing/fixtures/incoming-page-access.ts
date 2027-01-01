import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { installPageWorld, refusal } from './page-render';

const world = await installPageWorld({});
const { default: Page } = await import('@/app/(app)/rechnungen/eingang/page');
const { readIncomingPage } = await import('@/lib/incoming-invoices/page-read');
const open = () => Page({ searchParams: Promise.resolve({ organisation: ORGANIZATION_B }) });
signInAs(world, 'employee');
assert.match(await refusal(open), /^redirect:\/dashboard$/);
assert.equal(world.adminClientRequests, 0);
world.rpc = ({ args }) =>
  args.p_organization_id === ORGANIZATION_A
    ? {
        data: {
          total: 0,
          has_any: false,
          to_check_count: 0,
          credit_expected_count: 2,
          disputed_count: 0,
          rows: [],
        },
        error: null,
      }
    : { data: null, error: { code: 'P0001', message: 'not_authorized' } };
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.activeOrganizationCookie = ORGANIZATION_B;
  world.rpcCalls.length = 0;
  const page = await open();
  assert.ok(page);
  const call = world.rpcCalls.find((c) => c.name === 'list_supplier_invoice_page');
  assert.equal(call?.args.p_actor_id, CALLER_ID);
  assert.equal(call?.args.p_organization_id, ORGANIZATION_A);
  assert.equal(call?.args.p_state, 'to_check');
}
await assert.rejects(
  readIncomingPage(CALLER_ID, ORGANIZATION_B, { status: 'to_check', search: '', page: 1 }),
  /incoming_read_failed/,
);
