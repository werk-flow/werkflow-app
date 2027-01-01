import { createRequire } from 'node:module';

// The PNG reader, writer and comparator that toHaveScreenshot uses, from the installed
// playwright-core. It ships no types for them, so each part is checked before use.

const load = createRequire(__filename);

function member(value: unknown, ...path: readonly string[]): unknown {
  let current = value;
  for (const key of path)
    current =
      (typeof current === 'object' && current !== null) || typeof current === 'function'
        ? Reflect.get(current, key)
        : undefined;
  return current;
}

/** A function of an untyped module; its result stays unknown until checked. */
function isCallable(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === 'function';
}

function playwrightPart(module: string, ...path: readonly string[]): (...args: unknown[]) => unknown {
  const part = member(load(module), ...path);
  if (!isCallable(part)) throw new Error(`${module} no longer has ${path.join('.')}`);
  return part;
}

/** The pixels of an image, four bytes each. */
export type Pixels = { width: number; height: number; data: Uint8Array };

export function readPng(file: Uint8Array): Pixels {
  const image = playwrightPart('playwright-core/lib/utilsBundle', 'PNG', 'sync', 'read')(file);
  const width = member(image, 'width');
  const height = member(image, 'height');
  const data = member(image, 'data');
  if (typeof width !== 'number' || typeof height !== 'number' || !(data instanceof Uint8Array))
    throw new Error('the PNG reader returned no pixels');
  return { width, height, data };
}

export function writePng(image: Pixels): Buffer {
  const file = playwrightPart('playwright-core/lib/utilsBundle', 'PNG', 'sync', 'write')(image);
  if (!Buffer.isBuffer(file)) throw new Error('the PNG writer returned no file');
  return file;
}

/**
 * The diff image of toHaveScreenshot's comparator, its differing pixels drawn in pure red, or
 * nothing when no pixel differs. A size mismatch fails toHaveScreenshot itself, before this runs.
 */
export function diffImage(actual: Buffer, reference: Buffer): Pixels | undefined {
  const compare = playwrightPart('playwright-core/lib/coreBundle', 'utils', 'getComparator')('image/png');
  if (!isCallable(compare)) throw new Error('playwright-core has no PNG comparator');
  // Equal bytes prove every window matches. Still decode once so a corrupt pair fails.
  if (actual.equals(reference)) {
    readPng(actual);
    return undefined;
  }
  const result = compare(actual, reference, { maxDiffPixels: 0 });
  if (result === null) return undefined;
  const diff = member(result, 'diff');
  if (!(diff instanceof Uint8Array)) throw new Error('the PNG comparator returned no diff image');
  return readPng(diff);
}
