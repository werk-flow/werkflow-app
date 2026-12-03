import { fixturePdfPage, type FixtureDocument } from '@/lib/document-structure/fixtures';
import type { Block, ExtractedDocument } from '@/lib/document-structure/types';

// A synthetic document's word layout as an extractor would yield it, so the
// structure probe's tests run without pdftotext or Tesseract.

const CHARACTER_WIDTH = 0.5;
const SPACE_WIDTH = 0.28;

/** The fixture as an extractor would yield it: one block per cell, word boxes estimated from the font size. */
export function fixtureDocument(fixture: FixtureDocument): ExtractedDocument {
  const page = fixturePdfPage(fixture);
  const blocks: Block[] = page.texts.map(({ x, y, size, text }) => {
    let cursor = x;
    const words = text.split(' ').map((word) => {
      const width = word.length * size * CHARACTER_WIDTH;
      const box = [cursor, y - size, cursor + width, y] as const;
      cursor += width + size * SPACE_WIDTH;
      return { text: word, box, confidence: null };
    });
    return { lines: [{ words }] };
  });
  return { kind: 'pdf', pages: [{ number: 1, width: page.width, height: page.height, blocks, ocr: null }] };
}
