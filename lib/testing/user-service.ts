import { spawnSync } from 'node:child_process';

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
