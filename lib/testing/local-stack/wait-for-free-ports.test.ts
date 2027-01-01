import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

// The CI wait for the local stack's ports (.github/actions/local-stack/wait-for-free-ports.sh), run
// against a stand-in `sudo ss`. lib/testing/ci/prepare.test.ts holds the wait before a stack's start.
const script = resolve(import.meta.dir, '../../../.github/actions/local-stack/wait-for-free-ports.sh');

/** Runs the wait against the answers of `ss`, one per look and the last one from then on. */
function runWait(answers: readonly string[], seconds: number): { status: number | null; output: string } {
  const bin = temporaryDirectory('werkflow-port-wait-');
  const stub = (name: string, body: string): void => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  answers.forEach((answer, index) => writeFileSync(join(bin, `answer-${index}`), answer));
  // Each pause takes no time: it moves the shell's own clock on by its second, and to the next answer.
  writeFileSync(join(bin, 'current'), '0');
  writeFileSync(
    join(bin, 'clock.sh'),
    `sleep() { SECONDS=$((SECONDS + $1)); local next=$(($(cat '${bin}/current') + 1)); test ! -e "${bin}/answer-$next" || echo "$next" > '${bin}/current'; }\n`,
  );
  stub('sudo', `cat "${bin}/answer-$(cat '${bin}/current')"`);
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

test('a holder is named with its process, never with its peer: the log is public', () => {
  const { output } = runWait(
    ['ESTAB 0 0 127.0.0.1:54322 203.0.113.7:40000 users:(("some tool",pid=7,fd=4))\n', ''],
    75,
  );
  expect(output).toContain('ESTAB 127.0.0.1:54322 users:(("some tool",pid=7,fd=4))');
  expect(output).not.toContain('203.0.113.7');
});

test('a socket on a private interface stays out of the public log', () => {
  const unrelated = 'ESTAB 0 0 10.1.0.4:54326 203.0.113.8:443 users:(("other",pid=8,fd=5))\n';
  expect(runWait([unrelated], 0).output).toBe('');
});
