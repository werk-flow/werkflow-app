import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import {
  HEAVY_START_SPACING,
  hasFlock,
  heavySlotCount,
  heavySlotSkip,
  offeredHeavySlots,
  runInHeavySlot,
  startedTogether,
  tryFlock,
  tryHeavySlot,
} from './heavy-slot';
import {
  heavyStarts,
  runningHeavyCommands,
  UNIT_PHASE_COST,
  type HeavyCommand,
  type RoomReading,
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

const pcRoom = (available: number, blocked: string | null = null) => ({
  room: {
    available: available * GIB,
    floor: 1.56 * GIB,
    blocked,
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
  const vm = withAvailable(22.8);
  const count = heavySlotCount(VM_MEMORY, pcRoom(8));
  // The running command is old enough: the reading shows it, so the room admits a further one.
  expect(offeredHeavySlots(vm, wholeCommands(3 * GIB), count, 10 * 60_000).slots).toEqual([0, 1, 2]);
  // A third one never fits beside them: 22.8 available less the 15 GiB they still reserve.
  expect(offeredHeavySlots(vm, wholeCommands(3 * GIB, 0), count, HEAVY_START_SPACING)).toMatchObject({
    slots: [],
    admitted: false,
  });
  // Each waiter that measures after a further one took its slot waits until that one shows, even
  // where the memory would hold it.
  const roomy = withAvailable(31);
  const spaced = offeredHeavySlots(roomy, wholeCommands(3 * GIB, 0), 3, 4_000);
  expect(spaced).toMatchObject({ slots: [], admitted: false, measured: false, unwatched: false });
  expect(spaced.reason).toBe(
    "A heavy command started 4 s ago, and the machine's load and memory do not show it yet; a further one waits until it is 2 minutes old.",
  );
  expect(offeredHeavySlots(roomy, wholeCommands(3 * GIB, 0), 3, HEAVY_START_SPACING).slots).toHaveLength(3);
  // The only heavy command never waits for a start that no longer runs.
  expect(offeredHeavySlots(vm, [], count, 4_000).slots).toHaveLength(count);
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
  // Two that took their slots at the same moment both give them back and measure again.
  const tie = new Map([
    [1, at],
    [2, at],
  ]);
  expect([1, 2].map((slot) => startedTogether(tie, slot))).toEqual([true, true]);
  expect(
    startedTogether(
      new Map([
        [0, at - HEAVY_START_SPACING],
        [1, at],
      ]),
      1,
    ),
  ).toBe(false);
  expect(
    startedTogether(
      new Map([
        [1, at],
        [2, at + HEAVY_START_SPACING],
      ]),
      1,
    ),
  ).toBe(false);
  // A recheck that cannot see its own slot, as when `ps` fails, keeps nothing.
  expect(startedTogether(starts, 5)).toBe(true);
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

/** A fresh process's exit code and stderr. */
async function finished(child: ChildProcess): Promise<{ code: number | null; errors: string }> {
  let errors = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    errors += chunk.toString();
  });
  return { code: await exited(child), errors };
}

// The slots are util-linux flock locks; a machine without flock runs no heavy command, as the test above proves.
if (hasFlock()) {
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

  test('a slot frees on release and when its owner is killed', async () => {
    const directory = slotDirectory();
    const released = await held(directory, 0, process.pid);
    const killedOwner = owner();
    const orphaned = await held(directory, 1, killedOwner.pid);
    // While held, the slot file names its owner, so the room can count what that command still reserves.
    expect(readFileSync(join(directory, 'slot-0'), 'utf8')).toBe(`${process.pid}\n`);
    expect(readFileSync(join(directory, 'slot-1'), 'utf8')).toBe(`${killedOwner.pid}\n`);
    released.release();
    expect(readFileSync(join(directory, 'slot-0'), 'utf8')).toBe('');
    killedOwner.child.kill('SIGKILL');
    await Promise.all([released.released, orphaned.released]);
    expect((await held(directory, 0, process.pid)).slot).toBe(0);
    expect((await held(directory, 1, process.pid)).slot).toBe(1);
  });

  // A heavy script keeps its own exit code and signal handlers: the slot never reruns or wraps it.
  test('a script in a slot keeps its exit code, also 197, and runs its own SIGTERM cleanup', async () => {
    const directory = slotDirectory();
    expect(
      await exited(slotScript(directory, "await acquireHeavySlot('exit test'); process.exit(197);")),
    ).toBe(197);

    const cancelled = slotScript(
      directory,
      "await acquireHeavySlot('signal test'); process.on('SIGTERM', () => { console.log('cleaned'); process.exit(0); }); console.log('ready'); setInterval(() => {}, 1000);",
    );
    const ready = printed(cancelled, 'ready');
    await ready;
    const cleaned = printed(cancelled, 'cleaned');
    cancelled.kill('SIGTERM');
    expect(await exited(cancelled)).toBe(0);
    expect(await cleaned).toContain('cleaned');
  });

  /** Holds as many slots as this machine has without the load watch, from the slot `first` on. */
  async function fillSlots(directory: string, first = 0): Promise<void> {
    const count = heavySlotCount(totalmem(), UNWATCHED);
    for (let slot = first; slot < first + count; slot += 1) await held(directory, slot, owner().pid);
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

  // The watched VM has a slot more than the unwatched one, so a stopped watch can leave the lowest slot free.
  test('a command waits while its machine is full, although slot 0 is free', async () => {
    const directory = slotDirectory();
    await fillSlots(directory, 1);
    const waiting = slotScript(directory, "await acquireHeavySlot('extra');");
    expect(await printed(waiting, 'extra ')).toContain('extra waits: every heavy slot');
    // Without ps nothing counts the running commands either, as when an overload stops both.
    const bin = slotDirectory();
    writeFileSync(join(bin, 'ps'), "#!/bin/sh\necho '1 0 12400 Ss'\nexit 1\n", { mode: 0o700 });
    waiting.kill('SIGKILL');
    await exited(waiting);
    const uncounted = slotScript(
      directory,
      `process.env.PATH = ${JSON.stringify(bin)} + ':' + process.env.PATH; await acquireHeavySlot('uncounted');`,
    );
    expect(await printed(uncounted, 'uncounted waits: ps')).not.toContain('took');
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

  test('a stale slot file that names the waiter itself does not block it', async () => {
    const directory = slotDirectory();
    const count = heavySlotCount(totalmem(), UNWATCHED);
    const body = `const { writeFileSync } = await import('node:fs');
      for (let slot = 0; slot < ${count}; slot += 1) writeFileSync(${JSON.stringify(directory)} + '/slot-' + slot, process.pid + '\\n');
      const slot = await acquireHeavySlot('reused'); console.log('reused acquired'); slot.release(); await slot.released;`;
    const reused = slotScript(directory, body);
    expect(await printed(reused, 'reused ')).toContain('reused acquired');
    expect(await exited(reused)).toBe(0);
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

  test('a waiter can abort while ticket registration is locked', async () => {
    const directory = slotDirectory();
    const registration = join(directory, 'queue-register');
    const lock = await tryFlock(registration, process.pid);
    if (!lock) throw new Error('Registration lock was already held.');
    try {
      const waiting = slotScript(
        directory,
        `const stop = new AbortController();
        process.on('SIGTERM', () => stop.abort(new Error('stopped during registration')));
        console.log('registering');
        try { await acquireHeavySlot('registration test', stop.signal); }
        catch (error) { console.log(error.message); process.exit(3); }`,
      );
      const ended = exited(waiting);
      await printed(waiting, 'registering');
      const aborted = printed(waiting, 'stopped during registration');
      waiting.kill('SIGTERM');
      expect(await ended, await aborted).toBe(3);
      expect(readdirSync(join(directory, 'queue'))).toEqual([]);
      const second = await tryFlock(registration, process.pid);
      second?.release();
      expect(second).toBeNull();
    } finally {
      lock.release();
      await lock.released;
    }
  });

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
