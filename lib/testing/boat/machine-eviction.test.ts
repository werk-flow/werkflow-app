// Rule test: at the shared machine limit, a run stops another workstation's kept machine only once
// that machine has waited over 3 minutes and the run took its idle mark; never a machine a run uses,
// never one of its own workstation's, never one kept without a mark (werk-flow/werkflow-planning#415).
import { expect, test } from 'bun:test';
import { existsSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from '../../zod';

import { boatClient } from './boat-api';
import { type BoatBudget } from './boat-budget';
import { MARK_IDLE, claimKeptMachine, evictIdleMachine, workstationLabel } from './machine-eviction';
import { temporaryDirectory } from '../temporary-directory';

/** A budget with room left: these tests start machines without asking werkflow-planning. */
const withinBudget: BoatBudget = () => ({ within: true, line: '$1.00 of the $20.00 Boat budget is spent.' });

const MINE = workstationLabel();
const OTHER = workstationLabel('other-workstation');

type Kept = {
  workstation?: string;
  state?: string;
  archiveAfter?: string;
  /** Seconds since its wipe ended, or undefined while a run uses it or for a machine kept before marks. */
  idleSeconds?: number;
};

/**
 * A Boat stand-in whose machines run each command for real in bash, against a folder of their own
 * in place of /var/lib/werkflow-pristine and without sudo. Answers the files each machine holds.
 */
function fakeBoat(machines: Record<string, Kept>, refuseList = false) {
  const ran: string[] = [];
  const stopped: string[] = [];
  const folders = Object.fromEntries(
    Object.entries(machines).map(([id, machine]) => {
      const folder = temporaryDirectory('boat-pristine-');
      if (machine.idleSeconds !== undefined) {
        const mark = join(folder, 'idle');
        writeFileSync(mark, '');
        // `find -mmin` measures from the file system's clock, so the age counts from a file written now.
        const at = new Date(statSync(mark).mtimeMs - machine.idleSeconds * 1_000);
        utimesSync(mark, at, at);
      }
      return [id, folder];
    }),
  );
  const client = boatClient('boat_secret', withinBudget, async (url, init) => {
    const { pathname } = new URL(url);
    const method = init?.method ?? 'GET';
    const id = /\/sandboxes\/(bx_\w+)/.exec(pathname)?.[1] ?? '';
    if (method === 'GET' && pathname.endsWith('/sandboxes'))
      return refuseList
        ? Response.json({ code: 'internal' }, { status: 500 })
        : Response.json({
            sandboxes: Object.entries(machines).map(([key, machine]) => ({
              id: key,
              access: 'owner',
              state: machine.state ?? 'idle',
              archiveAfter: machine.archiveAfter ?? null,
              labels: {
                purpose: 'werkflow-verify',
                ...(machine.workstation ? { workstation: machine.workstation } : {}),
              },
            })),
          });
    if (method === 'POST' && pathname.endsWith('/commands')) {
      const { command } = z.object({ command: z.string() }).parse(JSON.parse(String(init?.body)));
      const script = command
        .replaceAll('/var/lib/werkflow-pristine', folders[id] ?? '/nonexistent')
        .replaceAll('sudo ', '');
      ran.push(id);
      return Response.json({ exitCode: Bun.spawnSync(['bash', '-c', script]).exitCode, stdout: '' });
    }
    if (method === 'POST' && pathname.endsWith('/stop')) {
      stopped.push(id);
      return Response.json({});
    }
    throw new Error(`Unexpected ${method} ${pathname}`);
  });
  const evict = async (stop = signal) =>
    evictIdleMachine(client, await client.list({}), temporaryDirectory('boat-idle-'), stop, () => undefined);
  return { client, ran, evict, stopped };
}

const signal = new AbortController().signal;

test("only another workstation's machine idle over 3 minutes is taken, the one Boat stops soonest first", async () => {
  const boat = fakeBoat({
    bx_mine0001: { workstation: MINE, idleSeconds: 3_600 },
    bx_nolabel1: { idleSeconds: 3_600 },
    bx_running1: { workstation: OTHER },
    bx_recent01: { workstation: OTHER, idleSeconds: 170, archiveAfter: '2026-11-13T10:00:00Z' },
    bx_starting: { workstation: OTHER, idleSeconds: 3_600, state: 'provisioning' },
    bx_later001: { workstation: OTHER, idleSeconds: 900, archiveAfter: '2026-11-13T12:00:00Z' },
    bx_sooner01: { workstation: OTHER, idleSeconds: 700, archiveAfter: '2026-11-13T11:00:00Z' },
  });
  expect(await boat.evict()).toBe('bx_sooner01');
  expect(boat.stopped).toEqual(['bx_sooner01']);
  // Its own workstation's machines, unlabelled and unready ones are never asked; one is enough.
  expect(boat.ran).toEqual(['bx_recent01', 'bx_sooner01']);
});

test('a machine a run uses, or none waiting long enough, leaves the limit standing', async () => {
  const boat = fakeBoat({
    bx_running1: { workstation: OTHER },
    bx_recent01: { workstation: OTHER, idleSeconds: 179 },
  });
  expect(await boat.evict()).toBeUndefined();
  await expect(fakeBoat({}, true).evict()).rejects.toThrow('500');
});

test('an aborted run probes no machine of another workstation', async () => {
  const boat = fakeBoat({ bx_idle0001: { workstation: OTHER, idleSeconds: 3_600 } });
  const aborted = new AbortController();
  aborted.abort();
  await expect(boat.evict(aborted.signal)).rejects.toThrow();
  expect(boat.ran).toEqual([]);
});

test("a kept machine is its workstation's again only while no evicting run took its mark", async () => {
  const boat = fakeBoat({
    bx_kept0001: { workstation: OTHER, idleSeconds: 700 },
    bx_premark1: { workstation: OTHER },
  });
  expect(await boat.evict()).toBe('bx_kept0001');
  expect(boat.stopped).toEqual(['bx_kept0001']);
  // The owner's next run comes too late: the mark is gone, so it starts a new machine instead.
  expect(await claimKeptMachine(boat.client, 'bx_kept0001', signal)).toBe(false);
  // A machine kept before marks existed was never evicted, so its own workstation may take it.
  expect(await claimKeptMachine(boat.client, 'bx_premark1', signal)).toBe(true);
  // And a claimed machine is no longer idle for an evicting run.
  const claimed = fakeBoat({ bx_kept0002: { workstation: OTHER, idleSeconds: 700 } });
  expect(await claimKeptMachine(claimed.client, 'bx_kept0002', signal)).toBe(true);
  expect(await claimed.evict()).toBeUndefined();
});

test('the idle mark follows only a passed wipe, and the label names no host', () => {
  const folder = temporaryDirectory('boat-pristine-');
  const mark = (wipe: string) =>
    Bun.spawnSync([
      'bash',
      '-c',
      `${wipe}${MARK_IDLE.replaceAll('/var/lib/werkflow-pristine', folder).replaceAll('sudo ', '')}`,
    ]);
  const failed = mark('false');
  expect(failed.exitCode, failed.stderr.toString()).toBe(1);
  expect(existsSync(join(folder, 'idle'))).toBe(false);
  const passed = mark('true');
  expect(passed.exitCode, passed.stderr.toString()).toBe(0);
  expect(existsSync(join(folder, 'idle'))).toBe(true);
  expect(workstationLabel('Tamays-MacBook')).toMatch(/^[0-9a-f]{16}$/);
  expect(workstationLabel('Tamays-MacBook')).not.toBe(workstationLabel('werkflow-vm'));
});

test('a failed idle mark calls the wipe diagnostic writer and supports scripts without it', () => {
  const mark = (handler: string) =>
    Bun.spawnSync([
      'bash',
      '-c',
      `touch() { return 1; }\n${handler}\n${MARK_IDLE.replace('sudo touch', 'touch')}`,
    ]);
  const saved = mark('fail() { printf "%s\\n" "$1"; exit 1; }');
  expect(saved.exitCode, saved.stderr.toString() || saved.stdout.toString()).toBe(1);
  expect(saved.stdout.toString()).toBe('cannot mark the machine idle\n');

  const older = mark('true');
  expect(older.exitCode, older.stderr.toString()).toBe(1);
  expect(older.stderr.toString()).toBe('[boat] wipe failed: cannot mark the machine idle\n');
});
