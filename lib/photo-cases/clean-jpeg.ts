import { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE } from './customer-motifs';

// What the server keeps of a customer's photo: the parts of a JPEG that a decoder needs, and nothing else. The
// browser already redrew the photo, but only these checks decide what is stored.

const START_OF_IMAGE = 0xd8;
const END_OF_IMAGE = 0xd9;
const START_OF_SCAN = 0xda;
const QUANTIZATION_TABLES = 0xdb;
const HUFFMAN_TABLES = 0xc4;
const RESTART_INTERVAL = 0xdd;
const COMMENT = 0xfe;

/** A progressive photo has about ten. Thousands fit into a small file and keep a browser busy for many seconds. */
const MAX_SCANS = 64;

/** Baseline, extended and progressive: what a browser writes. */
const isFrame = (marker: number) => marker >= 0xc0 && marker <= 0xc2;
/** Location, camera, colour profile, preview pictures and comments: everything a picture can do without. */
const isMetadata = (marker: number) => (marker >= 0xe0 && marker <= 0xef) || marker === COMMENT;
/** Inside a scan, a zero hides a data byte that looks like a marker, and eight markers only resume it. */
const staysInScan = (marker: number) => marker === 0 || (marker >= 0xd0 && marker <= 0xd7);

/** Tables that follow each other in one segment: each one's length from its own head, up to exactly the end. */
function fillsWithTables(body: Buffer, tableLength: (offset: number) => number): boolean {
  let offset = 0;
  while (offset < body.length) offset += tableLength(offset);
  return offset === body.length && offset > 0;
}

/** Whether a kept segment is exactly as long as what it declares, so that nothing else travels in it. */
function isExact(marker: number, body: Buffer): boolean {
  if (marker === QUANTIZATION_TABLES)
    return fillsWithTables(body, (offset) => (body.readUInt8(offset) >> 4 === 0 ? 65 : 129));
  if (marker === HUFFMAN_TABLES)
    return fillsWithTables(body, (offset) =>
      body.subarray(offset + 1, offset + 17).reduce((length, count) => length + count, 17),
    );
  if (marker === RESTART_INTERVAL) return body.length === 2;
  if (marker === START_OF_SCAN) return body.length > 0 && body.length === 4 + 2 * body.readUInt8(0);
  if (!isFrame(marker) || body.length < 6) return false;
  const [height, width, components] = [body.readUInt16BE(1), body.readUInt16BE(3), body.readUInt8(5)];
  return (
    (components === 1 || components === 3) &&
    body.length === 6 + 3 * components &&
    Math.min(height, width) > 0 &&
    Math.max(height, width) <= PHOTO_MAX_EDGE
  );
}

/** Where the picture data that starts at `offset` ends: at the next marker that does not belong to it. */
function scanEnd(bytes: Buffer, offset: number): number {
  let next = bytes.indexOf(0xff, offset);
  while (next >= 0 && next + 1 < bytes.length && staysInScan(bytes.readUInt8(next + 1)))
    next = bytes.indexOf(0xff, next + 2);
  return next < 0 ? bytes.length : next;
}

/**
 * The photo without any metadata and without anything after its end, or null for bytes that are no whole JPEG of the
 * agreed size: another file under this name, a cut one, or one with a part a picture does not need.
 */
export function cleanJpeg(input: Uint8Array): Buffer | null {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (bytes.length > PHOTO_MAX_BYTES || bytes.length < 4) return null;
  if (bytes.readUInt8(0) !== 0xff || bytes.readUInt8(1) !== START_OF_IMAGE) return null;
  const kept: Buffer[] = [bytes.subarray(0, 2)];
  let frames = 0;
  let scans = 0;
  let offset = 2;
  while (offset + 2 <= bytes.length) {
    if (bytes.readUInt8(offset) !== 0xff) return null;
    const marker = bytes.readUInt8(offset + 1);
    if (marker === END_OF_IMAGE) {
      if (frames !== 1 || scans === 0) return null;
      return Buffer.concat([...kept, bytes.subarray(offset, offset + 2)]);
    }
    if (offset + 4 > bytes.length) return null;
    const end = offset + 2 + bytes.readUInt16BE(offset + 2);
    if (end < offset + 4 || end > bytes.length) return null;
    if (isMetadata(marker)) {
      offset = end;
      continue;
    }
    if (!isExact(marker, bytes.subarray(offset + 4, end))) return null;
    let next = end;
    if (isFrame(marker)) frames += 1;
    if (marker === START_OF_SCAN) {
      next = scanEnd(bytes, end);
      if (frames !== 1 || next === end) return null;
      scans += 1;
      if (scans > MAX_SCANS) return null;
    }
    kept.push(bytes.subarray(offset, next));
    offset = next;
  }
  return null;
}
