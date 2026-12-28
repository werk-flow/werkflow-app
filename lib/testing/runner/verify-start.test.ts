// check:changed scans scripts/verify.ts
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

function verify(...args: string[]) {
  return spawnSync(
    process.execPath,
    ['--preload', resolve(import.meta.dir, '../fixtures/verify-start.ts'), 'scripts/verify.ts', ...args],
    { encoding: 'utf8' },
  );
}

test('verify refuses an unknown option before asking Boat or requesting a slot', () => {
  const { status, stderr, stdout } = verify('run', '--typo');
  expect(stdout).toBe('');
  expect(stderr).toContain('Unknown or repeated argument: --typo');
  expect(status).toBe(1);
});

test('verify help lists the options without asking Boat or requesting a slot', () => {
  const { status, stderr, stdout } = verify('run', '--help');
  expect(stdout).not.toContain('Boat requested');
  expect(stdout).not.toContain('Slot requested');
  for (const option of ['--mode', '--target', '--group', '--jobs', '--fresh', '--stop-at-failure'])
    expect(stdout).toContain(option);
  expect(stdout).toMatch(/--untimed.*without enforcing deadlines/);
  expect(stderr).toBe('');
  expect(status).toBe(0);
});

test('verify explains a Boat refusal once before waiting for a local slot', () => {
  const { status, stdout } = verify('run');
  expect(stdout.trim().split('\n')).toEqual([
    'Boat requested',
    '[verify] BOAT IS UNAVAILABLE: Daily budget exhausted.',
    'Slot requested',
  ]);
  expect(status).toBe(77);
});
