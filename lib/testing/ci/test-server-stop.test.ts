// A browser job's test server (scripts/ci/job.ts) is stopped with every process it started, and its
// port proven free, before the job returns: a runner that reuses the host starts the next job there.
import { afterEach, expect, spyOn, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { getListenerGroup } from '../runner/app-listener';
import { assertAppPortFree, awaitAppPortFree } from '../runner/app-port';
import { guardTestServer, stopTestServer } from './test-server-stop';

const SESSION = join(import.meta.dir, '../local-stack/test-session.ts');
const leftovers: number[] = [];

afterEach(() => {
  for (const groupId of leftovers.splice(0)) {
    try {
      process.kill(-groupId, 'SIGKILL');
    } catch {
      // -- Teardown tolerates a process group that has already exited; it cannot change the assertion result.
    }
  }
});

function groupListed(groupId: number): boolean {
  try {
    process.kill(-groupId, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Prints its pid, which leads its own group, and its port, once it holds it. Port 0 lets the system assign one.
 * Its child shares the group, so a stop that signals only the leader leaves the group listed.
 */
const listenerOn = (
  port: number,
) => `require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const server = require('node:net').createServer().listen(${port}, () => console.log(process.pid + ' ' + server.address().port));`;
const LISTENER = listenerOn(0);

/** A port the system assigned and released again. */
async function unusedPort(): Promise<number> {
  const free = createServer();
  const port = await new Promise<number>((resolvePort) =>
    free.listen(0, () => {
      const address = free.address();
      resolvePort(typeof address === 'object' && address !== null ? address.port : 0);
    }),
  );
  await new Promise((resolveClose) => free.close(resolveClose));
  return port;
}

/**
 * Starts a fake test server as its own group, like job.ts does, and resolves once the listener it
 * started in a group of its own holds the port.
 */
async function startServer(source: string): Promise<{ server: number; listener: number; port: number }> {
  const child = spawn(process.execPath, ['-e', source], {
    stdio: ['ignore', 'pipe', 'ignore'],
    detached: true,
  });
  const server = child.pid;
  if (server === undefined) throw new Error('The fake test server did not start.');
  leftovers.push(server);
  const [listening, port] = await new Promise<number[]>((resolveListening, reject) => {
    child.stdout.once('data', (chunk: Buffer) => resolveListening(chunk.toString().split(' ').map(Number)));
    child.once('exit', (code) => reject(new Error(`The fake test server exited ${code}.`)));
  });
  if (listening === undefined || port === undefined) throw new Error('The fake listener reported no port.');
  leftovers.push(listening);
  return { server, listener: listening, port };
}

/** A guard without its signal handlers, which would end this test process on a cancellation. */
function guard(server: number | undefined, port: number): ReturnType<typeof guardTestServer> {
  const signals = ['SIGTERM', 'SIGINT'] as const;
  const before = signals.map((signal) => process.listeners(signal));
  const guarded = guardTestServer(server, port);
  signals.forEach((signal, index) => {
    for (const handler of process.listeners(signal))
      if (!before[index]?.includes(handler)) process.off(signal, handler);
  });
  return guarded;
}

test('a server stopped before it was ready ends the commands it started in groups of their own', async () => {
  // The real test session (scripts/test-server.ts) ends its command on SIGTERM. Nothing recorded the
  // listener yet, so nobody else can.
  const groups = await startServer(`
    const { runSessionCommand, withTestSession } = require(${JSON.stringify(SESSION)});
    await withTestSession((signal) => runSessionCommand([process.execPath, '-e', ${JSON.stringify(LISTENER)}], { signal }));
  `);
  await guard(groups.server, groups.port).stop();
  expect([groupListed(groups.server), groupListed(groups.listener)]).toEqual([false, false]);
});

test('a stop keeps looking while its port is held, and ends once the port is released', async () => {
  // As a descendant that still closes its socket when the server's group is gone.
  const closing = createServer();
  const port = await new Promise<number>((resolvePort) =>
    closing.listen(0, '127.0.0.1', () => {
      const address = closing.address();
      resolvePort(typeof address === 'object' && address !== null ? address.port : 0);
    }),
  );
  const pauses = spyOn(globalThis, 'setTimeout');
  let over = false;
  const stopped = Promise.allSettled([stopTestServer(undefined, port, undefined)]).finally(
    () => (over = true),
  );
  // The stop pauses after each look that finds the port held.
  while (!over && pauses.mock.calls.length < 3) await new Promise((next) => setImmediate(next));
  pauses.mockRestore();
  closing.close();
  expect(await stopped).toEqual([{ status: 'fulfilled', value: undefined }]);
});

test('a stop that leaves the port held fails and names the port', async () => {
  // A server that forgets its child: the listener's group outlives the server's.
  const groups = await startServer(`
    require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(LISTENER)}], { stdio: ['ignore', 'inherit', 'ignore'], detached: true });
    setInterval(() => {}, 1000);
  `);
  const { port } = groups;
  const stopped = guard(groups.server, port).stop();
  await expect(stopped).rejects.toThrow(`Port ${port} is still held`);
  // The message names the process still holding the port, so the next reader finds it.
  await expect(stopped).rejects.toThrow(`pid ${groups.listener}, pgid ${groups.listener}, command `);
  await expect(stopped).rejects.toThrow('createServer');
  // Nobody recorded that group at readiness, so the stop may not look it up now and signal it.
  expect([groupListed(groups.server), groupListed(groups.listener)]).toEqual([false, true]);
});

test('a server that missed its own cancellation loses the listener group recorded at readiness', async () => {
  // As on the Mac's shard 3: the server exits on SIGTERM without stopping the listener it started
  // in a group of its own (runSessionCommand), which would keep holding the port.
  const groups = await startServer(`
    require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(LISTENER)}], { stdio: ['ignore', 'inherit', 'ignore'], detached: true });
    setInterval(() => {}, 1000);
  `);
  const server = guard(groups.server, groups.port);
  server.observe();
  await server.stop();
  expect([groupListed(groups.server), groupListed(groups.listener)]).toEqual([false, false]);
  await expect(assertAppPortFree(groups.port)).resolves.toBeUndefined();
});

test('a stop leaves alone a group that took the port after the listener was recorded', async () => {
  const recorded = await startServer(LISTENER);
  const server = guard(undefined, recorded.port);
  server.observe();
  process.kill(-recorded.server, 'SIGKILL');
  await awaitAppPortFree(recorded.port);
  const newcomer = await startServer(listenerOn(recorded.port));
  // Looked up again at the stop, the port would name this group, which the test server never started.
  await expect(server.stop()).rejects.toThrow(`pid ${newcomer.server}, pgid ${newcomer.server}, command `);
  expect(groupListed(newcomer.server)).toBe(true);
});

test('a recorded listener group whose leader started at another time is never signalled', async () => {
  // A group id the system handed to another process since the recording: here a sentinel this test owns.
  const sentinel = await startServer(LISTENER);
  const recorded = getListenerGroup(sentinel.port);
  expect(recorded?.groupId).toBe(sentinel.server);
  const freePort = await unusedPort();
  const signals: (string | number | undefined)[] = [];
  const kill = process.kill.bind(process);
  const watched = spyOn(process, 'kill').mockImplementation((pid: number, signal?: string | number) => {
    if (pid === -sentinel.server) signals.push(signal);
    return kill(pid, signal);
  });
  try {
    await stopTestServer(undefined, freePort, {
      groupId: sentinel.server,
      leaderStart: `${recorded?.leaderStart}0`,
    });
  } finally {
    watched.mockRestore();
  }
  expect(signals.filter((signal) => signal !== 0)).toEqual([]);
  expect(groupListed(sentinel.server)).toBe(true);
});
