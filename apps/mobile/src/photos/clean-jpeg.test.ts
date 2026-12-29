import { expect, test } from 'bun:test';
import { cleanJpeg } from './clean-jpeg';
import { gpsPhoto as source } from './gps-photo.fixture';

test('an upright JPEG retains its pixels but neither EXIF GPS nor XMP, even after the scan', async () => {
  expect(source.readUInt16LE(30)).toBe(6);
  expect(source.readUInt16LE(94)).toBe(0x8825);
  const gps = 12 + source.readUInt32LE(102);
  expect(source.readUInt16LE(gps)).toBe(4);
  expect(await new Bun.Image(source, { autoOrient: false }).metadata()).toMatchObject({
    width: 40,
    height: 20,
  });
  // Bun supplies the oriented pixels in place of UIKit and Glide. Give the encoder's result both
  // metadata formats, as a picker that copies the original tags back would.
  const rendered = await new Bun.Image(source).jpeg().buffer();
  const exif = source.subarray(2, 4 + source.readUInt16BE(4));
  const xmp = Buffer.from('http://ns.adobe.com/xap/1.0/\0<exif:GPSLatitude>1,0N</exif:GPSLatitude>');
  const dirty = Buffer.concat([
    rendered.subarray(0, 2),
    exif,
    rendered.subarray(2, -2),
    Buffer.from([0xff, 0xe1, 0, xmp.length + 2]),
    xmp,
    rendered.subarray(-2),
    exif,
  ]);
  const clean = cleanJpeg(dirty);
  if (!clean) throw new Error('Rejected a JPEG');
  expect(Buffer.from(clean).includes('Exif')).toBe(false);
  expect(Buffer.from(clean).includes('GPSLatitude')).toBe(false);
  expect(await new Bun.Image(clean, { autoOrient: false }).metadata()).toMatchObject({
    width: 20,
    height: 40,
  });
  expect(await new Bun.Image(clean).jpeg().buffer()).toEqual(await new Bun.Image(rendered).jpeg().buffer());
});

test('an unknown format, incomplete segment or incomplete scan gives no photo', () => {
  for (const bytes of [
    Buffer.from('....ftypheic'),
    source.subarray(0, 80),
    source.subarray(0, -2),
    Buffer.from([255, 216, 255, 217]),
  ])
    expect(cleanJpeg(Buffer.from(bytes))).toBeNull();
});

test('only the two ICC profile segments survive alongside the pixels, in order', () => {
  const segment = (marker: number, payload: string) =>
    Buffer.concat([Buffer.from([0xff, marker, 0, payload.length + 2]), Buffer.from(payload)]);
  const first = segment(0xe2, 'ICC_PROFILE\0\x01\x02P3');
  const second = segment(0xe2, 'ICC_PROFILE\0\x02\x02data');
  const start = source.subarray(0, 2);
  const clean = cleanJpeg(Buffer.from(source));
  if (!clean) throw new Error('Rejected a JPEG');
  const pixels = clean.subarray(2);
  const dirty = Buffer.concat([
    start,
    segment(0xe1, 'Exif\0\0GPS'),
    first,
    segment(0xe2, 'MPF\0preview'),
    segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0GPS'),
    segment(0xe2, 'ICC_PROFILE'),
    segment(0xe2, 'FlashPix'),
    second,
    segment(0xfe, 'comment'),
    pixels,
  ]);
  expect(cleanJpeg(dirty)).toEqual(Buffer.concat([start, first, second, pixels]));
});
