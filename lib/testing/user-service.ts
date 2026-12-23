import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Starts `command` as a transient systemd user service in the caller's folder and answers whether it
 * started. T3 Code runs each agent in a systemd scope and stops that scope once the agent idles, which
 * ends every process in it, a detached one included; a service is outside it. False without systemd
 * (macOS) or when the service does not start: the caller then starts a detached process.
 */
export function startUserService(
  command: readonly [string, ...string[]],
  options: readonly string[] = [],
): boolean {
  if (process.platform !== 'linux') return false;
  const [program, ...args] = command;
  const result = spawnSync(
    'systemd-run',
    [
      '--user',
      '--collect',
      '--quiet',
      // Wait for exec, so a failed start falls back and a command's exit does not.
      '--service-type=exec',
      '--same-dir',
      ...options,
      '--',
      program,
      // ExecStart expands dollar signs in arguments. Keep them literal on all systemd versions.
      ...args.map((arg) => arg.replaceAll('$', () => '$$')),
    ],
    { stdio: 'ignore' },
  );
  return result.status === 0;
}

/**
 * Starts `command` as a one-shot launchd job of the logged-in macOS user, in the caller's folder, and
 * answers whether launchd took it. The macOS counterpart of `startUserService`: T3 Code ends an idle
 * agent's processes there too, a detached one included, and a job is launchd's own child. The job gets
 * launchd's environment, not the caller's, and removes itself once the command ends. False off macOS or
 * without a login session: the caller then starts a detached process.
 */
export function startLaunchdJob(command: readonly [string, ...string[]]): boolean {
  if (process.platform !== 'darwin' || !process.getuid) return false;
  const domain = `gui/${process.getuid()}`;
  const label = `app.werkflow.job-${randomUUID()}`;
  const text = (value: string) => `<string>${Bun.escapeHTML(value)}</string>`;
  // launchd keeps a finished job loaded until logout, so the job's shell unloads it last.
  const job = ['/bin/sh', '-c', '"$@"; exec launchctl bootout "$0"', `${domain}/${label}`, ...command];
  const folder = mkdtempSync(join(tmpdir(), 'werkflow-launchd-'));
  try {
    const plist = join(folder, `${label}.plist`);
    writeFileSync(
      plist,
      `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key>${text(label)}
<key>ProgramArguments</key><array>${job.map(text).join('')}</array>
<key>WorkingDirectory</key>${text(process.cwd())}
<key>RunAtLoad</key><true/>
</dict></plist>
`,
      // launchctl refuses a job file that others can write.
      { mode: 0o600 },
    );
    return spawnSync('launchctl', ['bootstrap', domain, plist], { stdio: 'ignore' }).status === 0;
  } finally {
    // launchd has read the file once bootstrap returns.
    rmSync(folder, { recursive: true, force: true });
  }
}
