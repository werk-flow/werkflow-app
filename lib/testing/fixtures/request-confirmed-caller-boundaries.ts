// The actual promotion of a caller whom the user confirmed despite matching
// customers, over the in-memory database: the confirmation counts only for the
// caller it names, never opens another organization's request, and does not
// stand in the way of a retry after a lost answer.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const caller = {
  caller_name: 'Erika Muster',
  caller_phone: '0301234567',
  caller_email: 'erika@example.test',
  caller_address: 'Hauptstraße 1, 10115 Berlin',
};
const request: Record<string, unknown> = {
  id: '60000000-0000-4000-8000-000000000001',
  organization_id: ORGANIZATION_A,
  client_id: null,
  status: 'offen',
  ...caller,
};
const foreignRequest = {
  ...request,
  id: '60000000-0000-4000-8000-000000000002',
  organization_id: ORGANIZATION_B,
};
const attemptKey = '61000000-0000-4000-8000-000000000001';

const world = installActionWorld({ client_requests: [request, foreignRequest] });
const { promoteCallerToClient } = await import('@/lib/requests/actions');
world.rpc = () => ({ data: { ...request }, error: null });
signInAs(world, 'buero');

const promote = (id: unknown, createDespiteMatches = true) =>
  promoteCallerToClient(
    String(id),
    { createDespiteMatches, confirmedCaller: JSON.stringify(Object.values(caller)) },
    attemptKey,
  );
const promotion = {
  name: 'promote_client_request_caller',
  args: {
    p_actor_id: CALLER_ID,
    p_organization_id: ORGANIZATION_A,
    p_request_id: request.id,
    p_name: 'Erika Muster',
    p_client_type: 'privat',
    p_attempt_key: attemptKey,
  },
};

assert.deepEqual(await promote(foreignRequest.id), { success: false, error: 'request_not_found' });

// A colleague corrected any one field since: neither press creates anything.
for (const field of Object.keys(caller)) {
  Object.assign(request, caller, { [field]: null });
  for (const createDespiteMatches of [false, true])
    assert.deepEqual(await promote(request.id, createDespiteMatches), {
      success: false,
      error: 'request_changed',
    });
}
assert.deepEqual(world.rpcCalls, []);

// The confirmed caller is still the saved one.
Object.assign(request, caller);
assert.ok((await promote(request.id)).success);
assert.deepEqual(world.rpcCalls, [promotion]);

// The first press landed and its answer was lost. The retry reaches the first result, whoever is saved now,
// also when the name is gone: the database function knows the retry by its key.
Object.assign(request, {
  client_id: '70000000-0000-4000-8000-000000000001',
  caller_name: null,
  caller_phone: '0301234568',
});
assert.ok((await promote(request.id)).success);
assert.deepEqual(world.rpcCalls, [promotion, { ...promotion, args: { ...promotion.args, p_name: '' } }]);
