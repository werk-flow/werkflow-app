import { readFileSync } from 'node:fs';
import { imageMagick, runBinary, type BinaryResult } from './binaries';
import { isTextPage, parseBboxLayout, parseOsd, parseTesseractTsv } from './extractor-output';
import type { ImageMagickFailure } from './imagemagick-failure';
import { readUpright, type Rotation } from './orientation';
import { pageResolution, uprightArguments } from './page-size';
import type { ExtractedDocument, Page } from './types';

// Reads one document's words with their positions through the local
// binaries. Bytes move through pipes and, for ImageMagick, a temporary folder
// in RAM (binaries.ts); no page or raw text touches the disk.

type ExtractionStep = 'read' | 'format' | 'pdftotext' | 'pdftoppm' | 'imagemagick' | 'tesseract';

type ExtractionFailure = {
  ok: false;
  step: ExtractionStep;
  exitCode: number | null;
  failure?: ImageMagickFailure;
};

export type Extraction = { ok: true; document: ExtractedDocument } | ExtractionFailure;

type PageResult = { ok: true; page: Page } | ExtractionFailure;

const extractionFailure = (
  step: ExtractionStep,
  { exitCode, failure }: Extract<BinaryResult, { ok: false }>,
): ExtractionFailure => ({ ok: false, step, exitCode, ...(failure === undefined ? {} : { failure }) });

// The file's own bytes decide its format, never its name. Every binary gets
// those bytes on stdin, never the path: no file name shows in the process list,
// and no binary reopens a different file. ImageMagick reads them behind an
// explicit decoder, so no other coder or delegate runs.
const SIGNATURES = {
  pdf: [0x25, 0x50, 0x44, 0x46],
  png: [0x89, 0x50, 0x4e, 0x47],
  jpeg: [0xff, 0xd8, 0xff],
} as const;

const hasSignature = (bytes: Buffer, format: keyof typeof SIGNATURES) =>
  SIGNATURES[format].every((byte, index) => bytes[index] === byte);

const wrongFormat = { ok: false, step: 'format', exitCode: null } as const;

/** The file's bytes, or null when it cannot be read; the error, which quotes the path, is dropped. */
function readBytes(file: string): Buffer | null {
  try {
    return readFileSync(file);
  } catch {
    return null;
  }
}

/**
 * Text from the PDF's text layer. A page whose text covers too little of it
 * (none, or a stamp on a scan) is rendered, at 300 dpi unless it is oversized
 * (page-size.ts), and read by OCR instead, so no word is read twice.
 */
export function extractPdf(file: string): Extraction {
  const bytes = readBytes(file);
  if (bytes === null) return { ok: false, step: 'read', exitCode: null };
  if (!hasSignature(bytes, 'pdf')) return wrongFormat;
  const layout = runBinary('pdftotext', ['-bbox-layout', '-', '-'], bytes);
  if (!layout.ok) return extractionFailure('pdftotext', layout);
  const pages = parseBboxLayout(layout.stdout.toString('utf8'));
  for (const [index, page] of pages.entries()) {
    if (isTextPage(page)) continue;
    const number = String(page.number);
    const resolution = String(pageResolution(page));
    const raster = runBinary('pdftoppm', ['-r', resolution, '-png', '-f', number, '-l', number, '-'], bytes);
    if (!raster.ok) return extractionFailure('pdftoppm', raster);
    const read = ocrPage({ bytes: raster.stdout, format: 'png' }, page.number);
    if (!read.ok) return read;
    pages[index] = read.page;
  }
  return { ok: true, document: { kind: 'pdf', pages } };
}

/** A photo or scan: upright by its EXIF orientation, then by Tesseract's orientation detection or a trial of all four. */
export function extractImage(file: string): Extraction {
  const bytes = readBytes(file);
  if (bytes === null) return { ok: false, step: 'read', exitCode: null };
  const format = hasSignature(bytes, 'png') ? 'png' : hasSignature(bytes, 'jpeg') ? 'jpeg' : null;
  if (format === null) return wrongFormat;
  const read = ocrPage({ bytes, format }, 1);
  return read.ok ? { ok: true, document: { kind: 'image', pages: [read.page] } } : read;
}

// A dim, unevenly lit phone photo: at most 6 MP (so a 12 MP photo fits a
// 256 MiB ImageMagick memory policy without a disk cache), grey, a median
// against sensor noise, each pixel divided by the blurred page around it
// (evens out the light), then stretched to full black and white. The
// division is spelled out with `-fx`: ImageMagick 7.1.2 swapped which image
// `-compose Divide_Src` divides by, so there it divided the blur by the page
// and erased the text.
const RAISE_CONTRAST = [
  '-resize',
  '6000000@>',
  '-colorspace',
  'Gray',
  '-statistic',
  'Median',
  '5x5',
  '(',
  '+clone',
  '-blur',
  '0x25',
  ')',
  // u is the page, v its blurred copy; the floor keeps a black pixel from dividing by zero.
  '-fx',
  'u/max(v,0.001)',
  '-normalize',
] as const;

// ImageMagick spills its pixel cache to a temporary file when a large page
// outgrows its memory limit, which would put a customer's page on disk. With
// no disk or mapped cache it fails instead.
const MEMORY_ONLY = ['-limit', 'disk', '0', '-limit', 'map', '0'] as const;

function ocrPage(source: { bytes: Buffer; format: 'png' | 'jpeg' }, pageNumber: number): PageResult {
  const magick = imageMagick();
  const transform = (args: readonly string[], image: Buffer) =>
    runBinary(magick, [...MEMORY_ONLY, ...args], image);
  // Shrunk to at most 16 MP as it is read (page-size.ts); every later step works on that.
  const upright = transform(uprightArguments(source), source.bytes);
  if (!upright.ok) return extractionFailure('imagemagick', upright);
  // A page with too little text has no orientation; OSD then fails.
  const osd = runBinary('tesseract', ['stdin', 'stdout', '--psm', '0'], upright.stdout);
  let raised: Buffer | null = null;
  const read = (rotation: Rotation, contrastRaised: boolean): PageResult => {
    let image = upright.stdout;
    if (contrastRaised) {
      if (raised === null) {
        const result = transform(['png:-', ...RAISE_CONTRAST, 'png:-'], image);
        if (!result.ok) return extractionFailure('imagemagick', result);
        raised = result.stdout;
      }
      image = raised;
    }
    if (rotation !== 0) {
      const rotated = transform(['png:-', '-rotate', String(rotation), 'png:-'], image);
      if (!rotated.ok) return extractionFailure('imagemagick', rotated);
      image = rotated.stdout;
    }
    const words = runBinary('tesseract', ['stdin', 'stdout', '-l', 'deu', '--psm', '3', 'tsv'], image);
    if (!words.ok) return extractionFailure('tesseract', words);
    return { ok: true, page: parseTesseractTsv(words.stdout.toString('utf8'), pageNumber) };
  };
  return readUpright(osd.ok ? parseOsd(osd.stdout.toString('utf8')) : null, read);
}
