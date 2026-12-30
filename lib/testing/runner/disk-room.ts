import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statfsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Admission } from './machine-room';

// Setup runs before dependencies exist. Use only built-ins and the workstation's flock.
const GIB = 1024 ** 3;
// On Linux node_modules occupied 1.56 GiB. Allow 2 GiB each for it and a cold
// cache, even on a warm start: cache entries may be missing or on another volume.
// Local .next trees reached 0.79 GiB. Allow two trees for a cold rebuild beside
// retained output. A slot can launch a nested build, so it reserves once at entry.
const COST = { setup: 4 * GIB, heavy: 2 * GIB };
export const INSTALL_LOCK = 'disk-setup';
export const SLOT_TAKEN = 197;

function diskFloor(script: string): number | undefined {
  // As for CLEAR_LOAD_PER_CORE, the watch owns both floors. Never substitute
  // a local default when a monitored workstation changes its watch.
  const source = readFileSync(script, 'utf8');
  if (!/^GB = 1024 \*\* 3\s*(?:#.*)?$/m.test(source)) return undefined;
  const line =
    process.platform === 'darwin'
      ? /^DISK_MAC = (\d+) \* GB\s*(?:#.*)?$/m
      : /^DISK_LINUX = (\d+) \* GB\s*(?:#.*)?$/m;
  const floor = Number(line.exec(source)?.[1]) * GIB;
  return Number.isSafeInteger(floor) && floor > 0 ? floor : undefined;
}

function reservedBytes(directory: string, own: string | undefined): number {
  let total = 0;
  if (!existsSync(directory)) return total;
  for (const file of readdirSync(directory)) {
    if (file === own || (file !== INSTALL_LOCK && !/^slot-\d+$/.test(file))) continue;
    const probe = spawnSync('flock', [
      '--nonblock',
      '--conflict-exit-code',
      String(SLOT_TAKEN),
      join(directory, file),
      'true',
    ]);
    if (probe.status === SLOT_TAKEN) total += file === INSTALL_LOCK ? COST.setup : COST.heavy;
    else if (probe.status !== 0) throw new Error('Cannot read the disk reservations.');
  }
  return total;
}

/**
 * Publish before measuring: the caller holds its own lock until its writes
 * end. Of two simultaneous claimants the later one must see the earlier one
 * or its completed writes. Sample free space LAST, after probing the locks,
 * so a writer that released during the scan cannot disappear from both.
 * Keep counting the full allowance until release, even during teardown.
 * The room display holds no lock and never grants a reservation.
 */
export function diskAdmission(
  verdict: Admission,
  start: keyof typeof COST,
  script: string,
  directory: string,
  own?: string,
): Admission {
  if (!verdict.admitted || verdict.unwatched) return verdict;
  const refuse = (reason: string): Admission => ({
    admitted: false,
    measured: false,
    unwatched: false,
    reason,
  });
  try {
    const floor = diskFloor(script);
    if (!floor)
      return refuse('The load watch names no usable disk floor. Check its DISK_MAC and DISK_LINUX settings.');
    const reserved = reservedBytes(directory, own);
    const { bavail, bsize } = statfsSync(homedir());
    const free = bavail * bsize;
    if (!Number.isSafeInteger(free) || free < 0) return refuse('Cannot measure free disk space.');
    const detail = `Home disk: ${(free / GIB).toFixed(2)} GiB free, ${reserved / GIB} reserved, ${COST[start] / GIB} needed above the ${floor / GIB} GiB floor.`;
    return free - reserved >= floor + COST[start]
      ? { ...verdict, reason: verdict.reason + ' ' + detail }
      : refuse(detail);
  } catch {
    return refuse('Cannot measure free disk space or read its reservations. Check the load watch and flock.');
  }
}
