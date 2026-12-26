// A JPEG assembled part by part for the checks of a customer's photo: every part has its true length, the picture
// itself is one grey block. No photo of anybody.

/** One segment: its marker, its length and its body. */
export const jpegSegment = (marker: number, body: Uint8Array | string): Buffer => {
  const content = Buffer.from(body);
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(content.length + 2, 2);
  return Buffer.concat([head, content]);
};

export const JPEG_START = Buffer.from([0xff, 0xd8]);
export const JPEG_END = Buffer.from([0xff, 0xd9]);
export const JPEG_TABLES = Buffer.concat([
  jpegSegment(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)])),
  jpegSegment(0xc4, Buffer.concat([Buffer.from([0x00, 1]), Buffer.alloc(15), Buffer.from([0])])),
  jpegSegment(0xc4, Buffer.concat([Buffer.from([0x10, 1]), Buffer.alloc(15), Buffer.from([0])])),
]);
export const jpegFrame = (width: number, height: number): Buffer => {
  const body = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  body.writeUInt16BE(height, 1);
  body.writeUInt16BE(width, 3);
  return jpegSegment(0xc0, body);
};
/** The scan's head and its data, with a hidden 0xff and a restart marker inside. */
export const JPEG_SCAN = Buffer.concat([
  jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
  Buffer.from([0x2a, 0xff, 0x00, 0x15, 0xff, 0xd0, 0x3f]),
]);

/** The parts a picture needs, in their order, and nothing else. */
export const BARE_JPEG = Buffer.concat([JPEG_START, JPEG_TABLES, jpegFrame(8, 8), JPEG_SCAN, JPEG_END]);
