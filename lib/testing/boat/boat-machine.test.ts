import { expect, jest, spyOn, test } from 'bun:test';
import { temporaryDirectory } from '../temporary-directory';
import { boatClient } from './boat-api';
import { type BoatBudget } from './boat-budget';
import { createMachine, runScript } from './boat-machine';
import { withMachine } from './run-machine';

const withinBudget: BoatBudget = () => ({ within: true, line: '$1.00 of the $20.00 Boat budget is spent.' });

test('Ctrl-C aborts command and usage requests but leaves machine deletion live', async () => {
  for (const stage of ['command', 'usage']) {
    const interrupt = new AbortController();
    const events: string[] = [];
    const client = boatClient('test', withinBudget, async (url, init) => {
      if (url.endsWith('/commands')) return Response.json({ processId: 7 });
      if (url.includes('/commands/7') || url.endsWith('/usage')) {
        const request = url.endsWith('/usage') ? 'usage' : 'command';
        events.push(request);
        if (stage === request) {
          interrupt.abort(new Error('interrupted'));
          if (init?.signal?.aborted) events.push('aborted');
          init?.signal?.throwIfAborted();
        }
        return Response.json({ status: 'exited', running: false, exitCode: 0, stdout: '', stderr: '' });
      }
      if (init?.method === 'DELETE') {
        if (init.signal && !init.signal.aborted) events.push('delete');
        return Response.json({ operation: { id: 'op', status: 'pending' } });
      }
      return Response.json({ code: 'not_found' }, { status: 404 });
    });
    const machine = { client, id: 'bx_test', log: () => undefined };
    const write = { stdout: () => undefined, stderr: () => undefined };
    await expect(
      withMachine(machine, interrupt.signal, async () => {
        await runScript(machine, 'true', write, interrupt.signal);
        events.push('completed');
      }),
    ).rejects.toThrow('interrupted');
    expect(events).toEqual(
      stage === 'command'
        ? ['command', 'aborted', 'delete']
        : ['command', 'completed', 'usage', 'aborted', 'delete'],
    );
  }
});

// Two runs on 2026-12-18 packed their results and printed their last line, yet Boat reported the
// command running until someone interrupted the run 9 and 50 minutes later.
test('a script that printed its whole done line ends the wait, though Boat keeps reporting it running', async () => {
  // Boat may hand the line over in two reads; only the whole line counts.
  const chunks = ['[boat] 15 result files come back.\n[boat] done, exit 9', '0\n'];
  let reads = 0;
  const stopped: string[] = [];
  const client = boatClient('boat_secret', withinBudget, async (url, init) => {
    if (url.endsWith('/commands')) return Response.json({ processId: 7 });
    if (init?.method === 'DELETE') {
      stopped.push(new URL(url).pathname);
      return Response.json({});
    }
    reads++;
    if (reads > 100) throw new Error('the run still waits on Boat');
    return Response.json({
      status: 'running',
      running: true,
      exitCode: null,
      stdout: chunks[reads - 1] ?? '',
      stderr: '',
      stdoutNextOffset: Buffer.byteLength(chunks.slice(0, reads).join('')),
    });
  });
  const lines: string[] = [];
  const result = await runScript(
    { id: 'bx_test', client, log: (line) => lines.push(line), pollMs: 1 },
    'bash ~/remote-verify.sh',
    { stdout: () => undefined, stderr: () => undefined },
  );
  expect(result).toEqual({ exitCode: 90, oomKilled: false });
  expect(stopped).toEqual(['/api/v1/sandboxes/bx_test/commands/7']);
  expect(lines.join('\n')).toContain('Boat still reports it running');
});

test('an interrupted lost start gets a fresh deletion deadline after a 9 s lookup', async () => {
  jest.useFakeTimers();
  const timeout = spyOn(AbortSignal, 'timeout');
  try {
    await lostStart(true);
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(timeout).toHaveBeenCalledWith(15_000);
  } finally {
    timeout.mockRestore();
    jest.useRealTimers();
  }
});

// werk-flow/werkflow-planning#833 S15: Boat accepted a start whose answer never came back.
test('a start whose answer was lost deletes the machine Boat started for it, and only that one', () =>
  lostStart(false));

async function lostStart(interrupted: boolean) {
  const interrupt = new AbortController();
  const deleted: string[] = [];
  let start = '';
  const client = boatClient('boat_secret', withinBudget, async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    if (init?.method === 'POST' && pathname.endsWith('/sandboxes')) {
      start = String(new Headers(init.headers).get('idempotency-key'));
      if (interrupted) interrupt.abort(new Error('interrupted'));
      throw Object.assign(new Error('socket closed'), { code: 'ECONNRESET' });
    }
    if (init?.method === 'DELETE') {
      if (interrupted) jest.advanceTimersByTime(14_999);
      init.signal?.throwIfAborted();
      deleted.push(pathname.split('/').at(-1) ?? '');
      return Response.json({ operation: { id: 'op_1', status: 'pending' } });
    }
    if (pathname.endsWith('/limits')) return Response.json({ nextStartDollars: 0 });
    if (pathname.endsWith('/sandboxes') && !searchParams.has('label'))
      return Response.json({ sandboxes: [] });
    if (searchParams.has('label')) {
      if (interrupted) jest.advanceTimersByTime(9_000);
      init?.signal?.throwIfAborted();
      return Response.json({
        sandboxes: [
          { id: 'bx_lost', state: 'provisioning', labels: { start } },
          { id: 'bx_other', state: 'running', labels: { start: 'another start' } },
        ],
      });
    }
    return Response.json({ code: 'not_found' }, { status: 404 });
  });
  const lines: string[] = [];
  const failure = await createMachine(client, {
    from: undefined,
    signal: interrupt.signal,
    records: temporaryDirectory('boat-start-'),
    name: 'verify-test',
    ttlSeconds: 600,
    purpose: 'run',
    log: (line) => lines.push(line),
  }).catch((error: unknown) => error);
  expect(String(failure)).toContain(interrupted ? 'interrupted' : 'socket closed');
  expect(deleted).toEqual(['bx_lost']);
  expect(lines.join('\n')).toContain('Boat started machine bx_lost, though its answer was lost');
}
