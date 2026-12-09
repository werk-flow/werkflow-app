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
    // download takes its signal third, where status takes its offsets.
    const signal = new AbortController().signal;
    const third = name === 'download' ? signal : { stdout: 0, stderr: 0 };
    await Promise.resolve()
      .then(() => Reflect.apply(method, client, ['bx_00000000', 'bx_00000000', third, signal]))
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
    download: ['POST /api/v1/sandboxes/bx_00000000/files/download-url'],
    usage: ['GET /api/v1/sandboxes/bx_00000000/usage'],
    delete: ['DELETE /api/v1/sandboxes/bx_00000000'],
    saveSnapshot: ['POST /api/v1/saved-snapshots'],
    snapshotStatus: ['GET /api/v1/saved-snapshots/bx_00000000'],
  });
});

test('a retry of an accepted start learns its machine after the budget closed; a new start is refused', async () => {
  let within = true;
  const budget: BoatBudget = () =>
    within ? { within: true, line: 'room left' } : { within: false, line: OVER };
  const requests: string[] = [];
  let lost = true;
  const client = boatClient('boat_secret', budget, async (url, init) => {
    requests.push(`${new URL(url).pathname} ${new Headers(init?.headers).get('idempotency-key')}`);
    if (!lost) return Response.json({ sandbox: { id: 'bx_accepted', state: 'running' } });
    // Boat accepted the start, its answer was lost, and the budget closed meanwhile.
    lost = false;
    within = false;
    throw new TypeError('fetch failed');
  });
  await expect(client.create({ type: 'large' }, 'start-1')).rejects.toThrow('fetch failed');
  expect(await client.create({ type: 'large' }, 'start-1')).toBe('bx_accepted');
  // A refused key stays unasked: asking again with it asks the budget again.
  const refused = new BoatBudgetRefusal(OVER);
  await expect(client.create({ type: 'large' }, 'start-2')).rejects.toEqual(refused);
  await expect(client.create({ type: 'large' }, 'start-2')).rejects.toEqual(refused);
  expect(requests).toEqual(['/api/v1/sandboxes start-1', '/api/v1/sandboxes start-1']);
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
