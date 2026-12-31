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

test('a thread on the Mac needs 2.8 GiB free now, and 4.6 while the alert raises the floor', () => {
  for (const [floor, needed] of [
    [1.8, 2.8],
    [3.6, 4.6],
  ] as const) {
    expect(admitted('thread', mac(needed + 0.01, floor))).toBe(true);
    expect(admitted('thread', mac(needed - 0.01, floor))).toBe(false);
  }
  // What a running check holds counts for nothing: with so small a reserve a start would meet that check.
  expect(admitted('thread', mac(2, 1.8), [4])).toBe(false);
  expect(admission('thread', mac(2.3), []).reason).toStartWith(
    '2.3 GiB available (no heavy command runs); a thread needs 2.8: the floor of 1.8, 0.5 for a check:changed',
  );
  // The other starts keep their cost there.
  expect(admitted('device', mac(5.31))).toBe(true);
  expect(admitted('device', mac(5.29))).toBe(false);
});

test('only a reading taken on macOS uses the numbers of the Mac', () => {
  const script = join(temporaryDirectory('werkflow-machine-room-'), 'workstation-load.py');
  writeFileSync(script, WATCH_SOURCE);
  const answer = { available: 3 * GIB, floor: 1.8 * GIB, blocked: null, alerted: false, watching: true };
  const thread = (platform: NodeJS.Platform): boolean =>
    admission(
      'thread',
      readMachineRoom(
        { WERKFLOW_LOAD_WATCH: script },
        () => ({ status: 0, stdout: JSON.stringify(answer), stderr: '' }),
        platform,
        () => ({ load: 2, cores: 11 }),
      ),
      [],
    ).admitted;
  expect(thread('darwin')).toBe(true);
  expect(thread('linux')).toBe(false);
});

test('the overload of 2026-11-11 replayed: one heavy command at a time, and no setup once the room is at the floor', () => {
  // 18 agent processes held 4.4 GiB and the stack up to 2.1, which left the 15.6 GiB PC at most 9.1.
  const incident = watched(9.1, 1.56);
  expect(admitted('heavy', incident)).toBe(true);
  // The first command reserves 9 GiB as it starts: 0.1 of room is under the 10.56 a second one needs.
  expect(admitted('heavy', incident, [0])).toBe(false);
  expect(admission('heavy', incident, wholeCommands(0)).reason).toContain(
    '0.1 GiB of room (9.1 available, 9.0 still reserved',
  );
  // A setup beside it needs the floor plus 0.1 above that reservation.
  expect(admitted('setup', watched(10.7, 1.56), [0])).toBe(true);
  expect(admitted('setup', watched(10.6, 1.56), [0])).toBe(false);
  // The thread gate admitted the 18th agent. The watch now answers with what those agents leave of the
  // 9.62 GiB T3 Code grants all agent work there (werk-flow/werkflow-planning#1144): 5.2, over a floor of
  // 0.96. A thread needs 7.46, the large steps of its check:changed one at a time included.
  expect(admitted('thread', watched(5.2, 0.96))).toBe(false);
  expect(admitted('thread', watched(7.5, 0.96))).toBe(true);
});

test('the only heavy command runs whenever the machine is not blocked, and says when it has no measured room', () => {
  // A machine full of idle agents must still verify, one command at a time.
  const full = admission('heavy', watched(2, 1.56), []);
  expect(full).toMatchObject({ admitted: true, measured: false });
  expect(full.reason).toContain('It is the only heavy command, so it runs without measured room.');
  expect(admission('heavy', watched(11, 1.56), [])).toMatchObject({ admitted: true, measured: true });
  expect(admitted('heavy', watched(2, 1.56), [1])).toBe(false);
});

