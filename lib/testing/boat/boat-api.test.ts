// Rule test: no Boat machine starts past the budget. Every method of the client runs here over the
// budget and names each request it sent, so a new method, or a new request of an old one, fails
// this test until its author shows it starts no machine past the budget (docs/technical/boat-budget.md). lib/conventions/boat-api-client.test.ts keeps every
// request in this client.
import { expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';

import { boatClient, fileDeadline } from './boat-api';
import { type BoatBudget, BoatBudgetRefusal } from './boat-budget';
import { permanent } from './boat-transfer';
import { temporaryDirectory } from '../temporary-directory';

const OVER = "$20.00 of the plan's $20.00 of Boat time is used this billing period, and $0.60 is left.";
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
  const id = 'bx_00000000';
  const signal = new AbortController().signal;
  // Every method with arguments valid for its signature, so each reaches its first request; the
  // type makes a new method fail to compile until it is added here.
  const calls: Record<keyof typeof client, () => unknown> = {
    withinBudget: () => client.withinBudget(),
    create: () => client.create({ type: 'large' }, 'idempotency'),
    sandbox: () => client.sandbox(id),
    limits: () => client.limits(signal),
    list: () => client.list({ purpose: 'werkflow-verify' }),
    start: () => client.start(id, 'true'),
    status: () => client.status(id, 7, { stdout: 0, stderr: 0 }),
    stop: () => client.stop(id, 7),
    upload: () => client.upload(id, '/home/user/run.tgz', new Uint8Array([1]), signal),
    download: () => client.download(id, '/home/user/run.tgz', '/dev/null', signal),
    usage: () => client.usage(id),
    delete: () => client.delete(id),
    saveSnapshot: () => client.saveSnapshot(id, 'werkflow-verify'),
    snapshotStatus: () => client.snapshotStatus('werkflow-verify'),
  };
  const sent: Record<string, string[]> = {};
  const outcomes: Record<string, string> = {};
  for (const [name, call] of Object.entries(calls)) {
    const before = requests.length;
    // Each outcome is asserted below: the refusal's line, or how the empty answer ended the call.
    outcomes[name] = await Promise.resolve()
      .then(call)
      .then(
        () => 'answered',
        (error: unknown) => {
          if (error instanceof BoatBudgetRefusal) return `refused: ${error.message}`;
          if (error instanceof Error && error.name === 'ZodError') return 'the empty answer fails its schema';
          return `failed: ${String(error)}`;
        },
      );
    sent[name] = requests.slice(before);
  }
  const refused = `refused: ${OVER}`;
  const unreadable = 'the empty answer fails its schema';
  expect(outcomes).toEqual({
    withinBudget: refused,
    create: refused,
    sandbox: unreadable,
    list: unreadable,
    limits: unreadable,
    start: unreadable,
    status: unreadable,
    stop: 'answered',
    upload: unreadable,
    download: unreadable,
    usage: unreadable,
    delete: unreadable,
    saveSnapshot: 'answered',
    snapshotStatus: unreadable,
  });
  expect(requests.filter((request) => START.test(request))).toEqual([]);
  expect(sent).toEqual({
    withinBudget: [],
    create: [],
    sandbox: ['GET /api/v1/sandboxes/bx_00000000'],
    limits: ['GET /api/v1/limits'],
    list: ['GET /api/v1/sandboxes'],
    start: ['POST /api/v1/sandboxes/bx_00000000/commands'],
    status: ['GET /api/v1/sandboxes/bx_00000000/commands/7'],
    stop: ['DELETE /api/v1/sandboxes/bx_00000000/commands/7'],
    upload: ['POST /api/v1/sandboxes/bx_00000000/files/upload-url'],
    download: ['POST /api/v1/sandboxes/bx_00000000/files/download-url'],
    usage: ['GET /api/v1/sandboxes/bx_00000000/usage'],
    delete: ['DELETE /api/v1/sandboxes/bx_00000000'],
    saveSnapshot: ['POST /api/v1/saved-snapshots'],
    snapshotStatus: ['GET /api/v1/saved-snapshots/werkflow-verify'],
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
  await expect(client.create({ type: 'large' }, 'idempotency')).rejects.toThrow('sandbox');
  expect(requests).toEqual(['POST /api/v1/sandboxes']);
  expect(bodies).toEqual([{ type: 'large', org: 'WerkFlow' }]);
  expect(client.withinBudget()).toEqual({ line: 'room left', machineLimit: 20 });
});

test('each snapshot upload has a fresh ten-minute deadline and shares session cancellation', () => {
  const session = new AbortController();
  const first = new AbortController();
  const timeout = spyOn(AbortSignal, 'timeout').mockReturnValueOnce(first.signal);
  try {
    const a = fileDeadline(session.signal);
    const b = fileDeadline(session.signal);
    expect(timeout.mock.calls).toEqual([[600_000], [600_000]]);
    first.abort();
    expect([a.aborted, b.aborted]).toEqual([true, false]);
    session.abort();
    expect(b.aborted).toBe(true);
  } finally {
    timeout.mockRestore();
  }
});

test('when the connection drops inside a refusal, a read counts by its status and a start stays a lost answer', async () => {
  const dropping = () => new ReadableStream({ pull: (controller) => controller.error(new Error('reset')) });
  const client = boatClient(
    'boat_secret',
    withinBudget,
    async () => new Response(dropping(), { status: 403 }),
  );
  const error = await client.sandbox('bx_test').catch((failure: unknown) => failure);
  expect(permanent(error)).toBe(true);
  // A lost answer is asked again with its key; a refused start is not.
  await expect(client.create({ type: 'large' }, 'start-1')).rejects.toThrow('reset');
});

test('a download whose file cannot be written, or whose request is refused, ends at once and lets go of its body', async () => {
  const folder = temporaryDirectory('boat-download-');
  for (const [status, target, failure] of [
    [200, join(folder, 'missing', 'results.tgz'), 'ENOENT'],
    [403, join(folder, 'results.tgz'), 'download of /home/user/results.tgz: 403'],
  ] as const) {
    let ended: unknown;
    let response = new Response();
    const client = boatClient('boat_secret', withinBudget, async (url, init) => {
      if (url.endsWith('/files/download-url')) return Response.json({ url: 'https://box.example/results' });
      // As a real body: one chunk, then nothing more until the request ends.
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(1));
          init?.signal?.addEventListener('abort', () => {
            ended = init.signal?.reason;
            controller.error(ended);
          });
        },
      });
      return (response = new Response(body, { status }));
    });
    const download = client.download(
      'bx_test',
      '/home/user/results.tgz',
      target,
      new AbortController().signal,
    );
    await expect(download).rejects.toThrow(failure);
    expect(ended).toBeInstanceOf(Error);
    expect(response.body?.locked).toBe(false);
  }
});
