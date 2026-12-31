import { expect, test } from 'bun:test';
import { utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import {
  type Admission,
  admission,
  commandRunner,
  heavyStarts,
  isStartKind,
  processTable,
  readMachine,
  readMachineRoom,
  runningHeavyCommands,
  smallLintFits,
  START_COST,
  typeCheckRefusal,
  UNIT_PHASE_COST,
  type HeavyCommand,
  type RoomReading,
  type StartKind,
  waitForAdmission,
} from './machine-room';
import { temporaryDirectory } from '../temporary-directory';
import { wholeCommands } from './heavy-command-fixture';
import { offeredHeavySlots } from './heavy-slot';

const GIB = 1024 ** 3;
// A quiet PC: 15-minute load 2 on 14 cores, under the watch's normal line of 1.5 per core.
const watched = (
  available: number,
  floor: number,
  blocked: string | null = null,
  load: { load: number; cores: number; normalLoad: number | null; onMac?: boolean } = {
    load: 2,
    cores: 14,
    normalLoad: 21,
  },
): RoomReading => ({
  room: { available: available * GIB, floor: floor * GIB, blocked, alerted: false, ...load },
});
const UNWATCHED: RoomReading = { unwatched: 'no load watch at /nowhere', fix: 'Install the load watch.' };
const admitted = (start: StartKind, reading: RoomReading, heavy: readonly number[] = []): boolean =>
  admission(start, reading, wholeCommands(...heavy.map((held) => held * GIB))).admitted;

const mac = (available: number, floor = 1.8, blocked: string | null = null): RoomReading =>
  watched(available, floor, blocked, { load: 2.8, cores: 11, normalLoad: 16.5, onMac: true });

// The watch sets the floor at 10 % of RAM and raises it to 20 % while its alert is open or swap fills
// (werk-flow/werkflow-planning ops/workstation-load.py). The costs are this module's: 9, 0.1, 0.5 and 3.5 GiB.
test('each machine admits a start exactly when its cost fits above the floor', () => {
  for (const [machine, floor] of [
    ['the PC, 15.6 GiB', 1.56],
    ['the PC while its alert is open', 3.12],
    ['the VM, 32 GiB', 3.2],
    ['the VM while its alert is open', 6.4],
  ] as const) {
    const at = (available: number): RoomReading => watched(available, floor);
    // A further heavy command beside one that has used nothing yet: its own 9 GiB on top of the other's 9.
    expect([machine, admitted('heavy', at(floor + 18.01), [0])]).toEqual([machine, true]);
    expect([machine, admitted('heavy', at(floor + 17.99), [0])]).toEqual([machine, false]);
    expect([machine, admitted('setup', at(floor + 0.11))]).toEqual([machine, true]);
    expect([machine, admitted('setup', at(floor + 0.09))]).toEqual([machine, false]);
    expect([machine, admitted('thread', at(floor + 6.51))]).toEqual([machine, true]);
    expect([machine, admitted('thread', at(floor + 6.49))]).toEqual([machine, false]);
    expect([machine, admitted('device', at(floor + 3.51))]).toEqual([machine, true]);
    expect([machine, admitted('device', at(floor + 3.49))]).toEqual([machine, false]);
  }
});

test('the overload of 2026-12-25 replayed: a lint of a few files beside a build on the PC waits for a slot', () => {
  // T3 Code grants all agent work on the PC 9.6 GiB, so its floor is 0.96. A Next build held 4.7 of them.
  const build = wholeCommands(4.7 * GIB);
  expect(smallLintFits(watched(4.9, 0.96), build)).toBe(false);
  // Without a heavy command too: the next one starts without measured room, and would meet the lint.
  expect(smallLintFits(watched(7.1, 0.96), [])).toBe(false);
  // The VM keeps a whole build and the floor beside the lint: 3.2 + 4.3 the build may still take + 1.9.
  expect(smallLintFits(watched(9.5, 3.2), build)).toBe(true);
  expect(smallLintFits(watched(9.3, 3.2), build)).toBe(false);
  expect(smallLintFits(watched(11.2, 3.2), [])).toBe(true);
  expect(smallLintFits(watched(11, 3.2), [])).toBe(false);
  expect(smallLintFits(watched(30, 3.2, 'the 5-minute load is 60'), [])).toBe(false);
  // Nothing measures an unwatched machine, a CI runner among them.
  expect(smallLintFits(UNWATCHED, build)).toBe(true);
});

test('the overload of 2026-11-17 replayed: above the normal line a further heavy command waits, however much memory is free', () => {
  // The VM, 32 GiB and 16 cores: memory alone let six check:changed runs start, and the load reached 74.
  const vm = (load: number): RoomReading => watched(26, 3.2, null, { load, cores: 16, normalLoad: 24 });
  expect(admitted('heavy', vm(10), [0])).toBe(true);
  const crowded = admission('heavy', vm(30), wholeCommands(0));
  expect(crowded).toMatchObject({ admitted: false, measured: false, unwatched: false });
  expect(crowded.reason).toBe(
    "The 15-minute load is 30.0 on 16 cores, at or above 24.0, the load watch's normal line, and 1 heavy command running; a further one waits until the load falls under the line or the running ones end.",
  );
  expect(admitted('heavy', vm(24), [3])).toBe(false);
  expect(admitted('heavy', vm(23.9), [3])).toBe(true);
  // The only heavy command still runs, so a busy machine keeps verifying one command at a time.
  // Unmeasured, it may take slot 0 alone: two that start together cannot both pass as the only one.
  expect(admission('heavy', vm(74), [])).toMatchObject({ admitted: true, measured: false });
  // A watch without its normal line keeps the memory rule.
  expect(admitted('heavy', watched(26, 3.2, null, { load: 74, cores: 16, normalLoad: null }), [0])).toBe(
    true,
  );
});

function fixOf(reading: RoomReading): { unwatched: string; fix: string } {
  if ('room' in reading) throw new Error('The machine has a reading.');
  return reading;
}

const WATCH_SOURCE = 'LOAD_PER_CORE = 2.5\nAVAILABLE_FLOOR = 0.10\nCLEAR_LOAD_PER_CORE = 1.5\n';

function watchAnswering(
  status: number | null,
  stdout: string,
  stderr = '',
  source = WATCH_SOURCE,
): RoomReading {
  const script = join(temporaryDirectory('werkflow-machine-room-'), 'workstation-load.py');
  writeFileSync(script, source);
  const calls: string[][] = [];
  const reading = readMachineRoom(
    { WERKFLOW_LOAD_WATCH: script },
    (command, args) => {
      calls.push([command, ...args]);
      return { status, stdout, stderr };
    },
    'linux',
    () => ({ load: 17, cores: 14 }),
  );
  expect(calls).toEqual([['python3', '-I', script, '--room']]);
  return reading;
}

test.each([
  'too little free space',
  'could not measure free space',
  'macOS reports memory pressure: warn plus another refusal',
])('a stopped timer still blocks every start and small lint for "%s"', (blocked) => {
  const reading = watchAnswering(
    0,
    JSON.stringify({ available: 20 * GIB, floor: GIB, blocked, alerted: false, watching: false }),
  );
  for (const start of ['heavy', 'setup', 'thread', 'device'] as const) {
    const verdict = admission(start, reading, []);
    expect(verdict, start).toMatchObject({ admitted: false, measured: false, unwatched: false });
    expect(verdict.reason).toContain(blocked);
  }
  expect(offeredHeavySlots(reading, [], 2).slots).toEqual([]);
  expect(smallLintFits(reading, [])).toBe(false);
});

function readRoom(answer: string) {
  const reading = watchAnswering(0, answer);
  if (!('room' in reading)) throw new Error('The machine has no reading.');
  return reading;
}

// On 2026-12-23 the PC stalled at load 60, the watch missed its 10 s, and `room --wait heavy` admitted a
// chain of test runs as on a machine without a watch (werk-flow/werkflow-app#1263).
test('a watch that gives no answer in time blocks every start', () => {
  const script = join(temporaryDirectory('werkflow-machine-room-'), 'workstation-load.py');
  writeFileSync(script, WATCH_SOURCE);
  const stalled = readMachineRoom(
    { WERKFLOW_LOAD_WATCH: script },
    () => commandRunner(20)('sleep', ['30']),
    'linux',
    () => ({ load: 60, cores: 14 }),
  );
  for (const start of ['heavy', 'setup', 'thread', 'device'] as const) {
    const verdict = admission(start, stalled, []);
    expect(verdict, start).toMatchObject({ admitted: false, unwatched: false });
    expect(verdict.reason).toContain('gave no answer in 10 s');
    expect(verdict.reason).toContain('the 15-minute load is 60.0 on 14 cores');
  }
});

// The same night two waiters read "1 heavy command running", then "no heavy command runs" while it still ran.
test('a ps that gives no answer in time blocks every start, and never reads as no heavy command', () => {
  const script = join(temporaryDirectory('werkflow-machine-room-'), 'workstation-load.py');
  writeFileSync(script, WATCH_SOURCE);
  const answer = { available: 12 * GIB, floor: GIB, blocked: null, alerted: false, watching: true };
  const { reading, processes } = readMachine(
    { WERKFLOW_LOAD_WATCH: script },
    (command) =>
      command === 'ps'
        ? commandRunner(20)('sleep', ['30'])
        : { status: 0, stdout: JSON.stringify(answer), stderr: '' },
    () => ({ load: 25, cores: 14 }),
  );
  expect(processes).toEqual([]);
  for (const start of ['heavy', 'setup', 'thread', 'device'] as const) {
    const verdict = admission(start, reading, []);
    expect(verdict, start).toMatchObject({ admitted: false, unwatched: false });
    expect(verdict.reason).toContain('ps gave no answer in 10 s');
  }
});

test('a running heavy command is the whole process tree of the pid its slot file names', () => {
  const directory = temporaryDirectory('werkflow-machine-room-');
  writeFileSync(join(directory, 'slot-0'), '500\n'); // check:changed with tsc and eslint below it
  writeFileSync(join(directory, 'slot-1'), '900\n'); // its owner was killed: no such process
  writeFileSync(join(directory, 'slot-2'), ''); // released
  writeFileSync(join(directory, 'setup.lock'), '500\n'); // not a slot
  const row = (pid: number, parent: number, mebibytes: number) => ({
    pid,
    parent,
    resident: mebibytes * 1024 ** 2,
  });
  const processes = [
    row(1, 0, 10),
    row(500, 1, 100),
    row(501, 500, 2000),
    row(502, 501, 900),
    row(700, 1, 4000),
  ];
  expect(runningHeavyCommands(directory, processes)).toEqual([
    { held: 3000 * 1024 ** 2, cost: START_COST.heavy },
  ]);
  expect(runningHeavyCommands(join(directory, 'absent'), processes)).toEqual([]);
  // A slot started when its file was written, and only a live owner's start counts.
  const taken = new Date(Date.UTC(2026, 11, 4, 20, 10, 31));
  utimesSync(join(directory, 'slot-0'), taken, taken);
  expect(heavyStarts(directory, processes)).toEqual(new Map([[0, taken.getTime()]]));
  expect(heavyStarts(join(directory, 'absent'), processes)).toEqual(new Map());
});
