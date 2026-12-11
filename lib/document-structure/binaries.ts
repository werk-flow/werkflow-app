import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statfsSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

// The only way the structure probe starts a process. It runs a binary from
// this exact list, found on PATH, without a shell; bytes go in and out
// through pipes. Its stderr is discarded: a tool's message can quote a file
// name or document text.

const PROBE_BINARIES = ['pdftotext', 'pdftoppm', 'convert', 'magick', 'tesseract'] as const;

type ProbeBinary = (typeof PROBE_BINARIES)[number];

type ImageMagickBinary = Extract<ProbeBinary, 'convert' | 'magick'>;

export type BinaryResult = { ok: true; stdout: Buffer } | { ok: false; exitCode: number | null };

function isProbeBinary(name: string): name is ProbeBinary {
  return PROBE_BINARIES.some((binary) => binary === name);
}

const isImageMagick = (name: ProbeBinary): name is ImageMagickBinary =>
  name === 'convert' || name === 'magick';

function spawn(
  command: string,
  args: readonly string[],
  stdin: Uint8Array | undefined,
  folder?: string,
): BinaryResult {
  const result = spawnSync(command, args, {
    input: stdin ?? Buffer.alloc(0),
    stdio: ['pipe', 'pipe', 'ignore'],
    maxBuffer: 512 * 1024 * 1024,
    shell: false,
    ...(folder === undefined
      ? {}
      : { cwd: folder, env: { ...process.env, MAGICK_TEMPORARY_PATH: folder, TMPDIR: folder } }),
  });
  if (result.error !== undefined || result.status !== 0) return { ok: false, exitCode: result.status };
  return { ok: true, stdout: result.stdout };
}

// ImageMagick copies every image it reads from a pipe to a temporary file,
// whatever its limits, and leaves it in its working directory when the
// temporary folder it is given does not exist. So each ImageMagick call gets
// a fresh private folder on the RAM-backed /dev/shm as both, removed after
// the call. Without a tmpfs /dev/shm the call fails, never writes to disk.
const RAM_ROOT = '/dev/shm';
const TMPFS_MAGIC = 0x01021994;

/** A fresh folder only this user can open, on /dev/shm; null when /dev/shm is missing or not a tmpfs. */
function ramTemporaryFolder(): string | null {
  try {
    if (statfsSync(RAM_ROOT).type !== TMPFS_MAGIC) return null;
    return mkdtempSync(join(RAM_ROOT, 'werkflow-probe-'));
  } catch {
    return null;
  }
}

function inRamFolder(executable: string, args: readonly string[], stdin?: Uint8Array): BinaryResult {
  const folder = ramTemporaryFolder();
  if (folder === null) return { ok: false, exitCode: null };
  try {
    return spawn(executable, args, stdin, folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// A policy.xml `temporary-path` beats MAGICK_TEMPORARY_PATH. So before its
// first call each ImageMagick executable proves it keeps the copy in the
// folder it is given: a blank image read from a pipe works in a RAM folder
// and fails in /proc, which takes no new file, not even from root.
const keepsCopiesInFolder = new Map<string, boolean>();

function provenImageMagick(name: ImageMagickBinary): string | null {
  const executable = findOnPath(name);
  if (executable === null) return null;
  let proven = keepsCopiesInFolder.get(executable);
  if (proven === undefined) {
    const blank = inRamFolder(executable, ['-size', '8x8', 'xc:white', 'png:-']);
    proven =
      blank.ok &&
      inRamFolder(executable, ['png:-', 'png:-'], blank.stdout).ok &&
      !spawn(executable, ['png:-', 'png:-'], blank.stdout, '/proc').ok;
    keepsCopiesInFolder.set(executable, proven);
  }
  return proven ? executable : null;
}

/** True when this machine's ImageMagick keeps its temporary copies in a RAM folder. */
export function imageMagickKeepsCopiesInRam(): boolean {
  return provenImageMagick(imageMagick()) !== null;
}

/** Runs one listed binary. Any other name, a path included, throws before anything starts. */
export function runBinary(name: string, args: readonly string[], stdin?: Uint8Array): BinaryResult {
  if (!isProbeBinary(name)) throw new Error('structure probe: binary not on the allow-list');
  if (!isImageMagick(name)) return spawn(name, args, stdin);
  const executable = provenImageMagick(name);
  return executable === null ? { ok: false, exitCode: null } : inRamFolder(executable, args, stdin);
}

/** The listed binary's absolute path from PATH, so a relative PATH entry still finds it from another working directory. */
function findOnPath(name: ProbeBinary): string | null {
  for (const folder of (process.env.PATH ?? '').split(delimiter)) {
    if (folder === '') continue;
    const candidate = resolve(folder, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** True when the listed binary is on PATH. */
export function hasBinary(name: ProbeBinary): boolean {
  return findOnPath(name) !== null;
}

/** ImageMagick 7 names its command `magick`; version 6 names it `convert`. */
export function imageMagick(): 'magick' | 'convert' {
  return hasBinary('magick') ? 'magick' : 'convert';
}
