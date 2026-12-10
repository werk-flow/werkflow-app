import { decodeXmlEntities, parseXmlAttributes } from '../export-profile/xml-text';
import type { OsdReading } from './orientation';
import type { Block, PageBox, Line, Page, ExtractedWord } from './types';

// Parsers for the two extractors' outputs: `pdftotext -bbox-layout` XHTML
// and Tesseract's TSV and OSD text, and the test that tells a text page from
// a scan. They hold no rule about what is shown.

function attributeNumber(attributes: Map<string, string>, name: string): number {
  const value = Number.parseFloat(attributes.get(name) ?? '');
  return Number.isFinite(value) ? value : 0;
}

function boxFrom(attributes: Map<string, string>): PageBox {
  return [
    attributeNumber(attributes, 'xMin'),
    attributeNumber(attributes, 'yMin'),
    attributeNumber(attributes, 'xMax'),
    attributeNumber(attributes, 'yMax'),
  ];
}

/** The pages of `pdftotext -bbox-layout` output, words in the extractor's block and line order. */
export function parseBboxLayout(xhtml: string): Page[] {
  const pages: Page[] = [];
  for (const pageMatch of xhtml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)) {
    const pageAttributes = parseXmlAttributes(pageMatch[1] ?? '');
    const blocks: Block[] = [];
    for (const blockMatch of (pageMatch[2] ?? '').matchAll(/<block\b[^>]*>([\s\S]*?)<\/block>/g)) {
      const lines: Line[] = [];
      for (const lineMatch of (blockMatch[1] ?? '').matchAll(/<line\b[^>]*>([\s\S]*?)<\/line>/g)) {
        const words: ExtractedWord[] = [];
        for (const wordMatch of (lineMatch[1] ?? '').matchAll(/<word\b([^>]*)>([^<]*)<\/word>/g)) {
          const text = decodeXmlEntities(wordMatch[2] ?? '').trim();
          if (text !== '')
            words.push({ text, box: boxFrom(parseXmlAttributes(wordMatch[1] ?? '')), confidence: null });
        }
        if (words.length > 0) lines.push({ words });
      }
      if (lines.length > 0) blocks.push({ lines });
    }
    pages.push({
      number: pages.length + 1,
      width: attributeNumber(pageAttributes, 'width'),
      height: attributeNumber(pageAttributes, 'height'),
      blocks,
      ocr: null,
    });
  }
  return pages;
}

/** One page from Tesseract's TSV output: level 1 gives the size, level 5 rows the words. Its orientation is set by the caller. */
export function parseTesseractTsv(tsv: string, pageNumber: number): Page {
  const page: Page = { number: pageNumber, width: 0, height: 0, blocks: [], ocr: null };
  const lines = new Map<string, Line>();
  const blocks = new Map<string, Block>();
  for (const row of tsv.split('\n').slice(1)) {
    const cells = row.split('\t');
    if (cells.length < 12) continue;
    const [level, , block, paragraph, line, , left, top, width, height, confidence] = cells.map(Number);
    const text = cells.slice(11).join('\t').trim();
    if (level === 1) {
      page.width = width ?? 0;
      page.height = height ?? 0;
    }
    if (level !== 5 || text === '' || left === undefined || top === undefined) continue;
    const blockKey = `${block}`;
    const lineKey = `${block}.${paragraph}.${line}`;
    let currentBlock = blocks.get(blockKey);
    if (currentBlock === undefined) {
      currentBlock = { lines: [] };
      blocks.set(blockKey, currentBlock);
      page.blocks.push(currentBlock);
    }
    let currentLine = lines.get(lineKey);
    if (currentLine === undefined) {
      currentLine = { words: [] };
      lines.set(lineKey, currentLine);
      currentBlock.lines.push(currentLine);
    }
    const box: PageBox = [left, top, left + (width ?? 0), top + (height ?? 0)];
    currentLine.words.push({
      text,
      box,
      confidence: confidence !== undefined && confidence >= 0 ? confidence : null,
    });
  }
  return page;
}

/** Tesseract `--psm 0` output: the clockwise rotation that makes the page upright, and its confidence. */
export function parseOsd(text: string): OsdReading | null {
  const rotate = /^Rotate:\s*(\d+)/m.exec(text)?.[1];
  const confidence = /^Orientation confidence:\s*([\d.]+)/m.exec(text)?.[1];
  if (rotate === undefined) return null;
  return {
    rotation: Number(rotate),
    rotationConfidence: confidence === undefined ? null : Number(confidence),
  };
}

// A text page's words cover several percent of it, a sparse letter page
// included; a stamp or page number on a scan covers a tenth of a percent.
const MIN_TEXT_COVERAGE = 0.01;

/**
 * True when the page's text layer is the page: its words cover at least 1 %
 * of it. Otherwise the page is read by OCR, which reads its text layer too,
 * so a scanned body under an embedded stamp is not lost.
 */
export function isTextPage(page: Page): boolean {
  const covered = page.blocks
    .flatMap((block) => block.lines.flatMap((line) => line.words))
    .reduce((sum, { box }) => sum + Math.max(0, box[2] - box[0]) * Math.max(0, box[3] - box[1]), 0);
  return covered > 0 && covered >= MIN_TEXT_COVERAGE * page.width * page.height;
}
