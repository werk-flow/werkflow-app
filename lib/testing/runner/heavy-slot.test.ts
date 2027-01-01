import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import {
  HEAVY_START_SPACING,
  hasFlock,
  heavySlotCount,
  offeredHeavySlots,
  runInHeavySlot,
  startedTogether,
  tryHeavySlot,
} from './heavy-slot';
import {
  type HeavyCommand,
  heavyStarts,
  type RoomReading,
  runningHeavyCommands,
  UNIT_PHASE_COST,
} from './machine-room';
import { HEAVY_SLOT_VARIABLE } from './unit-run-weight';
import { temporaryDirectory } from '../temporary-directory';
import { wholeCommands } from './heavy-command-fixture';
import {
  endAll,
  exited,
  held,
  owner,
  printed,
  processes,
  slotDirectory,
  slotScript,
  slots,
} from '../fixtures/heavy-slot-processes';

const GIB = 1024 ** 3;

afterEach(endAll);
afterEach(() => mock.restore());

// CI lints two parts of the repository at a time (lintLanes in heavy-command.ts).
test('two lanes run two commands at the same time, every command runs, and the first failure in order is the result', async () => {
  const reported = spyOn(console, 'error').mockImplementation(() => {});
  const folder = temporaryDirectory('werkflow-lanes-');
  const asked = join(folder, 'asked');
  const answered = join(folder, 'answered');
  const last = join(folder, 'last');
  execFileSync('mkfifo', [asked, answered]);
  const shell = (script: string): string[] => ['sh', '-c', script];
  const run = runInHeavySlot(
    [
      // Each of the two waits for the other, so neither ends alone.
      shell(`echo ask > ${asked}; read -r reply < ${answered}; exit 3`),
      shell(`read -r question < ${asked}; echo reply > ${answered}; exit 4`),
      shell(`touch ${last}`),
    ],
    false,
    2,
  );
  expect(await run).toBe(3);
  expect(readdirSync(folder).toSorted()).toEqual(['answered', 'asked', 'last']);
  // Each failed command is named, the one that passed is not.
  expect(
    reported.mock.calls
      .flat()
      .map((line) => String(line).slice(0, 28))
      .toSorted(),
  ).toEqual(['[heavy-slot] exit 3: sh -c e', '[heavy-slot] exit 4: sh -c r']);
});

// `free -m` total of the PC's WSL machine, where three slots of type-aware eslint stalled it, and
// `free -b` total of the VM.
const PC_MEMORY = 15_994 * 1024 ** 2;
const VM_MEMORY = 33_659_383_808;

const pcRoom = (available: number) => ({
  room: {
    available: available * GIB,
    floor: 1.56 * GIB,
    blocked: null,
    alerted: false,
    load: 2,
    cores: 14,
    normalLoad: 21,
  },
});
const UNWATCHED: RoomReading = { unwatched: 'no load watch at /nowhere', fix: 'Install the load watch.' };

