// Rule test: a run swaps a slow machine at most once, a failed check or swap never fails it, and no
// path leaves a machine behind.
// check:changed scans lib/testing/boat/machine-probe.ts
import { expect, spyOn, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

import { temporaryDirectory } from '../temporary-directory';
import { boatClient } from './boat-api';
import { BOAT_RUNS_FILE, readBoatRuns } from './boat-runs';
import type { StartCheck } from './machine-speed';
import { startRunMachine } from './run-machine';
import { checkedMachine, readProbe } from './start-check';

const FIRST = 'bx_first001';
const SECOND = 'bx_second02';

type Answer = Response | undefined;

/** A Boat that knows which machines live. `answer` sees each request first and may answer it itself. */
function fakeBoat(answer: (call: string, live: Set<string>) => Answer | Promise<Answer> = () => undefined) {
  const live = new Set([FIRST]);
  const calls: string[] = [];
  const lines: string[] = [];
  const repository = temporaryDirectory('boat-checkout-');
  const interrupt = new AbortController();
  let start = '';
  const client = boatClient(
    'test',
    () => ({ within: true, line: 'room left' }),
    async (url, init) => {
      const { pathname, searchParams } = new URL(url);
      const call = `${init?.method} ${pathname.slice('/api/v1/'.length)}`;
      const id = pathname.split('/')[4] ?? '';
      calls.push(call);
      if (call === 'POST sandboxes') {
        // Boat accepts a start before its answer travels, so a lost answer leaves a machine.
        start = new Headers(init?.headers).get('idempotency-key') ?? '';
        live.add(SECOND);
      }
      if (init?.method === 'DELETE') live.delete(id);
      const own = await answer(call, live);
      init?.signal?.throwIfAborted();
      if (own) return own;
      if (init?.method === 'DELETE') return Response.json({ operation: { id: 'op', status: 'pending' } });
      if (call === 'POST sandboxes') return Response.json({ sandbox: { id: SECOND, state: 'init' } });
      if (pathname.endsWith('/limits')) return Response.json({ nextStartDollars: 0 });
      if (pathname.endsWith('/usage'))
        return Response.json({ seconds: 4, dollars: 0.001, sandboxType: 'large' });
      if (pathname.endsWith('/sandboxes')) {
        const lost = searchParams.getAll('label').includes(`start=${start}`) && live.has(SECOND);
        return Response.json({ sandboxes: lost ? [{ id: SECOND, state: 'init', labels: { start } }] : [] });
      }
      return live.has(id)
        ? Response.json({ sandbox: { id, state: 'ready' } })
        : Response.json({ code: 'not_found' }, { status: 404 });
    },
  );
  const log = (line: string) => lines.push(line);
  const checks: StartCheck[] = [];
  /** The run's start with these readings, first machine first; an Error is a check that failed. */
  const run = (...readings: (number | Error)[]) =>
    checkedMachine(
      { id: FIRST, client, log, repository },
      interrupt.signal,
      checks,
      (signal) =>
        startRunMachine(client, {
          repository,
          from: 'werkflow-verify',
          name: 'verify-test',
          records: temporaryDirectory('boat-start-'),
          log,
          signal,
        }),
      null,
      async () => {
        calls.push('read');
        await answer('read', live);
        const next = readings.shift() ?? new Error('one reading too many');
        if (next instanceof Error) throw next;
        return next;
      },
    );
  return { live, calls, lines, checks, interrupt, client, repository, run };
}

test('a machine at the limit stays, and the run starts no other', async () => {
  const { run, live, calls, checks } = fakeBoat();
  expect((await run(32)).id).toBe(FIRST);
  expect([...live]).toEqual([FIRST]);
  expect(calls).toEqual(['read']);
  expect(checks).toEqual([{ probeMs: 32, outcome: 'kept' }]);
});

test.each([20, 90])('a slow machine gives way to one other, which stays at %i ms', async (reading) => {
  const { run, live, calls, checks, repository } = fakeBoat();
  expect(await run(33, reading)).toMatchObject({ id: SECOND, repository });
  // The released machine's cost counts with the run's.
  expect(readBoatRuns(join(repository, BOAT_RUNS_FILE))).toMatchObject([
    { machine: FIRST, usage: { seconds: 4, dollars: 0.001 }, reports: [] },
  ]);
  expect([...live]).toEqual([SECOND]);
  // The run holds the second machine before it lets go of the first.
  expect(calls.indexOf(`GET sandboxes/${SECOND}`)).toBeGreaterThan(0);
  expect(calls.indexOf(`DELETE sandboxes/${FIRST}`)).toBeGreaterThan(
    calls.indexOf(`GET sandboxes/${SECOND}`),
  );
  expect(checks).toEqual([
    { probeMs: 33, outcome: 'swapped' },
    { probeMs: reading, outcome: 'kept' },
  ]);
});

test('a check without a reading keeps the machine, before and after a swap', async () => {
  const alone = fakeBoat();
  expect((await alone.run(new Error('no answer'))).id).toBe(FIRST);
  expect([...alone.live]).toEqual([FIRST]);
  expect(alone.checks).toEqual([{ probeMs: null, outcome: 'kept' }]);
  const swapped = fakeBoat();
  expect((await swapped.run(50, new Error('no answer'))).id).toBe(SECOND);
  expect([...swapped.live]).toEqual([SECOND]);
  expect(swapped.checks.at(-1)).toEqual({ probeMs: null, outcome: 'kept' });
});

test('a run that swapped once keeps its next machine, however slow', async () => {
  const { run, live, checks, calls } = fakeBoat();
  checks.push({ probeMs: 40, outcome: 'swapped' }, { probeMs: 20, outcome: 'kept' });
  expect((await run(90)).id).toBe(FIRST);
  expect([...live]).toEqual([FIRST]);
  expect(calls).toEqual(['read']);
});

test.each<[string, (call: string, live: Set<string>) => Answer]>([
  [
    'Boat refuses the start',
    (call, live) => {
      if (call !== 'POST sandboxes') return undefined;
      live.delete(SECOND);
      return Response.json({ code: 'forbidden' }, { status: 403 });
    },
  ],
  [
    "the start's answer is lost",
    (call) => {
      if (call === 'POST sandboxes') throw new TypeError('socket closed');
      return undefined;
    },
  ],
  [
    'the other machine never gets ready',
    (call, live) =>
      call === `GET sandboxes/${SECOND}` && live.has(SECOND)
        ? Response.json({ sandbox: { id: SECOND, state: 'error' } })
        : undefined,
  ],
])('the run goes on with the first machine alone when %s', async (_case, answer) => {
  const { run, live, checks, lines } = fakeBoat(answer);
  expect((await run(50)).id).toBe(FIRST);
  expect([...live]).toEqual([FIRST]);
  expect(checks).toEqual([{ probeMs: 50, outcome: 'swap failed' }]);
  expect(lines.join('\n')).toContain(`the run goes on with ${FIRST}`);
});

test('a second machine that takes too long is given up, and the first one stays', async () => {
  const deadline = new AbortController();
  const original = AbortSignal.timeout.bind(AbortSignal);
  const timeout = spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 60_000 && !deadline.signal.aborted ? deadline.signal : original(ms),
  );
  try {
    const boat = fakeBoat((call, live) => {
      if (call !== `GET sandboxes/${SECOND}` || !live.has(SECOND)) return undefined;
      deadline.abort(new Error('too late'));
      return Response.json({ sandbox: { id: SECOND, state: 'provisioning' } });
    });
    expect((await boat.run(50)).id).toBe(FIRST);
    expect([...boat.live]).toEqual([FIRST]);
    expect(boat.checks).toEqual([{ probeMs: 50, outcome: 'swap failed' }]);
  } finally {
    timeout.mockRestore();
  }
});

