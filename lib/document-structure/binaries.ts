import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

// The only way the structure probe starts a process. It runs a binary from
// this exact list, found on PATH, without a shell; bytes go in and out
// through pipes. Its stderr is discarded: a tool's message can quote a file
// name or document text.

export const PROBE_BINARIES = ['pdftotext', 'pdftoppm', 'convert', 'magick', 'tesseract'] as const;

export type ProbeBinary = (typeof PROBE_BINARIES)[number];

export type BinaryResult = { ok: true; stdout: Buffer } | { ok: false; exitCode: number | null };

function isProbeBinary(name: string): name is ProbeBinary {
  return PROBE_BINARIES.some((binary) => binary === name);
}

/** Runs one listed binary. Any other name, a path included, throws before anything starts. */
export function runBinary(name: string, args: readonly string[], stdin?: Uint8Array): BinaryResult {
  if (!isProbeBinary(name)) throw new Error('structure probe: binary not on the allow-list');
  const result = spawnSync(name, args, {
    input: stdin ?? Buffer.alloc(0),
    stdio: ['pipe', 'pipe', 'ignore'],
    maxBuffer: 512 * 1024 * 1024,
    shell: false,
  });
  if (result.error !== undefined || result.status !== 0) return { ok: false, exitCode: result.status };
  return { ok: true, stdout: result.stdout };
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
