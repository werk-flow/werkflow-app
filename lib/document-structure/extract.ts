import { readFileSync } from 'node:fs';
import { imageMagick, runBinary, type BinaryResult } from './binaries';
import { parseBboxLayout, parseOsd, parseTesseractTsv } from './extractor-output';
import type { ExtractedDocument, OcrPage, Page } from './types';

// Reads one document's words with their positions through the local
// binaries. Bytes move only through pipes; no raw text touches the disk.

type ExtractionStep = 'format' | 'pdftotext' | 'pdftoppm' | 'imagemagick' | 'tesseract';

export type Extraction =
  | { ok: true; document: ExtractedDocument }
  | { ok: false; step: ExtractionStep; exitCode: number | null };

type PageResult = { ok: true; page: Page } | { ok: false; step: ExtractionStep; exitCode: number | null };

const failed = (step: ExtractionStep, result: Extract<BinaryResult, { ok: false }>) =>
  ({ ok: false, step, exitCode: result.exitCode }) as const;

// The file's own bytes decide its format, never its name: ImageMagick gets the
// bytes on stdin behind an explicit decoder, so no other coder or delegate runs.
const SIGNATURES = {
  pdf: [0x25, 0x50, 0x44, 0x46],
  png: [0x89, 0x50, 0x4e, 0x47],
  jpeg: [0xff, 0xd8, 0xff],
} as const;

const hasSignature = (bytes: Buffer, format: keyof typeof SIGNATURES) =>
  SIGNATURES[format].every((byte, index) => bytes[index] === byte);

const wrongFormat = { ok: false, step: 'format', exitCode: null } as const;

/** Text from the PDF's text layer; a page without one is rendered at 300 dpi and read by OCR. */
export function extractPdf(file: string): Extraction {
  if (!hasSignature(readFileSync(file).subarray(0, 4), 'pdf')) return wrongFormat;
  const layout = runBinary('pdftotext', ['-bbox-layout', file, '-']);
  if (!layout.ok) return failed('pdftotext', layout);
  const pages = parseBboxLayout(layout.stdout.toString('utf8'));
  for (const [index, page] of pages.entries()) {
    if (page.blocks.length > 0) continue;
    const number = String(page.number);
    const raster = runBinary('pdftoppm', ['-r', '300', '-png', '-f', number, '-l', number, file]);
    if (!raster.ok) return failed('pdftoppm', raster);
    const read = ocrPage({ bytes: raster.stdout, format: 'png' }, page.number);
    if (!read.ok) return read;
    pages[index] = read.page;
  }
  return { ok: true, document: { kind: 'pdf', pages } };
}

/** A photo or scan: upright by its EXIF orientation, then by Tesseract's orientation detection. */
export function extractImage(file: string): Extraction {
  const bytes = readFileSync(file);
  const format = hasSignature(bytes, 'png') ? 'png' : hasSignature(bytes, 'jpeg') ? 'jpeg' : null;
  if (format === null) return wrongFormat;
  const read = ocrPage({ bytes, format }, 1);
  return read.ok ? { ok: true, document: { kind: 'image', pages: [read.page] } } : read;
}

function ocrPage(source: { bytes: Buffer; format: 'png' | 'jpeg' }, pageNumber: number): PageResult {
  const magick = imageMagick();
  const upright = runBinary(magick, [`${source.format}:-`, '-auto-orient', 'png:-'], source.bytes);
  if (!upright.ok) return failed('imagemagick', upright);
  // A page with too little text has no orientation; it stays as it is.
  const osd = runBinary('tesseract', ['stdin', 'stdout', '--psm', '0'], upright.stdout);
  const orientation: OcrPage = (osd.ok ? parseOsd(osd.stdout.toString('utf8')) : null) ?? {
    rotation: 0,
    rotationConfidence: null,
  };
  let image = upright.stdout;
  if (orientation.rotation !== 0) {
    const rotated = runBinary(magick, ['png:-', '-rotate', String(orientation.rotation), 'png:-'], image);
    if (!rotated.ok) return failed('imagemagick', rotated);
    image = rotated.stdout;
  }
  const words = runBinary('tesseract', ['stdin', 'stdout', '-l', 'deu', '--psm', '3', 'tsv'], image);
  if (!words.ok) return failed('tesseract', words);
  return { ok: true, page: parseTesseractTsv(words.stdout.toString('utf8'), pageNumber, orientation) };
}
