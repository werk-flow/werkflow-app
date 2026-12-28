const PROFILE = 'ICC_PROFILE\0';

/**
 * The native renderer has already turned the picture upright. Keep only the JPEG image segments,
 * including ICC colour profiles. Drop EXIF, XMP, previews, comments and anything after the end marker.
 * Compact the renderer's buffer in place so a large photo needs no second copy in JavaScript.
 */
export function cleanJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let read = 2;
  let written = 2;
  let scanned = false;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (read < bytes.length) {
    if (bytes[read] !== 0xff) return null;
    while (bytes[read] === 0xff) read++;
    const marker = bytes[read++];
    if (marker === undefined) return null;
    if (marker === 0xd9) {
      if (!scanned) return null;
      bytes[written++] = 0xff;
      bytes[written++] = marker;
      bytes.fill(0, written);
      return bytes.subarray(0, written);
    }
    if (read + 2 > bytes.length) return null;
    const length = data.getUint16(read);
    if (length < 2 || read + length > bytes.length) return null;
    const profile =
      marker === 0xe2 &&
      length >= PROFILE.length + 2 &&
      bytes
        .subarray(read + 2, read + 2 + PROFILE.length)
        .every((byte, index) => byte === PROFILE.charCodeAt(index));
    if (!profile && ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) {
      read += length;
      continue;
    }
    // Frame, Huffman tables, scan, quantization tables and restart interval.
    if (!profile && ![0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd].includes(marker)) return null;
    const start = read - 2;
    read += length;
    if (marker === 0xda) {
      scanned = true;
      // The compressed pixels escape FF as FF 00. Restart markers also belong to the scan.
      for (;;) {
        read = bytes.indexOf(0xff, read);
        if (read < 0) return null;
        const next = bytes[read + 1];
        if (next !== 0 && !(next !== undefined && next >= 0xd0 && next <= 0xd7)) break;
        read += 2;
      }
    }
    bytes.copyWithin(written, start, read);
    written += read - start;
  }
  return null;
}
