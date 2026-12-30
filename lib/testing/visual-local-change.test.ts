import { describe, expect, test } from 'bun:test';
import { crc32, deflateSync } from 'node:zlib';

import { MAX_WINDOW_PIXELS, WINDOW, densestWindow } from './visual-local-change';

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/** A white RGBA PNG of the size, with the listed pixels black. */
function image(width: number, height: number, black: readonly (readonly [number, number])[] = []): Buffer {
  const row = width * 4 + 1;
  const raw = Buffer.alloc(row * height, 255);
  for (let y = 0; y < height; y++) raw[y * row] = 0;
  for (const [x, y] of black) raw.fill(0, y * row + 1 + x * 4, y * row + 1 + x * 4 + 3);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    // Store rows without compression so moving a block keeps the file length.
    chunk('IDAT', deflateSync(raw, { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function block(left: number, top: number, width: number, height: number): [number, number][] {
  return Array.from({ length: width * height }, (_, i) => [left + (i % width), top + Math.floor(i / width)]);
}

describe('densestWindow', () => {
  test('finds no differing pixel between identical images', () => {
    expect(densestWindow(image(96, 64), image(96, 64)).pixels).toBe(0);
  });

  test('rejects identical truncated captures even when every byte matches', () => {
    const truncated = image(96, 64).subarray(0, 40);
    expect(() => densestWindow(truncated, Buffer.from(truncated))).toThrow();
  });

  test('checks the window cap for same-size files with different pixels', () => {
    const left = image(96, 64, block(10, 10, 5, 5));
    const right = image(96, 64, block(60, 10, 5, 5));
    expect(left.length).toBe(right.length);
    expect(densestWindow(left, right).pixels).toBeGreaterThan(MAX_WINDOW_PIXELS);
  });

  test('counts a small changed element whole, even across a cell edge', () => {
    // 10 × 2 pixels from x 12 to 21 straddle the edge of two half-window cells.
    const found = densestWindow(image(96, 64, block(12, 30, 10, 2)), image(96, 64));
    expect(found.pixels).toBe(20);
    expect(found.pixels).toBeGreaterThan(MAX_WINDOW_PIXELS);
    expect(found.x).toBeLessThanOrEqual(12);
    expect(found.x + WINDOW).toBeGreaterThanOrEqual(22);
    expect(found.y).toBeLessThanOrEqual(30);
    expect(found.y + WINDOW).toBeGreaterThanOrEqual(32);
  });

  test('keeps differences spread over the image under the cap, however many', () => {
    const spread = block(0, 0, 8, 8).map(([x, y]): [number, number] => [x * 16 + 7, y * 16 + 7]);
    const found = densestWindow(image(128, 128, spread), image(128, 128));
    expect(found.pixels).toBe(4);
    expect(found.pixels).toBeLessThanOrEqual(MAX_WINDOW_PIXELS);
  });
});
