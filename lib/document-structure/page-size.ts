// How large a page ImageMagick hands on. Every call forbids a disk or mapped
// pixel cache (extract.ts), so a page must fit the memory limit of the
// policy.xml that Debian 13 and Ubuntu 26.04 ship, 1 GiB. ImageMagick keeps
// 6 bytes a colour pixel and holds the page twice while it writes the PNG for
// Tesseract: on Ubuntu 26.04 a colour photo of about 90 MP no longer fits,
// and a page of few colours, which the PNG writer turns into a palette with
// alpha, from about 50 MP. So a larger page is shrunk to 16 MP as it is read.
// That keeps every 12 MP phone photo and every A4 page rendered at 300 dpi as
// it is, still gives an A4 page across the photo about 300 dpi, where
// Tesseract reads best, and leaves every later step well within the limit.

const MAX_PAGE_PIXELS = 16_000_000;

type PixelSize = { width: number; height: number };

const PAGE_DPI = 300;
const POINTS_PER_INCH = 72;

/**
 * The resolution a scanned PDF page is rendered at: 300 dpi, or less when its
 * page size, in points, would then exceed the cap. ImageMagick cannot decode a
 * PNG smaller, so the raster must fit before it gets there. Some scanners
 * write a page's pixel count as its size in points: an A4 scan is then a page
 * of 87 by 124 cm, which 300 dpi turns into 151 MP.
 */
export function pageResolution({ width, height }: { width: number; height: number }): number {
  const squareInches = (width * height) / POINTS_PER_INCH ** 2;
  if (squareInches * PAGE_DPI ** 2 <= MAX_PAGE_PIXELS) return PAGE_DPI;
  return Math.max(1, Math.floor(Math.sqrt(MAX_PAGE_PIXELS / squareInches)));
}

// Start-of-frame markers C0–CF carry the size; C4, C8 and CC are other segments.
const isFrameMarker = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

/** A JPEG's width and height from its frame header; null when no frame header precedes the image data. */
function jpegPixelSize(bytes: Buffer): PixelSize | null {
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes.readUInt8(offset) !== 0xff) return null;
    const marker = bytes.readUInt8(offset + 1);
    // A fill byte, or a marker without a length.
    if (marker === 0xff) offset += 1;
    else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) offset += 2;
    else if (marker === 0xd9 || marker === 0xda) return null;
    else {
      const length = bytes.readUInt16BE(offset + 2);
      if (length < 2) return null;
      if (isFrameMarker(marker)) {
        if (length < 7 || offset + 9 > bytes.length) return null;
        const height = bytes.readUInt16BE(offset + 5);
        const width = bytes.readUInt16BE(offset + 7);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      offset += 2 + length;
    }
  }
  return null;
}

/** The JPEG size hint for a page over the cap: its own shape, shrunk to the cap's area. */
function decodeHint({ width, height }: PixelSize): string | null {
  if (width * height <= MAX_PAGE_PIXELS) return null;
  const scale = Math.sqrt(MAX_PAGE_PIXELS / (width * height));
  return `${Math.ceil(width * scale)}x${Math.ceil(height * scale)}`;
}

/**
 * ImageMagick's arguments that read one photo or rendered page from stdin and
 * write it upright as PNG, at most MAX_PAGE_PIXELS large. A larger JPEG is
 * decoded at reduced size (libjpeg scales by eighths of its full size, to
 * about the cap), so its full size never sits in memory. A PNG cannot be
 * decoded smaller; it is shrunk before anything else. A page within the cap
 * keeps every pixel: it gets no hint, as ImageMagick would enlarge a smaller
 * JPEG to one.
 */
export function uprightArguments(source: { bytes: Buffer; format: 'png' | 'jpeg' }): string[] {
  const size = source.format === 'jpeg' ? jpegPixelSize(source.bytes) : null;
  const hint = size === null ? null : decodeHint(size);
  return [
    ...(hint === null ? [] : ['-define', `jpeg:size=${hint}`]),
    `${source.format}:-`,
    '-resize',
    `${MAX_PAGE_PIXELS}@>`,
    '-auto-orient',
    'png:-',
  ];
}
