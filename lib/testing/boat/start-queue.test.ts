// Rule test: only the first live run on a workstation may request a Boat start, after checking
// the member's capacity, the quoted price and the budget (werk-flow/werkflow-planning#1053).
import { expect, spyOn, test } from 'bun:test';
import { readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { temporaryDirectory } from '../temporary-directory';

import { BoatError, boatClient, type BoatClient } from './boat-api';
import { budgetVerdict } from './boat-budget';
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
  left: 19,
  reserve: 1,
  read_at: new Date(epoch).toISOString(),
  period_end: '2026-12-17T00:00:00Z',
  today: { day: '2026-12-01', dollars: 0 },
  allowance: 1,
  day_stop: 2,
};

function queue(records = temporaryDirectory('boat-start-')) {
  const calls: string[] = [];
  const lines: string[] = [];
  const waits: number[] = [];
  const controller = new AbortController();
  const state = {
    listings: new Array<Awaited<ReturnType<BoatClient['list']>>>(),
    prices: new Array<Awaited<ReturnType<BoatClient['limits']>>>(),
    refusals: new Array<Response>(),
    elapsed: 0,
  };
  const client = boatClient(
    'test',
    () => budgetVerdict({ state: { budget } }, new Date(epoch), 'finished'),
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
      if (method === 'DELETE') return Response.json({ operation: { id: 'op', status: 'pending' } });
      if (method === 'POST') expect(JSON.parse(String(init?.body))).toMatchObject({ noEnv: true });
      const refusal = method === 'POST' && state.refusals.shift();
      if (refusal) return refusal;
      return Response.json({ sandbox: { id: 'bx_created', state: 'ready' } });
    },
  );
  const start = (
    purpose: 'run' | 'snapshot' = 'run',
    wait = async (ms: number) => {
      waits.push(ms);
      state.elapsed += ms;
    },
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
  const starts = () => calls.filter((call) => call === 'POST sandboxes').length;
  return { state, records, calls, lines, waits, starts, start, controller, client };
}

test('a later run makes no Boat request until the first leaves, so two runs never share the last free start', async () => {
  const first = queue();
  const next = queue(first.records);
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  first.state.listings.push(full);
  const earlier = first.start('run', async () => {
    held.resolve();
    await release.promise;
  });
  await Promise.race([held.promise, earlier]);
  await next.start('run', async () => {
    expect(next.calls).toEqual([]);
    release.resolve();
    await earlier;
  });
  expect(first.starts()).toBe(1);
  expect(next.starts()).toBe(1);
});

test('a full house waits without starting until a place frees, counting only this member across all labels', async () => {
  const run = queue();
  // The ticket folder is shared with older branches. Leave their files and machines alone.
  writeFileSync(join(run.records, 'other.json'), JSON.stringify({ id: 'bx_00000000' }));
  run.state.listings.push(full, full, [
    ...full.slice(1),
    { id: 'bx_teammate', state: 'running', access: 'use' },
  ]);
  await run.start();
  expect(run.starts()).toBe(1);
  expect(run.calls.indexOf('POST sandboxes')).toBe(6);
  expect(run.calls.filter((call) => call.startsWith('DELETE'))).toEqual([]);
  expect(readdirSync(run.records).sort()).toEqual(['other.json', 'starts']);
  expect(run.lines).toHaveLength(2);
  expect(run.waits).toEqual([5000, 5000]);
});

test('a start the wallet would pay for waits until one is free, also before the window that Boat names', async () => {
  const run = queue();
  const freesAt = '2026-12-02T10:00:00.000Z';
  run.state.prices.push(
    { nextStartDollars: 0.03, startWindowFull: { freesAt } },
    { nextStartDollars: null },
    { nextStartDollars: 0 },
  );
  await run.start();
  expect(run.starts()).toBe(1);
  expect(run.waits).toEqual([5000, 5000]);
  expect(run.lines[0]).toContain(freesAt);
  expect(run.lines[0]).toContain('$0.03 from the wallet');
});

test('after a refused start the price is read again, so the retry never spends from the wallet', async () => {
  const run = queue();
  run.state.prices.push(free, { nextStartDollars: 0.03 }, free);
  run.state.refusals.push(Response.json({ code: 'member_limit_reached' }, { status: 429 }));
  await run.start();
  expect(run.starts()).toBe(2);
  expect(run.waits).toEqual([60_000, 5000]);
});

test('a failed ticket release deletes the machine Boat already accepted', async () => {
  const run = queue();
  const { create } = run.client;
  run.client.create = async (...args) => {
    const id = await create(...args);
    renameSync(join(run.records, 'starts', 'queue'), join(run.records, 'moved'));
    return id;
  };
  spyOn(run.client, 'sandbox').mockRejectedValue(new BoatError(404, 'not_found', 'gone'));
  await expect(run.start()).rejects.toThrow('ENOENT');
  expect(run.starts()).toBe(1);
  expect(run.calls.filter((call) => call.startsWith('DELETE'))).toEqual(['DELETE sandboxes/bx_created']);
});

test('cancellation during the final readiness read deletes the snapshot machine', async () => {
  const run = queue();
  run.client.sandbox = async (id) => {
    if (run.controller.signal.aborted) throw new BoatError(404, 'not_found', 'gone');
    run.controller.abort(new Error('interrupted'));
    return { id, state: 'ready' };
  };
  await expect(run.start('snapshot')).rejects.toThrow('interrupted');
  expect(run.starts()).toBe(1);
  expect(run.calls.at(-1)).toBe('DELETE sandboxes/bx_created');
});
