import { spawnSync } from 'node:child_process';
import { accessSync, constants, mkdtempSync, rmSync, statSync, statfsSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { imageMagickFailure, type ImageMagickFailure } from './imagemagick-failure';

// The only way the structure probe starts a process. It runs a binary from
// this exact list, found on PATH, without a shell; bytes go in and out
// through pipes. A tool's message can quote a file name or document text, so
// stderr is discarded; ImageMagick's is read only for the class of its error
// (imagemagick-failure.ts), and none of it is kept.

const PROBE_BINARIES = ['pdftotext', 'pdftoppm', 'convert', 'magick', 'tesseract'] as const;

type ProbeBinary = (typeof PROBE_BINARIES)[number];

type ImageMagickBinary = Extract<ProbeBinary, 'convert' | 'magick'>;

export type BinaryResult =
  | { ok: true; stdout: Buffer }
  | { ok: false; exitCode: number | null; failure?: ImageMagickFailure };

function isProbeBinary(name: string): name is ProbeBinary {
  return PROBE_BINARIES.some((binary) => binary === name);
}

const isImageMagick = (name: ProbeBinary): name is ImageMagickBinary =>
  name === 'convert' || name === 'magick';

function spawn(
  command: string,
  args: readonly string[],
  stdin: Uint8Array | undefined,
  folder?: { workingDirectory: string; temporary: string },
): BinaryResult {
  const result = spawnSync(command, args, {
    input: stdin ?? Buffer.alloc(0),
    stdio: ['pipe', 'pipe', folder === undefined ? 'ignore' : 'pipe'],
    maxBuffer: 512 * 1024 * 1024,
    shell: false,
    ...(folder === undefined
      ? {}
      : {
          cwd: folder.workingDirectory,
          env: { ...process.env, MAGICK_TEMPORARY_PATH: folder.temporary, TMPDIR: folder.temporary },
        }),
  });
  if (result.error === undefined && result.status === 0) return { ok: true, stdout: result.stdout };
  // A call that never ran, or overflowed its pipe, has no error of its own.
  if (folder === undefined || result.error !== undefined) return { ok: false, exitCode: result.status };
  return {
    ok: false,
    exitCode: result.status,
    failure: imageMagickFailure(result.stderr.toString('utf8'), result.signal),
  };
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

/** Runs ImageMagick in a fresh RAM folder, which is also its temporary folder unless `temporary` names another. */
function inRamFolder(
  executable: string,
  args: readonly string[],
  stdin?: Uint8Array,
  temporary?: string,
): BinaryResult {
  const folder = ramTemporaryFolder();
  if (folder === null) return { ok: false, exitCode: null };
  try {
    return spawn(executable, args, stdin, { workingDirectory: folder, temporary: temporary ?? folder });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// A policy.xml `temporary-path` beats MAGICK_TEMPORARY_PATH. So before its
// first call each ImageMagick executable proves it keeps the copy in the
// folder it is given: a blank image read from a pipe works in a RAM folder,
// and fails in another RAM folder whose temporary folder is /proc, which
// takes no new file, not even from root. Both runs start in the same kind of
// folder, so a configuration path relative to it resolves alike.
const keepsCopiesInFolder = new Map<string, boolean>();

function provenImageMagick(name: ImageMagickBinary): string | null {
  const executable = findOnPath(name);
  if (executable === null) return null;
  let proven = keepsCopiesInFolder.get(executable);
  if (proven === undefined) {
    const blank = inRamFolder(executable, ['-size', '8x8', 'xc:white', 'png:-']);
    const kept = blank.ok && inRamFolder(executable, ['png:-', 'png:-'], blank.stdout).ok;
    // Only ImageMagick's own refusal counts: a folder that could not be made,
    // or a child that never ran or was killed, has no exit code.
    const refused = kept ? inRamFolder(executable, ['png:-', 'png:-'], blank.stdout, '/proc') : null;
    proven = refused !== null && !refused.ok && refused.exitCode !== null;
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

function isExecutableFile(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** The listed binary's absolute path from PATH, so a relative PATH entry still finds it from another working directory. */
function findOnPath(name: ProbeBinary): string | null {
  for (const folder of (process.env.PATH ?? '').split(delimiter)) {
    if (folder === '') continue;
    const candidate = resolve(folder, name);
    if (isExecutableFile(candidate)) return candidate;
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
