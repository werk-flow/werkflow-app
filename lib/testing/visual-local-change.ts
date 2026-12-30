import { createRequire } from 'node:module';

// The window cap of the visual references (docs/technical/standards-audit.md, "Keep accepted
// screens as visual references"). The whole-image tolerance lets 0.2 % of a screenshot differ, 2,592
// pixels at 1440 × 900: enough for a redrawn tab row or a respaced page title to pass. A changed
// element puts its differing pixels close together, so no window of WINDOW × WINDOW pixels may hold
// more than MAX_WINDOW_PIXELS that differ. The windows overlap by half a window, so a change no wider
// than half a window lies whole inside one of them. Two Boat machines rendered all 344 references
// with identical differing pixels, so the cap leaves room only for a runner whose CPU anti-aliases
// differently, never for a changed glyph or line.
//
// A pixel differs by toHaveScreenshot's own measure: the comparator and PNG reader come from the
// installed playwright-core, which ships no types for them, so each is checked before use.

/** The side of a window, in CSS pixels. */
export const WINDOW = 32;
/** The most differing pixels one window may hold. */
export const MAX_WINDOW_PIXELS = 16;

const CELL = WINDOW / 2;
const load = createRequire(__filename);

/** A window by its top left corner, with its differing pixels. */
export type DensestWindow = { x: number; y: number; pixels: number };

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

/**
 * The diff image of toHaveScreenshot's comparator, its differing pixels drawn in pure red, or
 * nothing when no pixel differs. A size mismatch fails toHaveScreenshot itself, before this runs.
 */
function diffImage(actual: Buffer, reference: Buffer): { width: number; data: Uint8Array } | undefined {
  const compare = playwrightPart('playwright-core/lib/coreBundle', 'utils', 'getComparator')('image/png');
  if (!isCallable(compare)) throw new Error('playwright-core has no PNG comparator');
  // Equal bytes prove every window matches. Still decode once so a corrupt pair fails.
  const readPng = playwrightPart('playwright-core/lib/utilsBundle', 'PNG', 'sync', 'read');
  if (actual.equals(reference)) {
    readPng(actual);
    return undefined;
  }
  const result = compare(actual, reference, { maxDiffPixels: 0 });
  if (result === null) return undefined;
  const diff = member(result, 'diff');
  if (!(diff instanceof Uint8Array)) throw new Error('the PNG comparator returned no diff image');
  const image = readPng(diff);
  const width = member(image, 'width');
  const data = member(image, 'data');
  if (typeof width !== 'number' || !(data instanceof Uint8Array))
    throw new Error('the PNG reader returned no pixels');
  return { width, data };
}

/** The window with the most pixels that differ between two PNG screenshots. */
export function densestWindow(actual: Buffer, reference: Buffer): DensestWindow {
  const diff = diffImage(actual, reference);
  if (!diff) return { x: 0, y: 0, pixels: 0 };
  const { width, data } = diff;
  const height = data.length / 4 / width;
  const columns = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const cells = new Uint32Array(columns * rows);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      if (data[at] !== 255 || data[at + 1] !== 0 || data[at + 2] !== 0) continue;
      const cell = Math.floor(y / CELL) * columns + Math.floor(x / CELL);
      cells[cell] = (cells[cell] ?? 0) + 1;
    }
  const cellAt = (column: number, row: number): number =>
    column < columns && row < rows ? (cells[row * columns + column] ?? 0) : 0;
  let densest: DensestWindow = { x: 0, y: 0, pixels: 0 };
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const pixels =
        cellAt(column, row) + cellAt(column + 1, row) + cellAt(column, row + 1) + cellAt(column + 1, row + 1);
      if (pixels > densest.pixels) densest = { x: column * CELL, y: row * CELL, pixels };
    }
  return densest;
}
