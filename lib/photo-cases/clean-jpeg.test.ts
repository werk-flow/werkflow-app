import { expect, test } from 'bun:test';
import {
  BARE_JPEG,
  JPEG_END,
  JPEG_SCAN,
  JPEG_START,
  JPEG_TABLES,
  jpegFrame,
  jpegSegment,
} from '@/lib/testing/fixtures/synthetic-jpeg';
import { cleanJpeg } from './clean-jpeg';
import { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE } from './customer-motifs';

const LOCATION = 'GPS 51.0000 N 7.0000 E';
const REST = BARE_JPEG.subarray(2);
const withHead = (...segments: Buffer[]) => Buffer.concat([JPEG_START, ...segments, REST]);

test('a photo keeps only what a picture needs: no location, camera, preview, profile or comment', () => {
  // A preview picture carries a location of its own inside the first one's metadata.
  const preview = withHead(jpegSegment(0xe1, `Exif\0\0${LOCATION} preview`));
  const photo = withHead(
    jpegSegment(0xe0, 'JFIF\0'),
    jpegSegment(0xe1, Buffer.concat([Buffer.from(`Exif\0\0${LOCATION}`), preview])),
    jpegSegment(0xe1, `http://ns.adobe.com/xap/1.0/\0${LOCATION}`),
    jpegSegment(0xe2, 'ICC_PROFILE\0'),
    jpegSegment(0xed, `Photoshop 3.0\0${LOCATION}`),
    jpegSegment(0xfe, LOCATION),
  );
  expect(cleanJpeg(photo)).toEqual(BARE_JPEG);
});

test('metadata between two scans goes too, and nothing after the end stays', () => {
  const comment = jpegSegment(0xfe, LOCATION);
  const head = Buffer.concat([JPEG_START, JPEG_TABLES, jpegFrame(8, 8), JPEG_SCAN]);
  const twoScans = Buffer.concat([head, comment, JPEG_SCAN, JPEG_END]);
  expect(cleanJpeg(twoScans)).toEqual(Buffer.concat([head, JPEG_SCAN, JPEG_END]));
  // A second picture, as some phones append one, and text.
  const second = withHead(jpegSegment(0xe1, `Exif\0\0${LOCATION}`));
  expect(cleanJpeg(Buffer.concat([BARE_JPEG, second]))).toEqual(BARE_JPEG);
  expect(cleanJpeg(Buffer.concat([BARE_JPEG, Buffer.from(LOCATION)]))).toEqual(BARE_JPEG);
});

test('a photo cut short at any byte is refused', () => {
  for (let length = 0; length < BARE_JPEG.length; length += 1)
    expect(cleanJpeg(BARE_JPEG.subarray(0, length)), `the first ${length} bytes`).toBeNull();
});

test('a photo of more than 64 scans is refused', () => {
  const withScans = (count: number) =>
    Buffer.concat([
      JPEG_START,
      JPEG_TABLES,
      jpegFrame(8, 8),
      ...Array.from({ length: count }, () => JPEG_SCAN),
      JPEG_END,
    ]);
  expect(cleanJpeg(withScans(64))).toEqual(withScans(64));
  expect(cleanJpeg(withScans(65))).toBeNull();
});

test('a file that only claims to be a photo is refused', () => {
  const tooLong = jpegSegment(0xe1, LOCATION);
  tooLong.writeUInt16BE(0xffff, 2);
  const noLength = jpegSegment(0xe1, LOCATION);
  noLength.writeUInt16BE(1, 2);
  const paddedTable = jpegSegment(
    0xdb,
    Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1), Buffer.from(LOCATION)]),
  );
  const withFrame = (frame: Buffer) => Buffer.concat([JPEG_START, JPEG_TABLES, frame, JPEG_SCAN, JPEG_END]);
  const colours = jpegSegment(0xc0, Buffer.concat([Buffer.from([8, 0, 8, 0, 8, 4]), Buffer.alloc(12)]));
  for (const [label, bytes] of [
    ['a renamed PNG', Buffer.from('\x89PNG\r\n\x1a\n rest', 'latin1')],
    ['a page', Buffer.from('<!DOCTYPE html><script>alert(1)</script>')],
    [
      'a page behind the start of a photo',
      Buffer.concat([JPEG_START, Buffer.from('<script>alert(1)</script>')]),
    ],
    ['a length that points past the end', withHead(tooLong)],
    ['a length shorter than itself', withHead(noLength)],
    ['text behind a table', withHead(paddedTable)],
    ['a part no browser writes', withHead(jpegSegment(0xdc, Buffer.from([0, 8])))],
    ['no picture', Buffer.concat([JPEG_START, JPEG_TABLES, jpegFrame(8, 8), JPEG_END])],
    ['no size', Buffer.concat([JPEG_START, JPEG_TABLES, JPEG_SCAN, JPEG_END])],
    ['two sizes', withHead(jpegFrame(8, 8))],
    ['a size of nothing', withFrame(jpegFrame(8, 0))],
    // The frame can claim more than the scan holds; what it claims is what a reader makes room for.
    ['a claimed size above the limit', withFrame(jpegFrame(PHOTO_MAX_EDGE + 1, 8))],
    ['four colours', withFrame(colours)],
    ['too many bytes', Buffer.concat([BARE_JPEG, Buffer.alloc(PHOTO_MAX_BYTES)])],
  ] as const)
    expect(cleanJpeg(bytes), label).toBeNull();
  expect(cleanJpeg(withFrame(jpegFrame(PHOTO_MAX_EDGE, PHOTO_MAX_EDGE)))).not.toBeNull();
});
