import { createHash } from 'node:crypto';

// A fresh Boat machine runs this file's text with `bun -e` before it has a checkout (start-check.ts),
// so it imports nothing but Node's modules.

/** Hashes 64 MiB on one core, the same work on every machine, and answers its milliseconds. */
export function probe(): number {
  const block = Buffer.alloc(1024 * 1024);
  const hash = createHash('sha256');
  const started = performance.now();
  for (let index = 0; index < 64; index++) hash.update(block);
  hash.digest();
  return Math.round(performance.now() - started);
}
