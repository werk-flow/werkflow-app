// Rule test: the reaper of a kept Boat machine starts outside its agent's processes. T3 Code ends
// those once the agent idles, and a reaper that ended with them left the machine billed until its
// auto-stop (werk-flow/werkflow-app#1061 on Linux, #1283 on macOS).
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

/**
 * Keeps a machine as if on `platform`, with `launcher` replaced by a script that saves its arguments
 * and, for launchctl, the job file. Answers both with the reaper's expected command.
 */
async function keepOn(platform: 'linux' | 'darwin', launcher: 'systemd-run' | 'launchctl') {
  const bin = temporaryDirectory('boat-reaper-bin-');
  const repository = temporaryDirectory('boat-reaper-checkout-');
  const records = temporaryDirectory('boat-idle-');
  const saveJob = launcher === 'launchctl' ? `cp "$3" '${bin}/job'\n` : '';
  writeFileSync(join(bin, launcher), `#!/bin/sh\nprintf '%s\\n' "$@" > '${bin}/arguments'\n${saveJob}`, {
    mode: 0o755,
  });
  const path = process.env.PATH;
  const real = process.platform;
  process.env.PATH = `${bin}:${path}`;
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
    process.env.PATH = path;
  }
  const [record = ''] = readdirSync(records);
  expect(record).toEndWith('.json');
  return {
    bin,
    args: readFileSync(join(bin, 'arguments'), 'utf8').trimEnd().split('\n'),
    reaper: [process.execPath, join(repository, 'scripts/boat/reap-idle-machine.ts'), join(records, record)],
  };
}

test("on Linux a kept machine's reaper is a systemd user service", async () => {
  const { args, reaper } = await keepOn('linux', 'systemd-run');
  expect(args).toContain('--user');
  expect(args.slice(args.indexOf('--') + 1)).toEqual(reaper);
});

test("on macOS a kept machine's reaper is a launchd job that unloads itself", async () => {
  const { bin, args, reaper } = await keepOn('darwin', 'launchctl');
  const domain = `gui/${process.getuid?.()}`;
  expect(args.slice(0, 2)).toEqual(['bootstrap', domain]);
  const job = readFileSync(join(bin, 'job'), 'utf8');
  // Nothing else starts the job.
  expect(job).toContain('<key>RunAtLoad</key><true/>');
  const label = /<key>Label<\/key><string>([^<]+)</.exec(job)?.[1];
  const program = /<array>(.*)<\/array>/.exec(job)?.[1] ?? '';
  const [shell, flag, script, target, ...command] = [...program.matchAll(/<string>([^<]*)</g)].map(
    ([, value]) => value,
  );
  expect([shell, flag, target]).toEqual(['/bin/sh', '-c', `${domain}/${label}`]);
  expect(script).toContain('launchctl bootout');
  expect(command).toEqual(reaper);
});
