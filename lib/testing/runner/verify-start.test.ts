// check:changed scans scripts/verify.ts
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

function verify(args: string[] = [], env: Record<string, string> = {}) {
  return spawnSync(
    process.execPath,
    [
      '--preload',
      resolve(import.meta.dir, '../fixtures/verify-start.ts'),
      'scripts/verify.ts',
      'run',
      ...args,
    ],
    {
      encoding: 'utf8',
      env: { NODE_ENV: 'test', HOME: temporaryDirectory('verify-home-'), PATH: process.env.PATH, ...env },
    },
  );
}

test('verify refuses an unknown option before asking Boat or requesting a slot', () => {
  const { status, stderr, stdout } = verify(['--typo']);
  expect(stdout).toBe('');
  expect(stderr).toContain('Unknown or repeated argument: --typo');
  expect(status).toBe(1);
});

test('verify help lists the options without asking Boat or requesting a slot', () => {
  const { status, stderr, stdout } = verify(['--help']);
  expect(stdout).not.toContain('Boat requested');
  expect(stdout).not.toContain('Slot requested');
  for (const option of ['--mode', '--target', '--group', '--jobs', '--fresh', '--stop-at-failure'])
    expect(stdout).toContain(option);
  expect(stdout).toMatch(/--untimed.*without enforcing deadlines/);
  expect(stdout).toMatch(/--boat-sql-only.*--fresh/);
  expect(stderr).toBe('');
  expect(status).toBe(0);
});

const measurement = ['--boat-sql-only', '--fresh', '--group', 'sql:security'];

test('a Boat-only SQL run stops at unavailability before the workstation slot or local planning', () => {
  const { status, stderr, stdout } = verify(measurement);
  expect(stdout.trim()).toBe('Boat requested');
  expect(stderr).toContain('Daily budget exhausted.');
  expect(stderr).toContain('No local fallback');
  expect(status).toBe(1);
});

test('Boat-only SQL requires one fresh registered group and normal local-target proof', () => {
  for (const args of [
    ['--boat-sql-only', '--group', 'sql:security'],
    ['--boat-sql-only', '--fresh'],
    ...['unit:all', 'sql:unknown-group', 'sql:security,sql:security', 'sql:security,unit:all'].map((id) => [
      ...measurement.slice(0, -1),
      id,
    ]),
    [...measurement, '--untimed'],
    [...measurement, '--target', 'cloud'],
    [...measurement, '--mode', 'release'],
    [...measurement, '--boat-sql-only'],
  ]) {
    const { status, stdout, stderr } = verify(args);
    expect(stdout, args.join(' ')).toBe('');
    expect(stderr).toContain('--boat-sql-only');
    expect(status).toBe(1);
  }
});

test('a local override, CI, a remote machine or alert priority refuses Boat-only SQL before dispatch', () => {
  for (const [name, value] of [
    ['WERKFLOW_VERIFY_LOCAL', '1'],
    ['CI', 'true'],
    ['WERKFLOW_BOAT_MACHINE', '1'],
    ['WERKFLOW_BOAT_ALERT', '123'],
  ] as const) {
    const { status, stdout, stderr } = verify(measurement, { [name]: value });
    expect(stdout, name).toBe('');
    expect(stderr).toContain(name);
    expect(status).toBe(1);
  }
});

test('verify explains a Boat refusal once before waiting for a local slot', () => {
  const { status, stdout } = verify();
  expect(stdout.trim().split('\n')).toEqual([
    'Boat requested',
    '[verify] BOAT IS UNAVAILABLE: Daily budget exhausted.',
    'Slot requested',
  ]);
  expect(status).toBe(77);
});
