// The real save of a customer's Zahlungsbedingungen over the in-memory
// database: a field worker is refused before any database access, another
// organization's customer is refused by the one database function the action
// calls, a malformed Skonto never reaches it, and the office's save carries
// its own organization and actor. supabase/tests/client_payment_terms.sql
// proves the function's refusals, grants and the drafts' terms.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import type { PaymentTerms } from '@/lib/invoices/customer-payment-terms';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownClientId = '97200000-0000-4000-8000-000000000001';
const foreignClientId = '97200000-0000-4000-8000-000000000009';
const terms: PaymentTerms = { paymentDueDays: 30, discountDays: 10, discountBasisPoints: 300 };

const world = installActionWorld({});
const revalidated: string[] = [];
mock.module('next/cache', () => ({
  updateTag: () => {},
  revalidatePath: (path: string) => revalidated.push(path),
  revalidateTag: () => {},
}));

const { saveCustomerPaymentTerms } = await import('@/lib/invoices/customer-payment-terms-actions');
const save = (clientId: string, value: PaymentTerms | null = terms) =>
  saveCustomerPaymentTerms({ clientId, expectedVersion: 0, terms: value });

// A field worker never writes a customer's terms.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['saveCustomerPaymentTerms', () => save(ownClientId)],
    ['saveCustomerPaymentTerms back to the settings', () => save(ownClientId, null)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

// Another organization's customer is refused by the one function call, with its code.
signInAs(world, 'buero');
const updatedAt = '2026-12-03T08:00:00.000000+00:00';
refuseForeignIds(world, new Map([[foreignClientId, 'client_not_found']]), {
  version: 1,
  clientId: ownClientId,
  updatedAt,
});
await assertRefused(
  world,
  [['saveCustomerPaymentTerms foreign customer', () => save(foreignClientId)]],
  { success: false, error: 'client_not_found' },
  'one-call',
);

// A form another session saved meanwhile is refused, and the answer renders the page with that
// session's terms, so the dialog opens on them next.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'stale_version' } });
revalidated.length = 0;
assert.deepEqual(await save(ownClientId), { success: false, error: 'stale_version' });
assert.deepEqual(revalidated, [`/kunden/${ownClientId}`]);
refuseForeignIds(world, new Map([[foreignClientId, 'client_not_found']]), {
  version: 1,
  clientId: ownClientId,
  updatedAt,
});

// A Skonto without its days, one past the Zahlungsziel and a bad id never reach the database.
await assertRefused(
  world,
  [
    ['Skonto without days', () => save(ownClientId, { ...terms, discountDays: null })],
    ['Skonto past the Zahlungsziel', () => save(ownClientId, { ...terms, discountDays: 31 })],
    ['bad customer id', () => save('not-a-uuid')],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// Büro saves in its own organization, as itself; „wie in den Einstellungen“ sends no terms. The answer
// names the customer and its row's stamp, so the saving tab skips the echo of its own save.
world.rpcCalls.length = 0;
const saved = { success: true, version: 1, clientId: ownClientId, updatedAt };
assert.deepEqual(await save(ownClientId), saved);
assert.deepEqual(await save(ownClientId, null), saved);
assert.deepEqual(
  world.rpcCalls.map((call) => [
    call.name,
    call.args.p_organization_id,
    call.args.p_actor_id,
    call.args.p_client_id,
    call.args.p_terms,
  ]),
  [
    ['save_client_payment_terms', ORGANIZATION_A, CALLER_ID, ownClientId, terms],
    ['save_client_payment_terms', ORGANIZATION_A, CALLER_ID, ownClientId, null],
  ],
);
