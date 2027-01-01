// Rule test: each Boat run deletes its machine. A later run cleans up only its own checkout.
import { expect, jest, spyOn, test } from 'bun:test';
import { join } from 'node:path';

import { temporaryDirectory } from '../temporary-directory';
import { boatClient } from './boat-api';
import { BOAT_RUNS_FILE, readBoatRuns } from './boat-runs';
import { acquireMachine, withMachine, withSecondMachine } from './run-machine';

function fakeBoat() {
  const calls: string[] = [];
  const lines: string[] = [];
  const input = {
    repository: temporaryDirectory('boat-checkout-'),
    from: 'werkflow-verify',
    name: 'verify-test',
    log: (line: string) => lines.push(line),
    signal: new AbortController().signal,
    records: temporaryDirectory('boat-start-'),
  };
  let checkout = '';
  const client = boatClient(
    'test',
    () => ({ within: true, line: 'room left' }),
    async (url, init) => {
      const { pathname, searchParams } = new URL(url);
      calls.push(`${init?.method} ${pathname.slice('/api/v1/'.length)}`);
      if (pathname.endsWith('/usage'))
        return Response.json({ seconds: 4, dollars: 0.001, sandboxType: 'large' });
      init?.signal?.throwIfAborted();
      if (init?.method === 'DELETE') return Response.json({ operation: { id: 'op', status: 'pending' } });
      if (pathname.endsWith('/limits')) return Response.json({ nextStartDollars: 0 });
      if (pathname.endsWith('/sandboxes') && init?.method === 'GET') {
        const labels = searchParams.getAll('label');
        if (!labels.length) return Response.json({ sandboxes: [] });
        const purpose = 'werkflow-verify';
        expect(labels).toContain(`purpose=${purpose}`);
        checkout = labels.find((label) => label.startsWith('checkout='))?.slice(9) ?? '';
        expect(checkout).toMatch(/^[0-9a-f]{16}$/);
        const own = { id: 'bx_leftover', state: 'running', labels: { checkout, purpose } };
        return Response.json({
          sandboxes: [
            own,
            { ...own, id: 'bx_previous' },
            { ...own, id: 'bx_foreign1', labels: { checkout: 'another', purpose } },
            { ...own, id: 'bx_foreign2', labels: { checkout, purpose: 'another' } },
            { id: 'bx_nolabels', state: 'running' },
          ],
        });
      }
      if (init?.method === 'POST' && pathname.endsWith('/sandboxes'))
        expect(JSON.parse(String(init.body))).toMatchObject({
          labels: { checkout, purpose: 'werkflow-verify' },
          ttlSeconds: 3 * 3600,
          snapshots: false,
          monitoring: false,
        });
      if (pathname.endsWith('/bx_created') || pathname.endsWith('/sandboxes'))
        return Response.json({ sandbox: { id: 'bx_created', state: 'ready' } });
      return Response.json({ code: 'not_found' }, { status: 404 });
    },
  );
  const machine = { id: 'bx_00000001', client, log: input.log };
  return { calls, lines, client, input, machine };
}

test('a fresh start deletes only matching leftovers and runs no setup command to record the machine', async () => {
  const { client, calls, lines, input } = fakeBoat();
  const machine = await acquireMachine(client, input);
  expect(machine).toMatchObject({ id: 'bx_created', repository: input.repository });
  expect(calls).toEqual([
    'GET sandboxes',
    'DELETE sandboxes/bx_leftover',
    'DELETE sandboxes/bx_previous',
    'GET sandboxes',
    'GET limits',
    'POST sandboxes',
    'GET sandboxes/bx_created',
  ]);
  expect(lines).toEqual(['room left']);
});

