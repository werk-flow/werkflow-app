import { expect, test } from 'bun:test';
import { cleanJpeg } from './clean-jpeg';

// A synthetic red 40 × 20 JPEG. Its little-endian EXIF directory has orientation 6 and GPS 1° N, 2° E.
const source = Buffer.from(
  '/9j/4QEuRXhpZgAASUkqAAgAAAAHABIBAwABAAAABgAAABoBBQABAAAAYgAAABsBBQABAAAAagAAACgBAwABAAAAAgAAABMCAwABAAAAAQAAAGmHBAABAAAAcgAAACWIBAABAAAAwAAAAAAAAAA4YwAA6AMAADhjAADoAwAABgAAkAcABAAAADAyMTABkQcABAAAAAECAwAAoAcABAAAADAxMDABoAMAAQAAAP//AAACoAQAAQAAACgAAAADoAQAAQAAABQAAAAAAAAABAABAAIAAgAAAE4AAAACAAUAAwAAAA4BAAADAAIAAgAAAEUAAAAEAAUAAwAAAPYAAAAAAAAAAgAAAAEAAAAAAAAAAQAAAAAAAAABAAAAAQAAAAEAAAAAAAAAAQAAAAAAAAABAAAA/9sAQwAGBAUGBQQGBgUGBwcGCAoQCgoJCQoUDg8MEBcUGBgXFBYWGh0lHxobIxwWFiAsICMmJykqKRkfLTAtKDAlKCko/9sAQwEHBwcKCAoTCgoTKBoWGigoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgo/8AAEQgAFAAoAwEiAAIRAQMRAf/EABUAAQEAAAAAAAAAAAAAAAAAAAAH/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABYBAQEBAAAAAAAAAAAAAAAAAAAGCP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ0AjmkQAAAAAAAAAH//2Q==',
  'base64',
);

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
