import { describe, expect, test } from 'bun:test';
import { pageResolution, uprightArguments } from './page-size';

/** A JPEG's first segments: an APP1 segment, optional fill bytes, then a baseline or progressive frame header. */
function jpegHeader(width: number, height: number, options: { frame?: number; fill?: boolean } = {}): Buffer {
  const app1 = Buffer.from([0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
  const frame = Buffer.alloc(19);
  frame.writeUInt8(0xff, 0);
  frame.writeUInt8(options.frame ?? 0xc0, 1);
  frame.writeUInt16BE(17, 2);
  frame.writeUInt8(8, 4);
  frame.writeUInt16BE(height, 5);
  frame.writeUInt16BE(width, 7);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    app1,
    options.fill === true ? Buffer.from([0xff, 0xff]) : Buffer.alloc(0),
    frame,
    Buffer.from([0xff, 0xda, 0x00, 0x02]),
  ]);
}

const UPRIGHT = ['-resize', '16000000@>', '-auto-orient', 'png:-'];

/** The size hint the probe gives ImageMagick for a JPEG, or null. */
const hintOf = (bytes: Buffer) => {
  const args = uprightArguments({ bytes, format: 'jpeg' });
  return args[0] === '-define' ? (args[1] ?? null) : null;
};

describe('structure probe page size', () => {
  test('a PDF page up to 16 MP is rendered at 300 dpi, A4 included', () => {
    expect(pageResolution({ width: 595, height: 842 })).toBe(300);
    expect(pageResolution({ width: 960, height: 960 })).toBe(300);
  });

  test('an oversized PDF page is rendered at the resolution that keeps it within 16 MP', () => {
    // An A4 scan whose 300 dpi pixel count was written as its size in points, and the largest page PDF allows.
    for (const [width, height, dpi] of [
      [2480, 3509, 97],
      [14400, 14400, 20],
    ] as const) {
      expect(pageResolution({ width, height })).toBe(dpi);
      expect(((width * dpi) / 72) * ((height * dpi) / 72)).toBeLessThanOrEqual(16_000_000);
    }
  });

  test('a PDF page without a size is rendered at 300 dpi', () => {
    expect(pageResolution({ width: 0, height: 0 })).toBe(300);
  });

  test('the size of a JPEG comes from its frame header, after other segments and fill bytes, baseline or progressive', () => {
    expect(hintOf(jpegHeader(8000, 6000))).toBe('jpeg:size=4619x3465');
    expect(hintOf(jpegHeader(8160, 6120, { frame: 0xc2, fill: true }))).toBe('jpeg:size=4619x3465');
  });

  test('a JPEG with no frame header before its image data, a cut one, or one of zero size gets no hint', () => {
    const header = jpegHeader(8000, 6000);
    expect(hintOf(Buffer.concat([header.subarray(0, 12), Buffer.from([0xff, 0xda, 0x00, 0x02])]))).toBeNull();
    expect(hintOf(header.subarray(0, 18))).toBeNull();
    expect(hintOf(jpegHeader(0, 6000))).toBeNull();
    expect(hintOf(Buffer.from([0xff, 0xd8, 0x00, 0x00, 0x00, 0x00]))).toBeNull();
    // A Huffman table segment (C4) is not a frame header, though its marker lies among them.
    expect(hintOf(jpegHeader(8000, 6000, { frame: 0xc4 }))).toBeNull();
  });

  test('a page within 16 MP is read as it is, every pixel kept', () => {
    expect(uprightArguments({ bytes: jpegHeader(4032, 3024), format: 'jpeg' })).toEqual([
      'jpeg:-',
      ...UPRIGHT,
    ]);
    expect(uprightArguments({ bytes: jpegHeader(4000, 4000), format: 'jpeg' })).toEqual([
      'jpeg:-',
      ...UPRIGHT,
    ]);
  });

  test('a larger JPEG is decoded at reduced size in its own shape, about 16 MP, then held to 16 MP', () => {
    expect(uprightArguments({ bytes: jpegHeader(8000, 6000), format: 'jpeg' })).toEqual([
      '-define',
      'jpeg:size=4619x3465',
      'jpeg:-',
      ...UPRIGHT,
    ]);
    expect(uprightArguments({ bytes: jpegHeader(6120, 8160), format: 'jpeg' })).toEqual([
      '-define',
      'jpeg:size=3465x4619',
      'jpeg:-',
      ...UPRIGHT,
    ]);
  });

  test('a PNG, or a JPEG whose size cannot be read, is shrunk to 16 MP right after it is read', () => {
    expect(uprightArguments({ bytes: Buffer.alloc(0), format: 'png' })).toEqual(['png:-', ...UPRIGHT]);
    expect(uprightArguments({ bytes: Buffer.from([0xff, 0xd8, 0xff]), format: 'jpeg' })).toEqual([
      'jpeg:-',
      ...UPRIGHT,
    ]);
  });
});
