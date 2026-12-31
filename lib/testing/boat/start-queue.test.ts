// Rule test: only the first live run on a workstation may request a Boat start, after checking
// the member's capacity, the quoted price and the budget (werk-flow/werkflow-planning#1053).
import { expect, test } from 'bun:test';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { temporaryDirectory } from '../temporary-directory';

import { boatClient, type BoatClient } from './boat-api';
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

function queue() {
  const records = temporaryDirectory('boat-start-');
  const calls: string[] = [];
  const lines: string[] = [];
  const waits: number[] = [];
  const state = {
    listings: new Array<Awaited<ReturnType<BoatClient['list']>>>(),
    prices: new Array<Awaited<ReturnType<BoatClient['limits']>>>(),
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
      return Response.json({ sandbox: { id: 'bx_created', state: 'ready' } });
    },
  );
  const start = () =>
    createMachine(client, {
      records,
      signal: new AbortController().signal,
      now: () => epoch + state.elapsed,
      wait: async (ms) => {
        waits.push(ms);
        state.elapsed += ms;
      },
      log: (line) => lines.push(line),
      name: 'test',
      from: undefined,
      ttlSeconds: 600,
      purpose: 'run',
    });
  const starts = () => calls.filter((call) => call === 'POST sandboxes').length;
  return { state, records, calls, lines, waits, starts, start };
}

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
