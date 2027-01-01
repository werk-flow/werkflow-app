import { expect, test } from 'bun:test';
import { utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  admission,
  commandRunner,
  heavyStarts,
  processTable,
  readMachine,
  readMachineRoom,
  runningHeavyCommands,
  smallLintFits,
  START_COST,
  typeCheckRefusal,
  type RoomReading,
  type StartKind,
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
const admitted = (start: StartKind, reading: RoomReading, heavy: readonly number[] = []): boolean =>
  admission(start, reading, wholeCommands(...heavy.map((held) => held * GIB))).admitted;

// The watch sets the floor at 10 % of RAM and raises it to 20 % while its alert is open or swap fills
// (werk-flow/werkflow-planning ops/workstation-load.py). The costs are this module's: 9, 0.1, 0.5 and 3.5 GiB.
test('each machine admits a start exactly when its cost fits above the floor', () => {
  // The PC, 15.6 GiB.
  const floor = 1.56;
  const at = (available: number): RoomReading => watched(available, floor);
  // A further heavy command beside one that has used nothing yet: its own 9 GiB on top of the other's 9.
  expect(admitted('heavy', at(floor + 18.01), [0])).toBe(true);
  expect(admitted('heavy', at(floor + 17.99), [0])).toBe(false);
  expect(admitted('setup', at(floor + 0.11))).toBe(true);
  expect(admitted('setup', at(floor + 0.09))).toBe(false);
  expect(admitted('thread', at(floor + 6.51))).toBe(true);
  expect(admitted('thread', at(floor + 6.49))).toBe(false);
  expect(admitted('device', at(floor + 3.51))).toBe(true);
  expect(admitted('device', at(floor + 3.49))).toBe(false);
  // What a running heavy command has not used yet is no room for a boot, and one past its cost adds none.
  expect(admitted('device', at(floor + 12.49), [0])).toBe(false);
  expect(admitted('heavy', at(floor + 8.99), [10])).toBe(false);
  // Heavy commands aside: 3 GiB available while a check holds 5.5 is the same machine as 8.5 available.
  expect(admitted('thread', watched(3, 1.56), [5.5])).toBe(true);
  expect(admitted('thread', watched(3, 1.56), [5])).toBe(false);
});

test('a thread on the Mac needs its room free now: what a running check holds counts for nothing', () => {
  // One thread needs 2.8 GiB: the floor, half a GiB for its check and its own half.
  const mac = watched(2.79, 1.8, null, { load: 2.8, cores: 11, normalLoad: 16.5, onMac: true });
  expect(admitted('thread', mac, [4])).toBe(false);
});

test('without a heavy command a lint of a few files waits where the next heavy command would meet it', () => {
  // T3 Code grants all agent work on the PC 9.6 GiB, so its floor is 0.96. The next heavy command starts
  // without measured room, and would meet the lint.
  expect(smallLintFits(watched(7.1, 0.96), [])).toBe(false);
  // The VM keeps a whole build and the floor beside the lint.
  expect(smallLintFits(watched(11.2, 3.2), [])).toBe(true);
  expect(smallLintFits(watched(11, 3.2), [])).toBe(false);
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

const WATCH_SOURCE = 'LOAD_PER_CORE = 2.5\nAVAILABLE_FLOOR = 0.10\nCLEAR_LOAD_PER_CORE = 1.5\n';

function watchAnswering(stdout: string): RoomReading {
  const script = join(temporaryDirectory('werkflow-machine-room-'), 'workstation-load.py');
  writeFileSync(script, WATCH_SOURCE);
  const calls: string[][] = [];
  const reading = readMachineRoom(
    { WERKFLOW_LOAD_WATCH: script },
    (command, args) => {
      calls.push([command, ...args]);
      return { status: 0, stdout, stderr: '' };
    },
    'linux',
    () => ({ load: 17, cores: 14 }),
  );
  expect(calls).toEqual([['python3', '-I', script, '--room']]);
  return reading;
}

test("the room is the watch's answer with its normal load line, and only macOS uses the numbers of the Mac", () => {
  const answer = { available: 3 * GIB, floor: 1.8 * GIB, blocked: null, alerted: false };
  // The PC's `LOAD_PER_CORE` of 2.5 is the watch's block, not the line a thread needs.
  expect(watchAnswering(JSON.stringify({ ...answer, watching: true }))).toEqual({
    room: { ...answer, load: 17, cores: 14, normalLoad: 21, onMac: false },
  });
});

test('a watch without its normal load line admits no thread', () => {
  const noLine = watched(20, 1.8, null, { load: 2, cores: 14, normalLoad: null });
  expect(admission('thread', noLine, [])).toMatchObject({ admitted: false, unwatched: true });
});

test('a stopped timer still blocks every start and small lint for "macOS reports memory pressure: warn plus another refusal"', () => {
  const blocked = 'macOS reports memory pressure: warn plus another refusal';
  const reading = watchAnswering(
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

test("a stopped timer keeps the PC's agent limit, so a whole type check stays refused there", () => {
  const stopped = watchAnswering(
    JSON.stringify({
      available: 1,
      floor: 2,
      agentLimit: 9.6 * GIB,
      blocked: null,
      alerted: false,
      watching: false,
    }),
  );
  expect(stopped).toHaveProperty('unwatched');
  expect(typeCheckRefusal(stopped)).toContain('Push the draft');
});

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

test('the process table is every pid with its parent, resident bytes and state', () => {
  const rows = processTable(() => ({
    status: 0,
    stdout: '    1     0  12400 Ss\n  812     1 353000 Z+\n\n  bad line\n',
    stderr: '',
  }));
  expect(rows).toEqual([
    { pid: 1, parent: 0, resident: 12400 * 1024, state: 'Ss' },
    { pid: 812, parent: 1, resident: 353000 * 1024, state: 'Z+' },
  ]);
  // Rows from a ps that failed are not every process.
  expect(processTable(() => ({ status: 1, stdout: '    1     0  12400 Ss\n', stderr: '' }))).toBeUndefined();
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
