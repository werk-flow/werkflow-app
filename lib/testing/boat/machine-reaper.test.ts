// Rule test: the reaper of a kept Boat machine starts outside its agent's processes. T3 Code ends
// those once the agent idles, and a reaper that ended with them left the machine billed until its
// auto-stop (werk-flow/werkflow-app#1061 on Linux, #1283 on macOS).
import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { temporaryDirectory } from '../temporary-directory';
import { boatClient } from './boat-api';
import { keepMachine } from './machine-reuse';

/** A ready machine with years left, on which every command ends with exit code 0. */
const client = boatClient(
  'boat_secret',
  () => ({ within: true, line: '' }),
  async (url, init) => {
    if (init?.method === 'POST') return Response.json({ processId: 7 });
    if (url.includes('/commands/7'))
      return Response.json({ status: 'exited', running: false, exitCode: 0, stdout: '', stderr: '' });
    return Response.json({
      sandbox: { id: 'bx_kept0001', state: 'ready', archiveAfter: '2099-01-01T00:00:00Z' },
    });
  },
);

/** Keeps a machine as if on `platform`, for the checkout `repository`; answers its idle record. */
async function keepOn(platform: 'linux' | 'darwin', repository: string): Promise<string> {
  const records = temporaryDirectory('boat-idle-');
  const real = process.platform;
  Object.defineProperty(process, 'platform', { value: platform });
  try {
    const signal = new AbortController().signal;
    const kept = await keepMachine(
      { id: 'bx_kept0001', client, log: () => undefined },
      { repository, form: 'main', signal, records, wipeScript: () => 'true\n' },
    );
    expect(kept).toBe(true);
  } finally {
    Object.defineProperty(process, 'platform', { value: real });
  }
  const [record = ''] = readdirSync(records);
  expect(record).toEndWith('.json');
  return join(records, record);
}

test("on Linux a kept machine's reaper is a systemd user service", async () => {
  const bin = temporaryDirectory('boat-reaper-bin-');
  const repository = temporaryDirectory('boat-reaper-checkout-');
  writeFileSync(join(bin, 'systemd-run'), `#!/bin/sh\nprintf '%s\\n' "$@" > '${bin}/arguments'\n`, {
    mode: 0o755,
  });
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  let record;
  try {
    record = await keepOn('linux', repository);
  } finally {
    process.env.PATH = path;
  }
  const args = readFileSync(join(bin, 'arguments'), 'utf8').trimEnd().split('\n');
  expect(args).toContain('--user');
  expect(args.slice(args.indexOf('--') + 1)).toEqual([
    process.execPath,
    join(repository, 'scripts/boat/reap-idle-machine.ts'),
    record,
  ]);
});

test("on macOS a kept machine's reaper is no child of the run", async () => {
  const repository = temporaryDirectory('boat-reaper-checkout-');
  const report = Promise.withResolvers<unknown>();
  // The stand-in reaper reports itself here, so the test waits for it without a clock.
  await using server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      report.resolve(await request.json());
      return new Response();
    },
  });
  mkdirSync(join(repository, 'scripts/boat'), { recursive: true });
  writeFileSync(
    join(repository, 'scripts/boat/reap-idle-machine.ts'),
    `await fetch('${server.url}', { method: 'POST', body: JSON.stringify({ child: process.ppid === ${process.pid}, record: process.argv[2] }) });\n`,
  );
  const record = await keepOn('darwin', repository);
  expect(await report.promise).toEqual({ child: false, record });
});
