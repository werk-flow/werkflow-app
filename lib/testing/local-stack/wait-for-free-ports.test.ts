import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

// The CI wait for the local stack's ports (.github/actions/local-stack/wait-for-free-ports.sh), run
// against a stand-in `sudo ss`. lib/testing/ci/prepare.test.ts holds the wait before a stack's start.
const script = resolve(import.meta.dir, '../../../.github/actions/local-stack/wait-for-free-ports.sh');

/** Runs the wait against the answers of `ss`, one per look and the last one from then on; null is a failed read. */
function runWait(answers: readonly string[] | null, seconds = 0): { status: number | null; output: string } {
  const bin = temporaryDirectory('werkflow-port-wait-');
  const stub = (name: string, body: string): void => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  answers?.forEach((answer, index) => writeFileSync(join(bin, `answer-${index}`), answer));
  // Each pause takes no time: it moves the shell's own clock on by its second, and to the next answer.
  writeFileSync(join(bin, 'current'), '0');
  writeFileSync(
    join(bin, 'clock.sh'),
    `sleep() { SECONDS=$((SECONDS + $1)); local next=$(($(cat '${bin}/current') + 1)); test ! -e "${bin}/answer-$next" || echo "$next" > '${bin}/current'; }\n`,
  );
  stub('sudo', answers ? `cat "${bin}/answer-$(cat '${bin}/current')"` : 'exit 1');
  const result = spawnSync('bash', [script, '54321', '54327', String(seconds)], {
    encoding: 'utf8',
    env: { ...process.env, BASH_ENV: join(bin, 'clock.sh'), PATH: `${bin}:${process.env.PATH ?? ''}` },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const CLOSED = 'TIME-WAIT 0 0 127.0.0.1:54322 127.0.0.1:40000\n';

test('the wait ends as soon as the last holder is gone, and names each holder once', () => {
  const other = CLOSED.replace('54322 ', '54321 ');
  const { status, output } = runWait([CLOSED + other, CLOSED, ''], 75);
  expect(status).toBe(0);
  expect(output).toMatch(
    /^Holds a port of the stack: TIME-WAIT 127\.0\.0\.1:54322 no process\nHolds a port of the stack: TIME-WAIT 127\.0\.0\.1:54321 no process\nPorts 54321 to 54327 are free after \d+ s\.\n$/,
  );
});

test('a port still held at the end of the wait is a warning, and the start decides', () => {
  const { status, output } = runWait([CLOSED], 9);
  expect(status).toBe(0);
  expect(output).toContain('::warning::Ports 54321 to 54327 are still held after 9 s.');
});

test('a holder on loopback or on every address is named with its process, never with its peer', () => {
  const { status, output } = runWait([
    [
      'ESTAB 0 0 127.0.0.1:54322 203.0.113.7:40000 users:(("some tool",pid=7,fd=4))',
      'LISTEN 0 4096 *:54324 *:*',
      'LISTEN 0 4096 [::ffff:0.0.0.0]:54325 *:*',
      'LISTEN 0 4096 [::]:54327 [::]:*',
      'ESTAB 0 0 10.1.0.4:54326 203.0.113.8:443 users:(("other",pid=8,fd=5))',
      '',
    ].join('\n'),
  ]);
  expect(status).toBe(0);
  expect(output.trim().split('\n')).toEqual([
    'Holds a port of the stack: ESTAB 127.0.0.1:54322 users:(("some tool",pid=7,fd=4))',
    'Holds a port of the stack: LISTEN *:54324 no process',
    'Holds a port of the stack: LISTEN [::ffff:0.0.0.0]:54325 no process',
  ]);
});

test('free ports pass in silence, and holders that cannot be read are said to be unknown', () => {
  expect(runWait([''])).toEqual({ status: 0, output: '' });
  const unread = runWait(null);
  expect(unread.status).toBe(0);
  expect(unread.output).toContain('cannot be read');
});
