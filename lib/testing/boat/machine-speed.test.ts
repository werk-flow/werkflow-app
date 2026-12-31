// Rule test: the numbers that compare two Boat machines come from the machine's own counters.
// check:changed scans scripts/boat/machine-speed.ts
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { temporaryDirectory } from '../temporary-directory';
import { isSlow, machineReading, machineSpeed } from './machine-speed';

const cpuinfo =
  'processor\t: 0\nmodel name\t: Example CPU @ 2.00GHz\n\nprocessor\t: 1\nmodel name\t: Example CPU @ 2.00GHz\n';
const reading = (ticks: string, probeMs = 0) =>
  machineReading(cpuinfo, `cpu  ${ticks}\ncpu0 1 1 1 1\n`, probeMs);

test("a run's shares count only the time between its two readings, and steal is not the run's own work", () => {
  const before = reading('100 0 100 1000 50 0 0 10 0 0', 180);
  const after = reading('500 0 200 1200 100 0 0 260 0 0');
  expect(machineSpeed(before, after, [4, 9])).toEqual({
    model: 'Example CPU @ 2.00GHz',
    cores: 2,
    probeMs: 180,
    busyPercent: 50,
    diskWaitPercent: 5,
    stealPercent: 25,
    meanLoad: 6.5,
  });
});

test('counters the machine does not show read as unknown or zero, never as a failure', () => {
  const empty = machineReading('', '', 5);
  expect(machineSpeed(empty, empty, [])).toMatchObject({
    model: 'unknown',
    cores: 0,
    busyPercent: 0,
    stealPercent: 0,
  });
});

test('a machine is slow over 32 ms, and one without a reading is not', () => {
  expect([null, 31, 32, 33].map(isSlow)).toEqual([false, false, false, true]);
});

// Linux only, as every Boat machine: the script reads /proc.
test.skipIf(process.platform !== 'linux')(
  "a report's machine-speed.json holds the readings the workstation took before the checkout",
  () => {
    const checkout = temporaryDirectory('boat-speed-');
    const report = '.agent-logs/verification/report';
    mkdirSync(join(checkout, report), { recursive: true });
    writeFileSync(join(checkout, 'samples'), '900 2.5\n');
    writeFileSync(join(checkout, 'folders'), `${report}\n`);
    const startChecks = [
      { probeMs: 41, outcome: 'swapped' },
      { probeMs: null, outcome: 'kept' },
    ];
    const script = join(import.meta.dir, '../../../scripts/boat/machine-speed.ts');
    for (const args of [
      ['begin', 'speed'],
      ['end', 'speed', 'samples', 'folders'],
    ])
      expect(
        spawnSync(process.execPath, [script, ...args], {
          cwd: checkout,
          env: { ...process.env, WERKFLOW_BOAT_START_CHECKS: JSON.stringify(startChecks) },
        }).status,
      ).toBe(0);
    const speed: unknown = JSON.parse(readFileSync(join(checkout, report, 'machine-speed.json'), 'utf8'));
    expect(speed).toMatchObject({ meanLoad: 2.5, startChecks });
  },
);
