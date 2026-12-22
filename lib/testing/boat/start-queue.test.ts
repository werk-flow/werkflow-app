// Rule test: only the first live run on a workstation may request a Boat start, after checking
// the member's capacity, the quoted price and the budget (werk-flow/werkflow-planning#1053).
import { expect, spyOn, test } from 'bun:test';
import { mkdirSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { temporaryDirectory } from '../temporary-directory';

import { BoatError, boatClient, type BoatClient, type Sandbox } from './boat-api';
import { BoatBudgetRefusal, budgetVerdict } from './boat-budget';
import { createMachine } from './boat-machine';

const full = Array.from({ length: 20 }, (_, i) => ({
  id: `bx_${String(i).padStart(8, '0')}`,
  state: 'running',
  access: 'owner' as const,
}));
const free = { nextStartDollars: 0 };
const epoch = Date.parse('2026-12-01T10:00:00Z');
const budget = {
  spent: 1,
  cap: 20,
  reserve: 1,
  read_at: new Date(epoch).toISOString(),
  period_end: '2026-12-17T00:00:00Z',
};

function queue(records = temporaryDirectory('boat-start-'), machineLimit?: number) {
  const calls: string[] = [];
  const lines: string[] = [];
  const waits: number[] = [];
  const controller = new AbortController();
  const state = {
    listings: new Array<Sandbox[]>(),
    prices: new Array<Awaited<ReturnType<BoatClient['limits']>>>(),
    refusals: new Array<Response>(),
    elapsed: 0,
    within: true,
    machineLimit,
    denyDelete: false,
  };
  const client = boatClient(
    'test',
    () => {
      const reading = { ...budget, left: state.within ? 19 : 0, machine_limit: state.machineLimit };
      return budgetVerdict({ state: { budget: reading } }, new Date(epoch));
    },
    async (url, init) => {
      const { pathname, searchParams } = new URL(url);
      const method = init?.method;
      calls.push(`${method} ${pathname.slice('/api/v1/'.length)}`);
      if (method === 'GET' && pathname.endsWith('/sandboxes')) {
        expect(searchParams.get('org')).toBe('WerkFlow');
        expect(searchParams.has('label')).toBe(false);
        return Response.json({ sandboxes: state.listings.shift() ?? [] });
      }
      if (pathname.endsWith('/limits')) {
        expect(searchParams.get('org')).toBe('WerkFlow');
        return Response.json(state.prices.shift() ?? free);
      }
      if (method === 'DELETE')
        return state.denyDelete
          ? Response.json({ code: 'forbidden' }, { status: 403 })
          : Response.json({ operation: { id: 'op', status: 'pending' } });
      if (pathname.endsWith('/commands')) return Response.json({ exitCode: 0, stdout: '' });
      if (pathname.endsWith('/stop')) return Response.json({}, { status: 202 });
      const refusal = method === 'POST' && state.refusals.shift();
      return refusal || Response.json({ sandbox: { id: 'bx_created', state: 'ready' } });
    },
  );
  const start = (
    wait = async (ms: number) => {
      waits.push(ms);
      state.elapsed += ms;
    },
    purpose: 'run' | 'snapshot' = 'run',
  ) =>
    createMachine(client, {
      records,
      signal: controller.signal,
      now: () => epoch + state.elapsed,
      wait,
      log: (line) => lines.push(line),
      name: 'test',
      from: undefined,
      ttlSeconds: 600,
      purpose,
    });
  const tickets = join(records, 'starts', 'queue');
  const starts = () => calls.filter((call) => call === 'POST sandboxes').length;
  return { state, records, tickets, calls, lines, waits, starts, start, controller, client };
}

test('a later run makes no Boat request until the first leaves, even after 30 minutes in line', async () => {
  const first = queue();
  const next = queue(first.records);
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  first.state.listings.push(full);
  const earlier = first.start(async () => {
    held.resolve();
    await release.promise;
  });
  await Promise.race([held.promise, earlier]);
  expect(first.starts()).toBe(0);
  await next.start(async () => {
    expect(next.calls).toEqual([]);
    next.state.elapsed += 31 * 60_000;
    release.resolve();
    await earlier;
  });
  expect(first.starts()).toBe(1);
  expect(next.starts()).toBe(1);
  expect(next.lines).toEqual([expect.stringContaining('place 2'), expect.stringContaining('place 1')]);
  expect(readdirSync(first.tickets)).toEqual([]);
});

test('a killed waiter leaves no obstacle to a start', async () => {
  const run = queue();
  mkdirSync(run.tickets, { recursive: true });
  writeFileSync(join(run.tickets, '1-2147483647-dead'), '');
  await run.start();
  expect(run.starts()).toBe(1);
  expect(run.waits).toEqual([]);
  expect(readdirSync(run.tickets)).toEqual([]);
});

test('a full house waits without starting until a place frees, counting only this member across all labels', async () => {
  const run = queue();
  run.state.listings.push(full, full, [
    ...full.slice(1),
    { id: 'bx_teammate', state: 'running', access: 'use' },
  ]);
  await run.start();
  expect(run.starts()).toBe(1);
  expect(run.calls.indexOf('POST sandboxes')).toBe(6);
  expect(run.lines).toHaveLength(2);
  expect(run.waits).toEqual([5000, 5000]);
});

test('a published cap of 20 allows ten machines and waits at twenty', async () => {
  for (const count of [10, 20]) {
    const run = queue(undefined, 20);
    run.state.listings.push(full.slice(0, count));
    await run.start();
    expect(run.waits).toEqual(count === 20 ? [5000] : []);
    expect(run.starts()).toBe(1);
  }
});

test('only the oldest local idle machine goes before the start', async () => {
  const run = queue();
  for (const [id, at] of [
    ['bx_00000000', epoch],
    ['bx_00000001', epoch - 1000],
  ] as const) {
    const path = join(run.records, id + '.json');
    writeFileSync(path, JSON.stringify({ id }));
    utimesSync(path, new Date(at), new Date(at));
  }
  writeFileSync(join(run.records, 'other.json.taken-run'), JSON.stringify({ id: 'bx_00000002' }));
  run.state.listings.push(full, full.slice(2));
  await run.start();
  expect(run.calls).toEqual([
    'GET sandboxes',
    'GET limits',
    'DELETE sandboxes/bx_00000001',
    'GET sandboxes',
    'GET limits',
    'POST sandboxes',
    'GET sandboxes/bx_created',
  ]);
  expect(run.starts()).toBe(1);
  expect(readdirSync(run.records).sort()).toEqual(['bx_00000000.json', 'other.json.taken-run', 'starts']);
});

test('a refused delete ends the wait without a start', async () => {
  const run = queue();
  writeFileSync(join(run.records, 'other.json'), JSON.stringify({ id: 'bx_00000000' }));
  run.state.listings.push(full);
  run.state.denyDelete = true;
  await expect(run.start()).rejects.toThrow('403');
  expect(run.starts()).toBe(0);
  expect(readdirSync(run.tickets)).toEqual([]);
});

const remote: Sandbox = {
  id: 'bx_remote01',
  state: 'idle',
  access: 'owner',
  labels: { purpose: 'werkflow-verify', workstation: 'elsewhere' },
};
const rest = [...full.slice(2), { ...remote, id: 'bx_remote02' }];

test('a stale record frees nothing, a remote stop must show in the list before a start', async () => {
  const run = queue();
  writeFileSync(join(run.records, 'other.json'), JSON.stringify({ id: 'bx_gone0001' }));
  run.state.listings.push([remote, ...rest], [{ ...remote, state: 'archiving' }, ...rest], rest);
  await run.start();
  expect(run.calls.slice(2, 4)).toEqual([
    'POST sandboxes/bx_remote01/commands',
    'POST sandboxes/bx_remote01/stop',
  ]);
  expect(run.calls.indexOf('POST sandboxes')).toBe(8);
  expect(run.waits).toEqual([5000]);
  expect(run.starts()).toBe(1);
});

test('a remote reaper wins the race so the queue recounts before probing a second machine', async () => {
  const run = queue();
  run.state.listings.push([remote, ...rest], rest);
  const probes = spyOn(run.client, 'runCommand').mockRejectedValue(new BoatError(404, 'not_found', 'reaped'));
  await run.start();
  expect(probes.mock.calls.map(([id]) => id)).toEqual([remote.id]);
  expect(run.calls.filter((call) => call === 'GET sandboxes')).toHaveLength(2);
  expect(run.starts()).toBe(1);
});

test('the price can fall to the allowed band before the window frees beyond the deadline', async () => {
  const run = queue();
  const freesAt = '2026-12-02T10:00:00.000Z';
  run.state.prices.push(
    { nextStartDollars: 0.05, startWindowFull: { freesAt } },
    { nextStartDollars: null },
    { nextStartDollars: 0.03 },
  );
  await run.start();
  expect(run.starts()).toBe(1);
  expect(run.waits).toEqual([5000, 5000]);
  expect(run.lines[0]).toContain(freesAt);
  expect(run.lines[0]).toContain('$0.05');
  expect(run.lines.join(' ')).toContain('quotes $0.03');
});

test.each([
  [503, 'no_ready_machine', 5],
  [503, 'out_of_capacity', 12],
  [429, 'rate_limited', 19],
  [429, 'member_limit_reached', 60],
  [429, 'limit_reached', 75],
] as const)(
  'Boat %i %s holds the head before a fresh capacity and price check',
  async (status, code, seconds) => {
    const run = queue();
    run.state.refusals.push(
      Response.json({ error: { code }, retryAfterSeconds: seconds === 60 ? 1 : seconds }, { status }),
    );
    await run.start();
    expect(run.starts()).toBe(2);
    expect(run.waits).toEqual([seconds * 1000]);
    expect(run.calls.slice(3, 6)).toEqual(['GET sandboxes', 'GET limits', 'POST sandboxes']);
    expect(run.lines[0]).toContain(code);
  },
);

test('three member and plan refusals combined end the run', async () => {
  const run = queue();
  for (const code of ['member_limit_reached', 'limit_reached', 'member_limit_reached'])
    run.state.refusals.push(Response.json({ code }, { status: 429 }));
  await expect(run.start()).rejects.toThrow('member_limit_reached');
  expect(run.starts()).toBe(3);
  expect(run.waits).toEqual([60000, 60000]);
});

test('a full house for 30 minutes ends without a create or repeated status lines', async () => {
  const run = queue();
  run.client.list = async () => full;
  await expect(run.start()).rejects.toThrow('30 minutes');
  expect(run.state.elapsed).toBe(30 * 60000);
  expect(run.lines).toHaveLength(1);
  expect(run.starts()).toBe(0);
});

test('an abort while waiting frees the ticket and asks for no start', async () => {
  const run = queue();
  run.state.listings.push(full);
  await expect(run.start(async () => run.controller.abort(new Error('interrupted')))).rejects.toThrow(
    'interrupted',
  );
  expect(run.starts()).toBe(0);
  expect(readdirSync(run.tickets)).toEqual([]);
});

test('a budget that closes during the price read refuses the create before it reaches Boat', async () => {
  const run = queue();
  run.client.limits = async () => {
    run.state.within = false;
    return free;
  };
  await expect(run.start()).rejects.toThrow(BoatBudgetRefusal);
  expect(run.starts()).toBe(0);
});

test.each(['list', 'limits'] as const)(
  'a rate limit on %s defers the start by the requested delay',
  async (method) => {
    const run = queue();
    spyOn(run.client, method).mockRejectedValueOnce(new BoatError(429, 'rate_limited', 'rate limited', 19));
    await run.start();
    expect(run.waits).toEqual([19000]);
    expect(run.starts()).toBe(1);
  },
);

test.each(['limits', 'create'] as const)(
  'a lower cap at %s blocks admission until a place frees',
  async (at) => {
    const run = queue(undefined, 2);
    run.state.listings.push(full.slice(0, 1));
    const { limits, create } = run.client;
    if (at === 'limits')
      run.client.limits = async (signal) => {
        run.state.machineLimit = 1;
        return limits(signal);
      };
    else
      run.client.create = async (...args) => {
        run.state.machineLimit = 1;
        return create(...args);
      };
    if (at === 'create') run.state.listings.push(full.slice(0, 1));
    await run.start();
    expect(run.waits).toEqual([5000]);
    expect(run.starts()).toBe(1);
  },
);

test('a repeated shortage with the same quote prints each reason once', async () => {
  const run = queue();
  run.state.prices.push(...Array.from({ length: 3 }, () => ({ nextStartDollars: 0.03 })));
  for (let i = 0; i < 2; i++)
    run.state.refusals.push(Response.json({ code: 'no_ready_machine' }, { status: 503 }));
  await run.start();
  expect(run.starts()).toBe(3);
  expect(run.lines).toEqual([
    expect.stringContaining('quotes $0.03'),
    expect.stringContaining('no_ready_machine'),
    expect.stringContaining('accepted'),
  ]);
});

test('cancellation during the final readiness read deletes the snapshot machine', async () => {
  const run = queue();
  run.client.sandbox = async (id) => {
    if (run.controller.signal.aborted) throw new BoatError(404, 'not_found', 'gone');
    run.controller.abort(new Error('interrupted'));
    return { id, state: 'ready' };
  };
  await expect(run.start(undefined, 'snapshot')).rejects.toThrow('interrupted');
  expect(run.starts()).toBe(1);
  expect(run.calls.at(-1)).toBe('DELETE sandboxes/bx_created');
});