// werk-flow/werkflow-app#896, 2026-12-04 on the VM: the 15-minute load touched its normal line with
// 22.8 GB available and one heavy command running. Four waiting check:changed runs read that one room
// and took slots 1 to 4 within 4 s; the load reached 300 and the runs took two hours.
test('the overload of 2026-12-04 replayed: one further heavy command starts on a reading, the others wait', () => {
  const withAvailable = (available: number): RoomReading => ({
    room: {
      available: available * GIB,
      floor: 6.3 * GIB,
      blocked: null,
      alerted: false,
      load: 23.9,
      cores: 16,
      normalLoad: 24,
    },
  });
  // Each waiter that measures after a further one took its slot waits until that one shows, even
  // where the memory would hold it.
  const roomy = withAvailable(31);
  const spaced = offeredHeavySlots(roomy, wholeCommands(3 * GIB, 0), 3, 4_000);
  expect(spaced).toMatchObject({ slots: [], admitted: false, measured: false, unwatched: false });
  expect(offeredHeavySlots(roomy, wholeCommands(3 * GIB, 0), 3, HEAVY_START_SPACING).slots).toHaveLength(3);
  // Waiters that measured before any of them took a slot see each other once they hold one, and
  // each gives its slot back to measure again. The running command started 10 min before.
  const at = Date.UTC(2026, 11, 4, 20, 10, 31);
  const starts = new Map([
    [0, at - 10 * 60_000],
    [1, at],
    [2, at + 1_000],
    [3, at + 2_000],
    [4, at + 4_000],
  ]);
  expect([1, 2, 3, 4].map((slot) => startedTogether(starts, slot))).toEqual([true, true, true, true]);
  // A checks while B's slot file is emptied but not yet written, so A sees only the old command and
  // keeps slot 1. B checks after A's write and sees A's start before its own: B gives its slot back.
  const missed = new Map([
    [0, at - 10 * 60_000],
    [1, at],
  ]);
  expect(startedTogether(missed, 1)).toBe(false);
  expect(startedTogether(new Map([...missed, [2, at + 1_000]]), 2)).toBe(true);
  // The other order: B missed A's half-written file and keeps slot 2; A then sees B's newer start.
  expect(startedTogether(new Map([...missed, [2, at + 1_000]]), 1)).toBe(true);
  // A recheck that cannot see its own slot, as when `ps` fails, keeps nothing.
  expect(startedTogether(new Map(), 1)).toBe(true);
});

// Rule test: the gate admits no more heavy commands at once than their measured peak fits.
// werk-flow/werkflow-planning#828: on the VM on 2026-12-10, one check:changed's whole process tree
// peaked at 8.6 GiB (tsc 4.7, unit tests 2.0, eslint and knip 1.9). START_COST.heavy charged 4, so
// the VM counted six slots and four runs took it to load 180.
const MEASURED_PEAK = 8.6 * GIB;

/**
 * How many heavy commands the gate starts from an idle machine, one after another, when each has
 * grown to `grown` of its peak by the time the next one measures.
 */
function startedFromIdle(idle: number, floor: number, count: number, grown: number): number {
  const running: HeavyCommand[] = [];
  for (;;) {
    const held = running.reduce((sum, command) => sum + command.held, 0);
    const reading: RoomReading = {
      room: {
        available: idle - held,
        floor,
        blocked: null,
        alerted: false,
        load: 2,
        cores: 16,
        normalLoad: 24,
      },
    };
    // Slots are taken in order, so the next free one is running.length.
    if (!offeredHeavySlots(reading, running, count, HEAVY_START_SPACING).slots.includes(running.length))
      return running.length;
    running.push(...wholeCommands(grown * MEASURED_PEAK));
  }
}

test('the only heavy command without measured room may take slot 0 alone', () => {
  // Two commands that start together both see "no heavy command runs": one slot means one of them waits.
  expect(offeredHeavySlots(pcRoom(3), [], 2)).toMatchObject({ slots: [0], admitted: true, measured: false });
});

test('a watch without its load line leaves the VM two heavy slots, as no watch does', () => {
  // A third command could start on an overloaded machine that nothing measures.
  expect(heavySlotCount(VM_MEMORY, pcRoom(8))).toBe(3);
  expect(heavySlotCount(VM_MEMORY, { room: { ...pcRoom(8).room, normalLoad: null } })).toBe(2);
});

test('a blocked machine offers no slot, also not to its only heavy command', () => {
  const blocked = { room: { ...pcRoom(10).room, blocked: 'the load is above its normal line' } };
  expect(offeredHeavySlots(blocked, [], 1).slots).toEqual([]);
});

test('an unwatched machine that runs its whole count offers no slot, also not a free one', () => {
  expect(offeredHeavySlots(UNWATCHED, wholeCommands(GIB, GIB), 2).slots).toEqual([]);
});

