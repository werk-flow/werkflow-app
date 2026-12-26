import 'server-only';

import { rgb, type PDFFont, type PDFPage } from 'pdf-lib';

import type { DocumentAdjustmentLine, DocumentPosition, DocumentTextLine } from './model';
import { PAGE_HEIGHT, type Box } from './page-geometry';

// The renderer's building blocks: the flow item its pages are cut from, the
// type sizes and colours, and text drawn, ruled and wrapped on a page.

const INK = rgb(0.11, 0.11, 0.13);
export const MUTED = rgb(0.38, 0.38, 0.42);
const RULE = rgb(0.72, 0.72, 0.76);

export const BODY_SIZE = 9.5;
export const BODY_LEADING = 13;
export const DESCRIPTION_SIZE = 8.5;
export const DESCRIPTION_LEADING = 11.5;
export const SMALL_SIZE = 7;
export const SMALL_LEADING = 9;

export type Fonts = { regular: PDFFont; bold: PDFFont };

/** One unbreakable slice of the flow. `keepWithNext` keeps it on the page of the item after it. */
export type FlowItem = {
  height: number;
  keepWithNext: boolean;
  /**
   * Stronger than `keepWithNext`: a chain longer than a page breaks only where
   * this is unset, so a section heading, a position's text lines and its first
   * description line part only when they alone exceed a page.
   */
  bindsNext?: boolean;
  /** A table row: a page that holds one starts its table part with the column header. */
  inTable: boolean;
  photo?: boolean;
  /** On a line's first item: the line, whose amount a carry-over adds once the item is on an earlier page. */
  line?: DocumentPosition | DocumentTextLine | DocumentAdjustmentLine;
  draw: (page: PDFPage, top: number, box: Box) => void;
};

const pdfY = (top: number, size: number) => PAGE_HEIGHT - top - size;

export function drawLeft(
  page: PDFPage,
  text: string,
  x: number,
  top: number,
  font: PDFFont,
  size: number,
  color = INK,
): void {
  page.drawText(text, { x, y: pdfY(top, size), size, font, color });
}

export function drawRight(
  page: PDFPage,
  text: string,
  right: number,
  top: number,
  font: PDFFont,
  size: number,
): void {
  drawLeft(page, text, right - font.widthOfTextAtSize(text, size), top, font, size);
}

export function drawRule(page: PDFPage, left: number, right: number, top: number): void {
  page.drawLine({
    start: { x: left, y: PAGE_HEIGHT - top },
    end: { x: right, y: PAGE_HEIGHT - top },
    thickness: 0.5,
    color: RULE,
  });
}

// Measuring with the font's layout is slow; a line's width is the sum of its
// words' widths and spaces, each word measured once per font and size.
const wordWidths = new WeakMap<PDFFont, Map<string, number>>();

function wordWidth(font: PDFFont, size: number, word: string): number {
  let widths = wordWidths.get(font);
  if (!widths) {
    widths = new Map();
    wordWidths.set(font, widths);
  }
  const key = `${size}:${word}`;
  let width = widths.get(key);
  if (width === undefined) {
    width = font.widthOfTextAtSize(word, size);
    widths.set(key, width);
  }
  return width;
}

/** Breaks text into lines no wider than `width`; a line break starts a paragraph, a word too long for a line is cut. */
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const space = wordWidth(font, size, ' ');
  return text.split(/\r?\n/).flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    let lineWidth = 0;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const wordSize = wordWidth(font, size, word);
      if (line && lineWidth + space + wordSize <= width) {
        line = `${line} ${word}`;
        lineWidth += space + wordSize;
        continue;
      }
      if (line) lines.push(line);
      let rest = word;
      // Each cut takes at least one character, so a width narrower than a glyph still ends.
      while (rest.length > 1 && font.widthOfTextAtSize(rest, size) > width) {
        let cut = 1;
        let high = rest.length;
        while (high - cut > 1) {
          const mid = Math.floor((cut + high) / 2);
          if (font.widthOfTextAtSize(rest.slice(0, mid), size) <= width) cut = mid;
          else high = mid;
        }
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
      lineWidth = wordWidth(font, size, rest);
    }
    lines.push(line);
    return lines;
  });
}

/** The table's columns for a content box: number, text, quantity, unit price and amount, the last three right-aligned. */
export function columnsOf(box: Box): {
  numberLeft: number;
  textLeft: number;
  textWidth: number;
  quantityRight: number;
  priceRight: number;
  amountRight: number;
} {
  const amountRight = box.right;
  const priceRight = amountRight - 76;
  const quantityRight = priceRight - 72;
  const textLeft = box.left + 34;
  return {
    numberLeft: box.left,
    textLeft,
    textWidth: quantityRight - 70 - textLeft,
    quantityRight,
    priceRight,
    amountRight,
  };
}

/**
 * A one-line field's text as one paragraph, as its editor holds it: a line
 * break prints as a space. A section title or a page-head value only as long
 * as its field allows then keeps to the room its layout planned for it.
 */
export const oneParagraph = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The quantity and unit price columns beside the text, less room for an amount: where a label may run. */
export const SECTION_LABEL_EXTRA = 70 + 72 - 4;
