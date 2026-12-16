// Rule test: the reaper of a kept Boat machine starts outside its agent's systemd scope. T3 Code stops
// that scope once the agent idles, and a reaper that ended with it left the machine billed until its
// auto-stop (werk-flow/werkflow-app#1061).
import { expect, test } from 'bun:test';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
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

test("on Linux a kept machine's reaper is a systemd user service", async () => {
  const bin = temporaryDirectory('boat-reaper-bin-');
  // Off Linux the reaper is a detached process; this folder holds no reaper script, so it ends at once.
  const repository = temporaryDirectory('boat-reaper-checkout-');
  const records = temporaryDirectory('boat-idle-');
  writeFileSync(join(bin, 'systemd-run'), `#!/bin/sh\nprintf '%s\\n' "$@" > '${bin}/arguments'\n`, {
    mode: 0o755,
  });
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    const signal = new AbortController().signal;
    const kept = await keepMachine(
      { id: 'bx_kept0001', client, log: () => undefined },
      { repository, form: 'main', signal, records, wipeScript: () => 'true\n' },
    );
    expect(kept).toBe(true);
  } finally {
    process.env.PATH = path;
  }
  const [record = ''] = readdirSync(records);
  expect(record).toEndWith('.json');
  if (process.platform !== 'linux') return;
  const args = readFileSync(join(bin, 'arguments'), 'utf8').trimEnd().split('\n');
  expect(args).toContain('--user');
  expect(args.slice(args.indexOf('--') + 1)).toEqual([
    process.execPath,
    join(repository, 'scripts/boat/reap-idle-machine.ts'),
    join(records, record),
  ]);
});