test('the gate admits no more heavy commands than their measured peak fits: two on the VM, one on the PC', () => {
  for (const machine of [
    // The VM idle on 2026-12-09: 28.6 of 31.3 GiB available. Its floor is 10 % of RAM, 20 % with full swap.
    { name: 'the VM', memory: VM_MEMORY, idle: 28.6 * GIB, floor: 0.1 * VM_MEMORY, expected: 2 },
    {
      name: 'the VM with full swap',
      memory: VM_MEMORY,
      idle: 28.6 * GIB,
      floor: 0.2 * VM_MEMORY,
      expected: 2,
    },
    // The PC with nothing but its own load: about 6 GiB of 15.6 (werk-flow/werkflow-planning#294).
    { name: 'the PC', memory: PC_MEMORY, idle: PC_MEMORY - 6 * GIB, floor: 0.1 * PC_MEMORY, expected: 1 },
  ]) {
    const count = heavySlotCount(machine.memory, pcRoom(8));
    // Without the load watch the count is the only limit: its commands fit beside the machine's own load.
    const unwatched = heavySlotCount(machine.memory, UNWATCHED);
    expect([machine.name, unwatched === 1 || unwatched * MEASURED_PEAK <= machine.memory - 6 * GIB]).toEqual([
      machine.name,
      true,
    ]);
    for (const grown of [0, 0.5, 1]) {
      const started = startedFromIdle(machine.idle, machine.floor, count, grown);
      // The first one always runs; every further one leaves the floor free at their peak.
      const fits = started === 1 || started * MEASURED_PEAK <= machine.idle - machine.floor;
      expect([machine.name, grown, started, fits]).toEqual([machine.name, grown, machine.expected, true]);
    }
  }
});

// Without flock nothing would limit the command, so it does not start (it used to warn and run).
test('a heavy command on a machine without flock is refused', async () => {
  const directory = slotDirectory();
  const refused = slotScript(
    directory,
    `process.env.PATH = ${JSON.stringify(directory)};
    const outcome = await acquireHeavySlot('no flock').then(() => 'started', (error) => error.message);
    console.log(outcome, 'end');`,
  );
  expect(await printed(refused, 'end')).toContain('Refused: flock is missing');
});

