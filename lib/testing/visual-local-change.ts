import { diffImage } from './playwright-png';

// The window cap of the visual references (docs/technical/standards-audit.md, "Keep accepted
// screens as visual references"). The whole-image tolerance lets 0.2 % of a screenshot differ, 2,592
// pixels at 1440 × 900: enough for a redrawn tab row or a respaced page title to pass. A changed
// element puts its differing pixels close together, so no window of WINDOW × WINDOW pixels may hold
// more than MAX_WINDOW_PIXELS that differ. The windows overlap by half a window, so a change no wider
// than half a window lies whole inside one of them. Two Boat machines rendered all 344 references
// with identical differing pixels, so the cap leaves room only for a runner whose CPU anti-aliases
// differently, never for a changed glyph or line.
//
// A pixel differs by toHaveScreenshot's own measure (playwright-png.ts).

/** The side of a window, in CSS pixels. */
export const WINDOW = 32;
/** The most differing pixels one window may hold. */
export const MAX_WINDOW_PIXELS = 16;
/** The share of a whole image's pixels that may differ. */
export const MAX_DIFFERING_SHARE = 0.002;

const CELL = WINDOW / 2;
/** A window by its top left corner, with its differing pixels and those of the whole image. */
export type DensestWindow = { x: number; y: number; pixels: number; total: number };

/** The window with the most pixels that differ between two PNG screenshots. */
export function densestWindow(actual: Buffer, reference: Buffer): DensestWindow {
  const diff = diffImage(actual, reference);
  if (!diff) return { x: 0, y: 0, pixels: 0, total: 0 };
  const { width, height, data } = diff;
  const columns = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const cells = new Uint32Array(columns * rows);
  let total = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      if (data[at] !== 255 || data[at + 1] !== 0 || data[at + 2] !== 0) continue;
      const cell = Math.floor(y / CELL) * columns + Math.floor(x / CELL);
      cells[cell] = (cells[cell] ?? 0) + 1;
      total += 1;
    }
  const cellAt = (column: number, row: number): number =>
    column < columns && row < rows ? (cells[row * columns + column] ?? 0) : 0;
  let densest: DensestWindow = { x: 0, y: 0, pixels: 0, total };
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const pixels =
        cellAt(column, row) + cellAt(column + 1, row) + cellAt(column, row + 1) + cellAt(column + 1, row + 1);
      if (pixels > densest.pixels) densest = { x: column * CELL, y: row * CELL, pixels, total };
    }
  return densest;
}
