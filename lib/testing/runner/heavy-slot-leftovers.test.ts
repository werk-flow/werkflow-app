// check:changed scans scripts/{build,run-unit-tests}.ts
import { afterEach, expect, test } from 'bun:test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isAlive } from '../notified-run';
import { groupExists } from '../local-stack/test-session';
import { workspaceTestLockPath } from './workspace-test-lock';
import { hasFlock, tryFlock } from './heavy-slot';
import {
  endAll,
  exited,
  held,
  owner,
  printed,
  processes,
  slotDirectory,
  slotScript,
} from '../fixtures/heavy-slot-processes';
import { BROAD_CONVENTION_FILES, HEAVY_SLOT_VARIABLE } from './unit-run-weight';

// What a killed command leaves running ends before its heavy slot frees.

afterEach(endAll);

// The slots are flock locks; a machine without flock runs no heavy command (heavy-slot.test.ts).
if (hasFlock()) {
  /** A fresh process that runs `command` as `scripts/heavy.ts` does, in slot 0. */
  const heavyRun = (directory: string, command: readonly string[]): ChildProcess =>
    slotScript(
      directory,
      `const { runInHeavySlot } = await import(${JSON.stringify(resolve(import.meta.dir, 'heavy-slot.ts'))});
      process.exit(await runInHeavySlot([${JSON.stringify(command)}]));`,
    );

  /**
   * Waits in a command until the slot holds its record, which its gate writes just after the start.
   * The slot cannot end a command it has no record of, so a test kills nothing before that. Without a
   * record the command ends with the test's slot folder.
   */
  const RECORDED = `until [ -s "$WERKFLOW_HEAVY_SLOT_DIR/groups-0/$$" ]; do [ -d "$WERKFLOW_HEAVY_SLOT_DIR" ] || exit; sleep 0.1; done`;

  /** The group of the command that prints "command <pid>". */
  async function commandOf(run: ChildProcess): Promise<number> {
    const command = Number(/command (\d+)/.exec(await printed(run, 'command '))?.[1]);
    expect(groupExists(command)).toBe(true);
    return command;
  }
  async function waitForFreeSlot(directory: string): Promise<void> {
    const next = spawn('flock', [join(directory, 'slot-0'), 'true'], { stdio: 'ignore' });
    processes.push(next);
    expect(await exited(next)).toBe(0);
  }
  /** Whether the command still runs once the slot is free again. */
  async function outlivesSlot(directory: string, command: number): Promise<boolean> {
    await waitForFreeSlot(directory);
    const outlived = groupExists(command);
    if (outlived) process.kill(-command, 'SIGKILL');
    return outlived;
  }

  // Run each launcher in a disposable tree. A planted test and a stand-in Next process
  // both hold a socket open so only a signal ends them.
  test.each([
    ['run-unit-tests', 'during'],
    ['build', 'during'],
    ['run-unit-tests', 'after'],
    ['build', 'after'],
  ] as const)(
    'after SIGKILL on %s alone %s registration its command ends before the slot frees',
    async (launcher, when) => {
      const directory = slotDirectory();
      const probe = `require('node:net').createServer().listen(0, '127.0.0.1', () => console.info('ready ' + process.pid + ' now'));`;
      const script = `scripts/${launcher}.ts`;
      mkdirSync(join(directory, 'scripts'));
      copyFileSync(script, join(directory, script));
      if (launcher === 'run-unit-tests') {
        for (const folder of ['lib/conventions', 'packages', 'apps/mobile/src'])
          mkdirSync(join(directory, folder), { recursive: true });
        symlinkSync(resolve('lib/testing'), join(directory, 'lib/testing'));
        symlinkSync(resolve('scripts/unit-test-timeout.ts'), join(directory, 'scripts/unit-test-timeout.ts'));
        for (let i = 0; i <= BROAD_CONVENTION_FILES; i++)
          writeFileSync(
            join(directory, `lib/conventions/${i}.test.ts`),
            probe + 'await new Promise(() => {});',
          );
      } else {
        mkdirSync(join(directory, 'node_modules/next/dist/bin'), { recursive: true });
        symlinkSync(resolve('lib'), join(directory, 'lib'));
        symlinkSync(resolve('scripts/check-stylesheet.ts'), join(directory, 'scripts/check-stylesheet.ts'));
        writeFileSync(join(directory, 'node_modules/next/dist/bin/next'), probe);
      }
      const run = slotScript(
        directory,
        `
        const { mock } = await import('bun:test');
        if ('${when}' === 'during') {
          const fs = await import('node:fs');
          const write = fs.writeFileSync;
          mock.module('node:fs', () => ({ ...fs, writeFileSync(path, ...args) {
            if (String(path).startsWith(process.env.WERKFLOW_HEAVY_SLOT_DIR + '/groups-0/')) {
              fs.writeSync(1, 'registering ' + String(path).split(/[-/]/).pop() + ' now');
              process.kill(process.pid, 'SIGKILL');
            }
            return write(path, ...args);
          }}));
        }
        mock.module('./lib/testing/runner/app-port', () => ({ workspacePorts: () => ({}), assertAppPortFree: () => {} }));
        process.env.TMPDIR = process.env.WERKFLOW_HEAVY_SLOT_DIR;
        process.argv = [process.execPath, '${script}'];
        await import(${JSON.stringify(join(directory, script))});`,
      );
      const output = await printed(run, ' now');
      const pid = Number(/(?:ready|registering) (\d+) now/.exec(output)?.[1]);
      try {
        expect(pid).toBeGreaterThan(0);
        if (output.includes('ready')) expect(isAlive(pid)).toBe(true);
        expect(readFileSync(join(directory, 'slot-0'), 'utf8').split('\n')[0]).toBe(String(run.pid));
        if (launcher === 'run-unit-tests' && when === 'after') {
          // A terminal sends Ctrl+C to the foreground process group.
          const groups = execFileSync('ps', ['-o', 'pgid=', '-p', `${run.pid},${pid}`], { encoding: 'utf8' })
            .trim()
            .split(/\s+/);
          expect(groups).toHaveLength(2);
          expect(groups[0]).toBe(groups[1]);
        }
        if (output.includes('ready')) run.kill('SIGKILL');
        await waitForFreeSlot(directory);
        expect(isAlive(pid)).toBe(false);
        expect(output).toContain(when === 'during' ? 'registering' : 'ready');
        expect(readFileSync(workspaceTestLockPath(directory), 'utf8')).toContain(`"processId":${run.pid}`);
      } finally {
        if (isAlive(pid)) process.kill(pid, 'SIGKILL');
      }
    },
  );

  // werk-flow/werkflow-app#1681: SIGKILL ended `scripts/heavy.ts` with the shell around it. Its tsc lived on
  // without a slot, and the next command started beside it.
  test('the command of a killed owner ends before its slot frees', async () => {
    const directory = slotDirectory();
    const cleaned = join(directory, 'cleaned');
    const killed = heavyRun(directory, [
      'sh',
      '-c',
      `trap ': > "$1"; exit' TERM; ${RECORDED}; echo "command $$"; while :; do sleep 1; done`,
      'command',
      cleaned,
    ]);
    const command = await commandOf(killed);
    killed.kill('SIGKILL');
    expect(await outlivesSlot(directory, command)).toBe(false);
    // SIGTERM came first: a `test:verify` deletes its Boat machine on it.
    expect(readFileSync(cleaned, 'utf8')).toBe('');
    expect(readdirSync(join(directory, 'groups-0'))).toEqual([]);
  });

  // A cancelled owner kills its command's group and releases the slot. A gate inside that group dies with it,
  // and the command that this gate started has a group of its own.
  test('the command of a nested gate ends before a cancelled owner frees the slot', async () => {
    const directory = slotDirectory();
    const session = JSON.stringify(resolve(import.meta.dir, '../local-stack/test-session.ts'));
    const cancelled = heavyRun(directory, [
      process.execPath,
      '-e',
      `const { runSessionCommand } = await import(${session});
      await runSessionCommand(['sh', '-c', ${JSON.stringify(`${RECORDED}; echo "command $$"; while :; do sleep 1; done`)}], { signal: new AbortController().signal });`,
    ]);
    const command = await commandOf(cancelled);
    cancelled.kill('SIGTERM');
    expect(await outlivesSlot(directory, command)).toBe(false);
  });

  test('what a killed launcher started ends before the slot frees', async () => {
    const directory = slotDirectory();
    const run = heavyRun(directory, [
      'sh',
      '-c',
      `${RECORDED}; sh -c 'while :; do sleep 1; done' & echo "command $$"; wait`,
    ]);
    const command = await commandOf(run);
    process.kill(command, 'SIGKILL');
    expect(await outlivesSlot(directory, command)).toBe(false);
  });

  test('a command whose record cannot be written keeps its exit code', async () => {
    const directory = slotDirectory();
    writeFileSync(join(directory, 'groups-0'), '');
    const session = JSON.stringify(resolve(import.meta.dir, '../local-stack/test-session.ts'));
    const run = slotScript(
      directory,
      `process.env.${HEAVY_SLOT_VARIABLE} = '0';
      const { runSessionCommand } = await import(${session});
      process.exit(await runSessionCommand(['sh', '-c', 'exit 7'], { signal: new AbortController().signal }));`,
    );
    expect(await exited(run)).toBe(7);
  });

  test('a holder that cannot clear the old records takes no lock', async () => {
    const directory = slotDirectory();
    const groups = join(directory, 'groups-0');
    mkdirSync(groups);
    // rm refuses a path that ends in a dot.
    const lock = tryFlock(join(directory, 'slot-0'), process.pid, `${groups}/.`);
    await expect(lock).rejects.toThrow('before it held the lock');
  });

  test('a release never ends the command of a gate that still runs', async () => {
    const directory = slotDirectory();
    const slot = await held(directory, 0, process.pid);
    const running = spawn('cat', [], { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
    processes.push(running);
    const ended = exited(running);
    mkdirSync(join(directory, 'groups-0'));
    writeFileSync(join(directory, 'groups-0', String(running.pid)), `${process.pid}\n`);
    slot.release();
    await slot.released;
    running.stdin.end();
    expect(await ended).toBe(0);
  });

  test('an ended command leaves no record, and a new owner of the slot never ends what an old record names', async () => {
    const directory = slotDirectory();
    expect(await exited(heavyRun(directory, ['true']))).toBe(0);
    const groups = join(directory, 'groups-0');
    expect(readdirSync(groups)).toEqual([]);
    // The launcher can exit while its holder still scans this folder for commands to end.
    await waitForFreeSlot(directory);
    // A record from before a restart: its id may be any process's by now.
    const bystander = spawn('cat', [], { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
    processes.push(bystander);
    const ended = exited(bystander);
    const { pid, child } = owner();
    child.kill('SIGKILL');
    await exited(child);
    writeFileSync(join(groups, String(bystander.pid)), `${pid}\n`);
    // The new owner dies as its holder takes the lock, before it could do anything itself.
    const slot = await tryFlock(join(directory, 'slot-0'), pid, groups);
    if (!slot) throw new Error('The new holder never acquired the slot with the stale record.');
    await slot.released;
    bystander.stdin.end();
    expect(await ended).toBe(0);
  });
}