// The slots are util-linux flock locks; a machine without flock runs no heavy command, as the test above proves.
if (hasFlock()) {
  // An overload can stop the watch and ps together: then nothing counts the running commands.
  test('without an answer from ps an unwatched machine starts nothing, although its slots are free', async () => {
    const directory = slotDirectory();
    const bin = slotDirectory();
    writeFileSync(join(bin, 'ps'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
    const uncounted = slotScript(
      directory,
      `process.env.PATH = ${JSON.stringify(bin)} + ':' + process.env.PATH;
      await acquireHeavySlot('uncounted'); console.log('uncounted started');`,
    );
    expect(await printed(uncounted, 'uncounted ')).toContain('uncounted waits: ps gave no answer');
  });

  test('a held slot is refused to another owner and the other slots stay free', async () => {
    const directory = slotDirectory();
    await held(directory, 0, owner().pid);
    expect(await tryHeavySlot(directory, 0, process.pid)).toBeNull();
    expect((await held(directory, 1, process.pid)).slot).toBe(1);
  });

  test('a slot in its unit phase keeps its owner and its start, and reserves less until it is released', async () => {
    const directory = slotDirectory();
    const { pid } = owner();
    const slot = await held(directory, 0, pid);
    const file = join(directory, 'slot-0');
    const started = new Date(Date.UTC(2026, 11, 23, 10, 0, 0));
    utimesSync(file, started, started);
    const processTable = [{ pid, parent: 1, resident: 4 * GIB }];
    expect(runningHeavyCommands(directory, processTable)).toEqual(wholeCommands(4 * GIB));
    slot.enterUnitPhase();
    expect(runningHeavyCommands(directory, processTable)).toEqual([{ held: 4 * GIB, cost: UNIT_PHASE_COST }]);
    // A further start is spaced from when this one took its slot, not from its phase change.
    expect(heavyStarts(directory, processTable)).toEqual(new Map([[0, started.getTime()]]));
    slot.release();
    await slot.released;
    await held(directory, 0, pid);
    expect(runningHeavyCommands(directory, processTable)).toEqual(wholeCommands(4 * GIB));
  });

  /** Holds as many slots as this machine has without the load watch. */
  async function fillSlots(directory: string): Promise<void> {
    const count = heavySlotCount(totalmem(), UNWATCHED);
    for (let slot = 0; slot < count; slot += 1) await held(directory, slot, owner().pid);
  }

  async function freeSlots(): Promise<void> {
    const busy = slots.splice(0);
    for (const slot of busy) slot.release();
    await Promise.all(busy.map((slot) => slot.released));
  }

  // Drive the acquisition poll through stdin. Keep the flock holder's timers real.
  const pollOnInput = `
    const schedule = globalThis.setTimeout;
    globalThis.setTimeout = (resume, delay, ...args) => {
      if (delay < 5000 || delay >= 7000) return schedule(resume, delay, ...args);
      process.stdin.once('data', () => { process.stdin.pause(); resume(); });
      process.stdin.resume();
    };
  `;

  test('the older waiter takes a freed slot even when the newer waiter polls first', async () => {
    const directory = slotDirectory();
    await fillSlots(directory);
    const older = slotScript(
      directory,
      `${pollOnInput} Date.now = () => 2; const slot = await acquireHeavySlot('older'); slot.release(); await slot.released;`,
    );
    await printed(older, 'older waits');
    await freeSlots();

    const newer = slotScript(
      directory,
      `${pollOnInput} Date.now = () => 1; const slot = await acquireHeavySlot('newer'); console.log('[heavy-slot] newer acquired'); slot.release(); await slot.released;`,
    );
    expect(await printed(newer, '[heavy-slot] newer ')).toContain('newer waits: 1 waiter ahead.');
    const acquired = printed(older, 'older took heavy slot');
    const olderEnded = exited(older);
    older.stdin?.write('poll');
    expect(await acquired).toContain('older took heavy slot');
    expect(await olderEnded).toBe(0);

    await fillSlots(directory);
    const blockedAtFront = printed(newer, 'newer waits: every heavy slot');
    newer.stdin?.write('poll');
    expect(await blockedAtFront).toContain('newer waits: every heavy slot');
    await freeSlots();

    const newerEnded = exited(newer);
    newer.stdin?.write('poll');
    expect(await newerEnded).toBe(0);
  });

  // werk-flow/werkflow-app#1681: on the PC one type check takes the memory its agents have left.
  test('a type check of the whole repository is refused at once where the agents can never hold it', async () => {
    const directory = slotDirectory();
    // A command that is not refused waits for this slot instead of starting a type check.
    await held(directory, 0, owner().pid);
    const watch = join(directory, 'watch.py');
    const room = {
      available: 5 * GIB,
      floor: 0.96 * GIB,
      agentLimit: 9.6 * GIB,
      blocked: null,
      alerted: false,
    };
    const answer = JSON.stringify(JSON.stringify({ ...room, watching: true }));
    writeFileSync(watch, `CLEAR_LOAD_PER_CORE = 1000000\nprint(${answer})\n`);
    const tsc = ['scripts/heavy.ts', '--', 'node', 'node_modules/typescript7/bin/tsc', '--noEmit'];
    for (const script of [tsc, ['scripts/check-changed.ts']]) {
      const check = spawn(process.execPath, script, {
        cwd: resolve(import.meta.dir, '../../..'),
        env: {
          ...process.env,
          CI: '',
          [HEAVY_SLOT_VARIABLE]: '',
          WERKFLOW_HEAVY_SLOT_DIR: directory,
          WERKFLOW_LOAD_WATCH: watch,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      processes.push(check);
      let refusal = '';
      check.stderr.on('data', (chunk: Buffer) => (refusal += chunk.toString()));
      const closed = new Promise((resolveClosed) => check.once('close', resolveClosed));
      expect(await Promise.race([closed, printed(check, '[heavy-slot] ')])).toBe(1);
      expect(refusal).toContain('its `Check` runs it');
    }
  });

  // werk-flow/werkflow-app#1473: two lints of a few files ran beside a Next build and stalled the PC.
  test('bun run lint of one file waits for the slot of a heavy command where the machine has no room for both', async () => {
    const directory = slotDirectory();
    await held(directory, 0, owner().pid);
    const watch = join(directory, 'watch.py');
    const room = { available: 4.9 * GIB, floor: 0.96 * GIB, blocked: null, alerted: false, watching: true };
    // The load line is out of reach, so memory alone decides on any machine that runs this test.
    writeFileSync(watch, `CLEAR_LOAD_PER_CORE = 1000000\nprint(${JSON.stringify(JSON.stringify(room))})\n`);
    // With --version a lint that does not wait ends at once instead of loading the whole program.
    const lint = spawn(
      process.execPath,
      ['scripts/lint.ts', '--version', 'lib/testing/runner/error-code.ts'],
      {
        cwd: resolve(import.meta.dir, '../../..'),
        env: {
          ...process.env,
          CI: '',
          [HEAVY_SLOT_VARIABLE]: '',
          WERKFLOW_HEAVY_SLOT_DIR: directory,
          WERKFLOW_LOAD_WATCH: watch,
        },
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    );
    processes.push(lint);
    const ended = exited(lint).then((code) => `the lint ended with ${code} and did not wait`);
    expect(await Promise.race([printed(lint, '[heavy-slot] '), ended])).toContain(' waits: ');
  });

  test.each(['dead', 'zombie'])(
    'a %s waiter does not block the next waiter and its ticket is removed',
    async (state) => {
      const directory = slotDirectory();
      const queue = join(directory, 'queue');
      await fillSlots(directory);
      const dead = slotScript(directory, `${pollOnInput} await acquireHeavySlot('doomed');`);
      await printed(dead, 'doomed waits');
      let fakeProcessTable = '';
      if (state === 'dead') {
        const ended = exited(dead);
        dead.kill('SIGKILL');
        await ended;
      } else {
        const bin = slotDirectory();
        writeFileSync(join(bin, 'ps'), `#!/bin/sh\nprintf '%s\\n' '${dead.pid} 1 0 Z+'\n`, { mode: 0o700 });
        fakeProcessTable = `process.env.PATH = ${JSON.stringify(bin)} + ':' + process.env.PATH;`;
      }
      expect(readdirSync(queue)).toHaveLength(1);
      await freeSlots();

      const next = slotScript(
        directory,
        `${fakeProcessTable} const slot = await acquireHeavySlot('next'); console.log('[heavy-slot] next acquired'); slot.release(); await slot.released;`,
      );
      const nextEnded = exited(next);
      expect(await printed(next, '[heavy-slot] next ')).toContain('next acquired');
      expect(await nextEnded).toBe(0);
      expect(readdirSync(queue)).toEqual([]);
    },
  );

  test('an aborted waiter removes its ticket while every slot is busy', async () => {
    const directory = slotDirectory();
    await fillSlots(directory);
    const waiting = slotScript(
      directory,
      "const stop = new AbortController(); process.on('SIGTERM', () => stop.abort(new Error('stopped'))); try { await acquireHeavySlot('abort test', stop.signal); } catch (error) { console.log(`aborted: ${error.message}`); process.exit(3); }",
    );
    await printed(waiting, 'abort test waits');
    expect(readdirSync(join(directory, 'queue'))).toHaveLength(1);
    const aborted = printed(waiting, 'aborted: stopped');
    waiting.kill('SIGTERM');
    expect(await exited(waiting)).toBe(3);
    expect(await aborted).toContain('aborted: stopped');
    expect(readdirSync(join(directory, 'queue'))).toEqual([]);
  });
}