test('a failure while the first machine goes leaves the run its second one', async () => {
  const { run, live, client, lines } = fakeBoat();
  spyOn(client, 'usage').mockImplementationOnce(() => {
    throw new Error('usage failed');
  });
  expect((await run(50, 20)).id).toBe(SECOND);
  expect([...live]).toEqual([SECOND]);
  expect(lines.join('\n')).toContain('usage failed');
});

test.each([
  ['the first reading', 'read', 1],
  ['the capacity check', 'GET limits', 1],
  ["the second machine's start", 'POST sandboxes', 1],
  ["the second machine's boot", `GET sandboxes/${SECOND}`, 1],
  ["the first machine's usage read", `GET sandboxes/${FIRST}/usage`, 1],
  ["the first machine's deletion", `DELETE sandboxes/${FIRST}`, 1],
  ['the second reading', 'read', 2],
])('Ctrl-C during %s ends the run and leaves no machine', async (_stage, at, time) => {
  let seen = 0;
  const boat = fakeBoat((call) => {
    if (call === at && ++seen === time) boat.interrupt.abort(new Error('interrupted'));
    return undefined;
  });
  await expect(boat.run(50, 20)).rejects.toThrow('interrupted');
  expect(seen).toBeGreaterThanOrEqual(time);
  expect([...boat.live]).toEqual([]);
});

test('an interrupted swap deletes both machines side by side', async () => {
  // The parent kills an interrupted verifier after 30 s, and one deletion may take 15 s.
  const second = Promise.withResolvers<undefined>();
  const boat = fakeBoat(async (call, live) => {
    if (call === `GET sandboxes/${SECOND}` && live.has(SECOND))
      boat.interrupt.abort(new Error('interrupted'));
    if (call === `DELETE sandboxes/${SECOND}`) second.resolve(undefined);
    // The first deletion answers only once the second was asked for.
    if (call === `DELETE sandboxes/${FIRST}`) await second.promise;
    return undefined;
  });
  await expect(boat.run(50)).rejects.toThrow('interrupted');
  expect([...boat.live]).toEqual([]);
});

test('the check runs the same hash with nothing but the Bun of the machine', async () => {
  const { client } = fakeBoat();
  const home = temporaryDirectory('boat-probe-');
  mkdirSync(join(home, '.bun/bin'), { recursive: true });
  symlinkSync(process.execPath, join(home, '.bun/bin/bun'));
  let stdout = '';
  spyOn(client, 'start').mockImplementation(async (_id, command) => {
    stdout = spawnSync('bash', ['-c', command], {
      cwd: home,
      env: { NODE_ENV: 'test', HOME: home, PATH: '/usr/bin:/bin' },
      encoding: 'utf8',
    }).stdout;
    return 7;
  });
  spyOn(client, 'status').mockImplementation(async () => ({
    status: 'exited',
    running: false,
    exitCode: 0,
    stdout,
    stderr: '',
  }));
  const machine = { id: FIRST, client, log: () => undefined };
  expect(await readProbe(machine, new AbortController().signal)).toBeGreaterThan(0);
  spyOn(client, 'status').mockResolvedValue({
    status: 'exited',
    running: false,
    exitCode: 127,
    stdout: '',
    stderr: 'bun: not found',
  });
  await expect(readProbe(machine, new AbortController().signal)).rejects.toThrow('exit 127');
});
