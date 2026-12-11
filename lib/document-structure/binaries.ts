import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statfsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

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
  name: ProbeBinary,
  args: readonly string[],
  stdin: Uint8Array | undefined,
  folder?: string,
): BinaryResult {
  const result = spawnSync(name, args, {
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
// whatever its limits, and falls back to its working directory when the
// temporary folder it is given does not exist. So each ImageMagick call gets
// a fresh private folder on the RAM-backed /dev/shm as both, removed after
// the call. Without a RAM-backed /dev/shm the call fails, never writes to disk.
const RAM_ROOT = '/dev/shm';
const TMPFS_MAGIC = 0x01021994;

/** A fresh folder only this user can open, on /dev/shm; null when /dev/shm is missing, full or not a tmpfs. */
function ramTemporaryFolder(): string | null {
  try {
    if (statfsSync(RAM_ROOT).type !== TMPFS_MAGIC) return null;
    return mkdtempSync(join(RAM_ROOT, 'werkflow-probe-'));
  } catch {
    return null;
  }
}

/** True when ImageMagick calls can get their RAM-backed temporary folder. */
export function hasRamTemporaryFolder(): boolean {
  const folder = ramTemporaryFolder();
  if (folder === null) return false;
  rmSync(folder, { recursive: true, force: true });
  return true;
}

/**
 * Runs ImageMagick with `folder` as its temporary folder and working
 * directory. The self-test hands it a folder nobody can write in, to prove
 * ImageMagick writes nowhere else.
 */
export function runImageMagickIn(
  folder: string,
  name: ImageMagickBinary,
  args: readonly string[],
  stdin?: Uint8Array,
): BinaryResult {
  return spawn(name, args, stdin, folder);
}

/** Runs one listed binary. Any other name, a path included, throws before anything starts. */
export function runBinary(name: string, args: readonly string[], stdin?: Uint8Array): BinaryResult {
  if (!isProbeBinary(name)) throw new Error('structure probe: binary not on the allow-list');
  if (!isImageMagick(name)) return spawn(name, args, stdin);
  const folder = ramTemporaryFolder();
  if (folder === null) return { ok: false, exitCode: null };
  try {
    return runImageMagickIn(folder, name, args, stdin);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** True when the listed binary is on PATH. */
export function hasBinary(name: ProbeBinary): boolean {
  return (process.env.PATH ?? '')
    .split(delimiter)
    .some((folder) => folder !== '' && existsSync(join(folder, name)));
}

/** ImageMagick 7 names its command `magick`; version 6 names it `convert`. */
export function imageMagick(): 'magick' | 'convert' {
  return hasBinary('magick') ? 'magick' : 'convert';
}