test('a running heavy command reserves only what it has not used yet, and a thread counts what it holds', () => {
  // 11.5 GiB available beside a command that already holds 8.5 of its 9: 11 of room fits a second one (10.56).
  expect(admitted('heavy', watched(11.5, 1.56), [8.5])).toBe(true);
  expect(admitted('heavy', watched(11.5, 1.56), [1.5])).toBe(false);
  // A command past its estimate reserves nothing more and never adds room.
  expect(admission('heavy', watched(11.5, 1.56), wholeCommands(10 * GIB)).reason).toContain(
    '0.0 still reserved',
  );
  // Heavy commands aside: 3 GiB available while a check holds 5.5 is the same machine as 8.5 available.
  expect(admitted('thread', watched(3, 1.56), [5.5])).toBe(true);
  expect(admitted('thread', watched(3, 1.56), [5])).toBe(false);
  // All of what a command holds counts, also past its 9 GiB estimate: it frees that much when it ends.
  expect(admitted('thread', watched(0, 3.2), [10])).toBe(true);
  expect(admitted('thread', watched(0, 3.2), [9])).toBe(false);
});

test('a check:changed with only its unit tests left reserves their cost, not the static gates again', () => {
  const units = (held: number): HeavyCommand[] => [{ held: held * GIB, cost: UNIT_PHASE_COST }];
  // 12.6 GiB available beside unit tests that hold 4 of their 6: 10.6 of room fits a second one (10.56).
  expect(admission('heavy', watched(12.6, 1.56), units(4)).admitted).toBe(true);
  expect(admission('heavy', watched(12.5, 1.56), units(4)).admitted).toBe(false);
  expect(admission('heavy', watched(12.6, 1.56), wholeCommands(4 * GIB)).admitted).toBe(false);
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

test('the overload of 2026-11-13 replayed: no simulator boot on the Mac with 3.1 GB available', () => {
  // werk-flow/werkflow-app#418: the boot took the Mac to load 122 and memory pressure warn.
  const before = admission('device', watched(3.1, 1.8), []);
  expect(before.admitted).toBe(false);
  expect(before.reason).toContain('it needs 5.3: the floor of 1.8 and 3.5 for the device.');
  // A running heavy command's unused reservation counts against a boot, as against a second command.
  expect(admitted('device', watched(14.4, 1.8), [0])).toBe(true);
  expect(admitted('device', watched(14.2, 1.8), [0])).toBe(false);
});

test('a blocked machine takes no start of any kind', () => {
  const blocked = watched(14, 1.56, 'the 5-minute load is 40.0 on 14 cores, above 35.0');
  for (const start of ['heavy', 'setup', 'thread', 'device'] as const) {
    const verdict = admission(start, blocked, []);
    expect(verdict.admitted).toBe(false);
    expect(verdict.reason).toBe(
      'This machine takes no start now: the 5-minute load is 40.0 on 14 cores, above 35.0.',
    );
  }
});

// The watch's normal line is 1.5 per core: 24 on the VM's 16 cores, 16.5 on the Mac's 11.
test('a thread waits for a 15-minute load under the normal line, however much memory is free', () => {
  // 2026-11-14 on the VM: load 29 to 55 on 16 cores all morning, 19 GiB available.
  const vm = (load: number): RoomReading => watched(19, 3.2, null, { load, cores: 16, normalLoad: 24 });
  const busy = admission('thread', vm(29), []);
  expect(busy).toMatchObject({ admitted: false, measured: false, unwatched: false });
  expect(busy.reason).toBe(
    "19.0 GiB available plus 0.0 held by heavy commands (no heavy command runs); a thread needs 9.7: the floor of 3.2, 6.0 for a check:changed and 0.5 for each agent. The 15-minute load is 29.0 on 16 cores; a thread needs it under 24.0, the load watch's normal line.",
  );
  expect(admitted('thread', vm(24))).toBe(false);
  expect(admitted('thread', vm(23.9))).toBe(true);
  // A setup, a device and the only heavy command keep the memory rule and the watch's own block above
  // 2.5 per core.
  for (const start of ['heavy', 'setup', 'device'] as const) expect(admitted(start, vm(29))).toBe(true);
  // Below the line, memory still decides.
  expect(admitted('thread', watched(9.6, 3.2, null, { load: 10, cores: 16, normalLoad: 24 }))).toBe(false);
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

test('a macOS memory pressure of warn alone refuses nothing; the measured numbers decide', () => {
  // werk-flow/werkflow-app#454: warn, about 3 of 18 GiB available, load 2.8 on 11 cores, one agent, no
  // heavy command. The floor is 10 % of RAM before the watch's alert opens.
  const warn = mac(2.7, 1.8, 'macOS reports memory pressure: warn');
  expect(admitted('heavy', warn)).toBe(true);
  expect(admitted('setup', warn)).toBe(true);
  // A thread still needs memory for its agent and its check:changed, and the refusal names those
  // numbers, never the pressure.
  const thread = admission('thread', warn, []);
  expect(thread.admitted).toBe(false);
  expect(thread.reason).toStartWith('2.7 GiB available (no heavy command runs)');
  expect(thread.reason).not.toContain('pressure');
  expect(admitted('thread', mac(3.1, 1.8, 'macOS reports memory pressure: warn'))).toBe(true);
  // Critical still blocks every start.
  expect(admitted('setup', mac(9, 1.8, 'macOS reports memory pressure: critical'))).toBe(false);
});

test('a wait for room returns once memory and load both hold', async () => {
  const vm = (available: number, load: number): Admission =>
    admission('thread', watched(available, 3.2, null, { load, cores: 16, normalLoad: 24 }), []);
  // Memory but no load line, then the load line but no memory, then both.
  const verdicts = [vm(19, 30), vm(7, 12), vm(19, 12), vm(2, 40)];
  const waits: string[] = [];
  let measured = 0;
  let pauses = 0;
  const verdict = await waitForAdmission(
    () => {
      const next = verdicts[measured];
      measured += 1;
      if (!next) throw new Error('The wait measured past the admitted verdict.');
      return next;
    },
    (refused) => waits.push(refused.reason),
    async () => {
      pauses += 1;
    },
  );
  expect(verdict.admitted).toBe(true);
  expect([measured, pauses]).toEqual([3, 2]);
  // Only the first refusal is announced.
  expect(waits).toHaveLength(1);
  expect(waits[0]).toContain('The 15-minute load is 30.0 on 16 cores');
  // On a machine without the watch, waiting changes nothing: the wait returns that verdict at once.
  const unwatched = await waitForAdmission(
    () => admission('thread', UNWATCHED, []),
    () => {
      throw new Error('An unwatched machine is no wait.');
    },
    async () => {
      throw new Error('An unwatched machine is no wait.');
    },
  );
  expect(unwatched).toMatchObject({ admitted: false, unwatched: true });
});

// `bun run room --wait` fails only on a refusal waiting cannot change: a thread on a machine without the watch.
test('the room wait on a machine without the watch admits a heavy command, a setup and a device, and fails a thread', () => {
  const directory = temporaryDirectory('werkflow-machine-room-');
  const wait = (start: StartKind) =>
    spawnSync(process.execPath, [resolve(import.meta.dir, '../../../scripts/room.ts'), '--wait', start], {
      encoding: 'utf8',
      env: {
        ...process.env,
        WERKFLOW_LOAD_WATCH: join(directory, 'absent.py'),
        WERKFLOW_HEAVY_SLOT_DIR: join(directory, 'slots'),
      },
    });
  for (const start of ['heavy', 'setup', 'device'] satisfies StartKind[]) {
    const admittedWait = wait(start);
    expect([start, admittedWait.status]).toEqual([start, 0]);
    expect(admittedWait.stdout).toContain(`[room] ${start} admitted: This machine's memory is not measured`);
  }
  const thread = wait('thread');
  expect(thread.status).toBe(1);
  expect(thread.stderr).toContain('[room] thread is refused and waiting cannot change it');
});

test('a machine without the watch keeps a heavy command, a setup and a device going and refuses a thread with the install command', () => {
  expect(admission('heavy', UNWATCHED, [])).toMatchObject({
    admitted: true,
    measured: false,
    unwatched: true,
  });
  expect(admission('setup', UNWATCHED, [])).toMatchObject({
    admitted: true,
    measured: false,
    unwatched: true,
  });
  expect(admission('device', UNWATCHED, [])).toMatchObject({ admitted: true, unwatched: true });
  const thread = admission('thread', UNWATCHED, []);
  expect(thread).toMatchObject({ admitted: false, unwatched: true });
  expect(thread.reason).toBe(
    "This machine's memory is not measured: no load watch at /nowhere. Install the load watch.",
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

test('a stopped timer without a hard refusal keeps the unwatched rules', () => {
  for (const blocked of [null, 'macOS reports memory pressure: warn']) {
    const reading = watchAnswering(
      0,
      JSON.stringify({ available: 1, floor: 2, blocked, alerted: false, watching: false }),
    );
    for (const start of ['heavy', 'setup', 'device'] as const)
      expect(admission(start, reading, []), start).toMatchObject({ admitted: true, unwatched: true });
    expect(admission('thread', reading, [])).toMatchObject({ admitted: false, unwatched: true });
    expect(smallLintFits(reading, [])).toBe(true);
  }
});

// The PC's agents share 9.6 GiB, the VM's 25.3, and the Mac's have no limit.
test("a type check of the whole repository is refused where the agents' limit never holds a heavy command", () => {
  const limited = (floor: number, agentLimit?: number): string | undefined => {
    const reading = watched(9, floor);
    if (!('room' in reading)) throw new Error('The machine has no reading.');
    return typeCheckRefusal({ room: { ...reading.room, agentLimit: agentLimit && agentLimit * GIB } });
  };
  expect(limited(0.96, 9.6)).toContain('Push the draft: its `Check` runs it.');
  expect(limited(2.53, 25.3)).toBeUndefined();
  // Its floor while the alert is open.
  expect(limited(5.06, 25.3)).toBeUndefined();
  // A floor of the machine's own memory, raised on 32 GiB, says nothing about the agents' limit.
  expect(limited(6.4, 12.5)).toBeUndefined();
  expect(limited(1.8)).toBeUndefined();
  expect(typeCheckRefusal(UNWATCHED)).toBeUndefined();
  // The limit holds while the watch's timer is stopped.
  const stopped = watchAnswering(
    0,
    `{"available": 1, "floor": 2, "agentLimit": ${9.6 * GIB}, "blocked": null, "alerted": false, "watching": false}`,
  );
  expect(stopped).toHaveProperty('unwatched');
  expect(typeCheckRefusal(stopped)).toContain('Push the draft');
});

function readRoom(answer: string) {
  const reading = watchAnswering(0, answer);
  if (!('room' in reading)) throw new Error('The machine has no reading.');
  return reading;
}

test('the room is the answer of the load watch', () => {
  expect(
    watchAnswering(
      0,
      '{"available": 10956226560, "floor": 1677124812, "blocked": null, "alerted": false, "watching": true}\n',
    ),
  ).toEqual({
    room: {
      available: 10956226560,
      floor: 1677124812,
      blocked: null,
      alerted: false,
      load: 17,
      cores: 14,
      normalLoad: 21,
      onMac: false,
    },
  });
  const { room } = readRoom(
    '{"available": 1, "floor": 2, "agentLimit": 3, "blocked": null, "alerted": false, "watching": true}',
  );
  expect(room.agentLimit).toBe(3);
  expect(
    watchAnswering(
      0,
      '{"available": 1, "floor": 2, "blocked": "macOS reports memory pressure: warn", "alerted": true, "watching": true}',
    ),
  ).toEqual({
    room: {
      available: 1,
      floor: 2,
      blocked: 'macOS reports memory pressure: warn',
      alerted: true,
      load: 17,
      cores: 14,
      normalLoad: 21,
      onMac: false,
    },
  });
});

// The normal line is the watch's own constant, never a copy here (werk-flow/werkflow-planning
// ops/workstation-load.py). A watch that names none still answers for memory, so its hard
// refusals hold for every start, and only a thread is refused for the missing line
// (CodeRabbit on #390).
test('the normal load line is read from the watch, and without one only a thread is refused', () => {
  const room = '{"available": 1, "floor": 2, "blocked": null, "alerted": false, "watching": true}';
  const withLine = (source: string): RoomReading => watchAnswering(0, room, '', source);
  expect(withLine('CLEAR_LOAD_PER_CORE = 2  # a comment\n')).toMatchObject({ room: { normalLoad: 28 } });
  for (const source of [
    '',
    'LOAD_PER_CORE = 2.5\n',
    'CLEAR_LOAD_PER_CORE = CORES\n',
    '# CLEAR_LOAD_PER_CORE = 1.5\n',
  ])
    expect(withLine(source)).toMatchObject({ room: { normalLoad: null } });
  const noLine = (available: number, blocked: string | null = null): RoomReading =>
    watched(available, 1.8, blocked, { load: 2, cores: 14, normalLoad: null });
  const thread = admission('thread', noLine(20), []);
  expect(thread).toMatchObject({ admitted: false, unwatched: true });
  expect(thread.reason).toContain('names no normal load line');
  for (const start of ['heavy', 'setup', 'device'] as const) {
    expect(admitted(start, noLine(20)), start).toBe(true);
    expect(admitted(start, noLine(20, 'macOS reports memory pressure: critical')), start).toBe(false);
  }
});

test('a missing, stopped, failing or unreadable watch is no reading, never an empty room', () => {
  const missing = readMachineRoom(
    { WERKFLOW_LOAD_WATCH: join(temporaryDirectory('werkflow-machine-room-'), 'absent.py') },
    () => {
      throw new Error('A missing watch is never run.');
    },
  );
  expect(fixOf(missing).unwatched).toStartWith('no load watch at ');

  // The checkout is there but the timer is not installed: "alerted" would stay false forever.
  const stopped = watchAnswering(
    0,
    '{"available": 1, "floor": 2, "blocked": null, "alerted": false, "watching": false}',
  );
  expect(stopped).toMatchObject({
    unwatched: 'the load watch has the script but its timer wrote no sample in 5 minutes',
  });

  const failed = watchAnswering(1, '', "Traceback (most recent call last):\nKeyError: 'MemAvailable'\n");
  expect(failed).toMatchObject({
    unwatched: "the load watch gave no reading (exit 1: KeyError: 'MemAvailable')",
  });
  expect(watchAnswering(null, '')).toMatchObject({ unwatched: 'the load watch gave no reading (exit null)' });

  for (const answer of [
    '',
    'not json',
    '[]',
    '{"available": "10", "floor": 2, "blocked": null, "alerted": false, "watching": true}',
    '{"available": 1, "floor": 2, "alerted": false, "watching": true}',
  ])
    expect(watchAnswering(0, answer)).toMatchObject({ unwatched: 'the load watch gave no reading (exit 0)' });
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

test('a machine without python3, or without ps, is an unwatched machine and never a crash', () => {
  const script = join(temporaryDirectory('werkflow-machine-room-'), 'workstation-load.py');
  writeFileSync(script, '');
  const path = process.env.PATH;
  process.env.PATH = temporaryDirectory('werkflow-machine-room-');
  try {
    const reading = readMachineRoom({ WERKFLOW_LOAD_WATCH: script });
    expect(fixOf(reading).unwatched).toStartWith('the load watch gave no reading (exit null: ');
    expect(fixOf(reading).unwatched).toContain('python3');
    expect(processTable()).toEqual([]);
  } finally {
    process.env.PATH = path;
  }
});

test('the fix names the install of the machine it runs on', () => {
  const absent = { WERKFLOW_LOAD_WATCH: join(temporaryDirectory('werkflow-machine-room-'), 'absent.py') };
  const never = (): never => {
    throw new Error('A missing watch is never run.');
  };
  expect(fixOf(readMachineRoom(absent, never, 'darwin')).fix).toContain(
    'git pull --ff-only && python3 ops/install-mac.py',
  );
  expect(fixOf(readMachineRoom(absent, never, 'linux')).fix).toContain(
    'systemctl --user enable --now workstation-load.timer',
  );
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

test('a start is one of the four kinds', () => {
  expect(['heavy', 'setup', 'thread', 'device'].every(isStartKind)).toBe(true);
  expect([undefined, 'build', 'toString', ''].some(isStartKind)).toBe(false);
});
