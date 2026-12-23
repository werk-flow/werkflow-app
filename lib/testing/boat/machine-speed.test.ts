// Rule test: the numbers that compare two Boat machines come from the machine's own counters.
import { expect, test } from 'bun:test';
import { machineReading, machineSpeed } from './machine-speed';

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
