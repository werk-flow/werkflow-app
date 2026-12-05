// Rule test: no Boat machine starts past the budget. Every method of the client runs here over the
// budget and names each request it sent, so a new method, or a new request of an old one, fails
// this test until its author shows it starts no machine past the budget (owner decision 2026-12-04,
// "Cap at $20 a month"). lib/conventions/boat-api-client.test.ts keeps every request in this client.
import { expect, test } from 'bun:test';

import { boatClient } from './boat-api';
import { type BoatBudget, BoatBudgetRefusal } from './boat-budget';

const OVER = '$19.40 of the $20.00 Boat budget is spent this billing period.';
const overBudget: BoatBudget = () => ({ within: false, line: OVER });
const withinBudget: BoatBudget = () => ({ within: true, line: 'room left' });

/** A Boat request that starts a machine: a create, or a fork or resume of one. */
const START = /^POST \/api\/v1\/sandboxes(?:\/[^/]+\/(?:fork|resume))?$/;

/** A client whose every request is recorded and answered with an empty success. */
function recordingClient(budget: BoatBudget) {
  const requests: string[] = [];
  const bodies: unknown[] = [];
  const client = boatClient('boat_secret', budget, async (url, init) => {
    requests.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    if (typeof init?.body === 'string') bodies.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  });
  return { client, requests, bodies };
}

test('over the budget, no method of the client sends a start, and a create says why', async () => {
  const { client, requests } = recordingClient(overBudget);
  const sent: Record<string, string[]> = {};
  for (const [name, method] of Object.entries(client)) {
    const before = requests.length;
    // Arguments of every shape a method takes; a schema refusal of the empty answer is fine here.
    await Promise.resolve()
      .then(() =>
        Reflect.apply(method, client, [
          'bx_00000000',
          'bx_00000000',
          { stdout: 0, stderr: 0 },
          new AbortController().signal,
        ]),
      )
      .catch((error: unknown) => {
        if (name === 'create' || name === 'withinBudget') expect(error).toEqual(new BoatBudgetRefusal(OVER));
      });
    sent[name] = requests.slice(before);
  }
  expect(requests.filter((request) => START.test(request))).toEqual([]);
  // A command runs on a machine the run already holds: acquireMachine asks the budget before reuse.
  expect(sent).toEqual({
    withinBudget: [],
    create: [],
    sandbox: ['GET /api/v1/sandboxes/bx_00000000'],
    list: ['GET /api/v1/sandboxes'],
    start: ['POST /api/v1/sandboxes/bx_00000000/commands'],
    status: ['GET /api/v1/sandboxes/bx_00000000/commands/bx_00000000'],
    stop: ['DELETE /api/v1/sandboxes/bx_00000000/commands/bx_00000000'],
    upload: ['POST /api/v1/sandboxes/bx_00000000/files/upload-url'],
    download: [],
    usage: ['GET /api/v1/sandboxes/bx_00000000/usage'],
    delete: ['DELETE /api/v1/sandboxes/bx_00000000'],
    saveSnapshot: ['POST /api/v1/saved-snapshots'],
    snapshotStatus: ['GET /api/v1/saved-snapshots/bx_00000000'],
  });
});

test("within the budget, a create reaches Boat and bills the budget's organization", async () => {
  const { client, requests, bodies } = recordingClient(withinBudget);
  // The empty answer holds no sandbox, so the create fails after its request went out.
  const created = await client.create({ type: 'large' }, 'idempotency').catch(() => null);
  expect(created).toBeNull();
  expect(requests).toEqual(['POST /api/v1/sandboxes']);
  expect(bodies).toEqual([{ type: 'large', org: 'WerkFlow' }]);
  expect(client.withinBudget()).toBe('room left');
});
