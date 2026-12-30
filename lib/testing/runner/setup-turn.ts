import { join } from 'node:path';
import { hasFlock, tryFlock, type HeldLock } from './heavy-slot';
import { heavySlotDirectory, heavySlotGroups, measuredAdmission, type Admission } from './machine-room';
import { INSTALL_LOCK } from './disk-room';
import { runSessionCommand, withTestSession } from '../local-stack/test-session';
import { HEAVY_SLOT_VARIABLE } from './unit-run-weight';

// A new worktree's setup (scripts/setup-worktree.ts) is the one start every
// thread makes, also a thread the owner starts in T3 Code, which no hook sees.
// So it waits here before its install: for the machine's one setup turn, and
// for the room a setup costs (machine-room.ts). A machine that takes no start
// keeps a new thread from adding to its overload, because every agent waits
// for `.t3/setup-done` before it runs anything.
//
// Only Node built-ins, here and in what this imports: the setup script runs
// before the install.

const POLL_MILLISECONDS = 30_000;
const REPEAT_MILLISECONDS = 5 * 60_000;

type SetupTurn = Pick<HeldLock, 'release'>;
type SetupAdmission = Admission & { readonly disk?: HeldLock | null };

/**
 * Takes the machine's one setup turn for the process `pid`, or resolves null
 * while another setup holds it. The turn is the kernel lock of the heavy slots
 * (heavy-slot.ts), which a killed setup frees by itself. A machine without
 * `flock` has no turns: every setup gets one.
 */
export function claimSetupTurn(
  directory: string,
  pid: number,
  flockAvailable: () => boolean = hasFlock,
): Promise<SetupTurn | null> {
  if (!flockAvailable()) return Promise.resolve({ release: () => undefined });
  return tryFlock(join(directory, 'setup-turn'), pid);
}

/**
 * Waits until this setup holds the machine's setup turn and the machine admits
 * a setup, and resolves with the verdict and the turn to release after the
 * install. While it waits it calls `announce` with the reason and the moment
 * the wait began: at once, again every five minutes, and when it gets the turn
 * and then waits for room. It calls it with undefined once the wait is over. It keeps the turn while it waits for room, so setups
 * install in the order they asked.
 */
export async function waitForSetupTurn(wait: {
  readonly claim: () => Promise<SetupTurn | null>;
  readonly admission: () => SetupAdmission | Promise<SetupAdmission>;
  readonly announce: (waiting: { readonly reason: string; readonly since: number } | undefined) => void;
  readonly sleep?: (milliseconds: number) => Promise<void>;
  readonly now?: () => number;
}): Promise<{ readonly verdict: SetupAdmission; readonly turn: SetupTurn }> {
  const sleep = wait.sleep ?? ((milliseconds) => new Promise((resume) => setTimeout(resume, milliseconds)));
  const now = wait.now ?? Date.now;
  const since = now();
  let announcedAt: number | undefined;
  let announcedWithTurn = false;
  let turn: SetupTurn | null = null;
  for (;;) {
    turn ??= await wait.claim();
    const verdict = turn ? await wait.admission() : undefined;
    if (turn && verdict?.admitted) {
      if (announcedAt !== undefined) wait.announce(undefined);
      return { verdict, turn };
    }
    const due = announcedAt === undefined || now() - announcedAt >= REPEAT_MILLISECONDS;
    if (due || announcedWithTurn !== (turn !== null)) {
      announcedAt = now();
      announcedWithTurn = turn !== null;
      wait.announce({
        since,
        reason:
          verdict?.reason ??
          "Another worktree's setup has this machine's one setup turn. This one installs after it.",
      });
    }
    await sleep(POLL_MILLISECONDS);
  }
}

/** Worktrees and scratch installs share the turn. Only an install about to
 * start holds disk, so a setup waiting for memory never ties up a build. */
export async function installWithRoom(
  cwd: string,
  announce: Parameters<typeof waitForSetupTurn>[0]['announce'],
  output?: (chunk: Buffer) => void,
  args: readonly string[] = ['install', '--frozen-lockfile'],
): Promise<number> {
  const directory = heavySlotDirectory(process.env);
  const flock = hasFlock();
  const { verdict, turn } = await waitForSetupTurn({
    claim: () => claimSetupTurn(directory, process.pid, () => flock),
    announce,
    admission: async () => {
      const disk = flock
        ? await tryFlock(join(directory, INSTALL_LOCK), process.pid, heavySlotGroups(directory, INSTALL_LOCK))
        : null;
      if (flock && !disk)
        return {
          admitted: false,
          measured: false,
          unwatched: false,
          reason: 'Another install still holds its disk reservation.',
        };
      const result = measuredAdmission('setup', process.env, 1, INSTALL_LOCK);
      if (!result.admitted) disk?.release();
      if (!flock && !result.unwatched) throw new Error('Install flock to reserve disk space before setup.');
      return { ...result, disk };
    },
  });
  if (!verdict.measured) process.stdout.write(`[setup] ${verdict.reason}\n`);
  const env = { ...process.env };
  // Use the slot holder's existing orphan teardown, without telling the child it owns a heavy slot.
  if (flock) process.env[HEAVY_SLOT_VARIABLE] = INSTALL_LOCK;
  try {
    return await withTestSession((signal) =>
      runSessionCommand([process.execPath, ...args], {
        cwd,
        env,
        signal,
        processGroup: 'record-group',
        onStdout: (chunk) => {
          process.stdout.write(chunk);
          output?.(chunk);
        },
        onStderr: (chunk) => {
          process.stderr.write(chunk);
          output?.(chunk);
        },
      }),
    );
  } finally {
    if (env[HEAVY_SLOT_VARIABLE] === undefined) delete process.env[HEAVY_SLOT_VARIABLE];
    else process.env[HEAVY_SLOT_VARIABLE] = env[HEAVY_SLOT_VARIABLE];
    verdict.disk?.release();
    turn.release();
    await verdict.disk?.released;
  }
}