test('the run returns 1 after recording usage and confirming deletion', async () => {
  const { machine, input, calls, lines } = fakeBoat();
  const { repository, signal } = input;
  expect(await withMachine({ ...machine, repository }, signal, async () => 1)).toBe(1);
  expect(calls).toEqual([
    'GET sandboxes/bx_00000001/usage',
    'DELETE sandboxes/bx_00000001',
    'GET sandboxes/bx_00000001',
  ]);
  expect(lines.at(-1)).toBe('Boat machine bx_00000001 deleted; 2 s of large, $0.0010.');
  expect(readBoatRuns(join(repository, BOAT_RUNS_FILE))).toMatchObject([
    { machine: machine.id, usage: { seconds: 4, dollars: 0.001 }, reports: [] },
  ]);
});

test('a failed or interrupted run deletes the machine and reports the reason', async () => {
  const { machine, calls, lines, input } = fakeBoat();
  await expect(
    withMachine(machine, input.signal, async () => {
      throw new Error('the upload failed');
    }),
  ).rejects.toThrow('the upload failed');
  expect(lines.at(-1)).toBe(
    'Boat machine bx_00000001 deleted: the run ended without a result; 2 s of large, $0.0010.',
  );
  const interrupt = new AbortController();
  const stopped = await withMachine(
    { ...machine, repository: input.repository },
    interrupt.signal,
    async () => {
      interrupt.abort();
      return 0;
    },
  ).catch((error: unknown) => error);
  expect(stopped instanceof Error && stopped.name).toBe('AbortError');
  expect(lines.at(-1)).toBe('Boat machine bx_00000001 deleted: interrupted.');
  expect(calls.filter((call) => call.endsWith('/usage'))).toHaveLength(1);
  expect(readBoatRuns(join(input.repository, BOAT_RUNS_FILE))).toMatchObject([
    { machine: machine.id, usage: null },
  ]);
  expect(calls.filter((call) => call.startsWith('DELETE'))).toHaveLength(2);
});

test('a synchronous usage error cannot skip deletion', async () => {
  const { machine, input, calls } = fakeBoat();
  spyOn(machine.client, 'usage').mockImplementationOnce(() => {
    throw new Error('usage failed');
  });
  await expect(withMachine(machine, input.signal, async () => 0)).rejects.toThrow('usage failed');
  expect(calls).toContain('DELETE sandboxes/bx_00000001');
});

test('a failed deletion leaves the result intact and the failure visible', async () => {
  const { machine, lines, input } = fakeBoat();
  spyOn(machine.client, 'delete').mockRejectedValueOnce(new Error('refused'));
  expect(await withMachine(machine, input.signal, async () => 1)).toBe(1);
  expect(lines[0]).toContain('refused');
  expect(lines.at(-1)).toBe('Boat machine bx_00000001 deletion unconfirmed; 2 s of large, $0.0010.');
});

test('an uninterrupted run confirms deletion when DELETE answers after 16 s', async () => {
  const { machine, input, lines } = fakeBoat();
  spyOn(machine.client, 'delete').mockImplementationOnce(async (_id, signal) => {
    jest.advanceTimersByTime(16_000);
    signal?.throwIfAborted();
  });
  jest.useFakeTimers();
  try {
    expect(await withMachine(machine, input.signal, async () => 0)).toBe(0);
  } finally {
    jest.useRealTimers();
  }
  expect(lines).toEqual(['Boat machine bx_00000001 deleted; 2 s of large, $0.0010.']);
});

test('a setup that ran out of time gets one more machine, and any other end none', async () => {
  const run = async (...ends: (number | { unavailable: string } | 'setup timed out')[]) => {
    const attempt = async () => ends.shift() ?? { unavailable: 'a third machine' };
    return { outcome: await withSecondMachine(() => undefined, attempt), unused: ends.length };
  };
  expect(await run('setup timed out', 0)).toEqual({ outcome: 0, unused: 0 });
  expect(await run('setup timed out', 'setup timed out', 0)).toEqual({
    outcome: { unavailable: 'the setup ran out of time on two Boat machines.' },
    unused: 1,
  });
  expect(await run(1, 0)).toEqual({ outcome: 1, unused: 1 });
  expect(await run({ unavailable: 'no key.' }, 0)).toEqual({
    outcome: { unavailable: 'no key.' },
    unused: 1,
  });
});
