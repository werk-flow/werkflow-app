// A browser job's test server (scripts/ci/job.ts) is stopped with every process it started, and its
// port proven free, before the job returns: a runner that reuses the host starts the next job there.
import { afterEach, expect, spyOn, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { getListenerGroup } from '../runner/app-listener';
import { assertAppPortFree } from '../runner/app-port';
import { stopTestServer } from './test-server-stop';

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

/** Prints its pid, which leads its own group, and the port the system assigned it, once it holds it. */
const LISTENER = `const server = require('node:net').createServer().listen(0, () => console.log(process.pid + ' ' + server.address().port));`;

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
