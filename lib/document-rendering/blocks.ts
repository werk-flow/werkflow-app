import 'server-only';

import type { PDFDocument, PDFFont } from 'pdf-lib';
import { BODY_LEADING, BODY_SIZE, drawLeft, drawRule, wrap, type FlowItem, type Fonts } from './flow';
import type { DocumentBlock } from './model';
import { PAGE_HEIGHT, type Box } from './page-geometry';

/** Controls never reach the PDF operators. Replace a missing glyph once per code point, before measuring. */
function printable(font: PDFFont) {
  const supported = new Set(font.getCharacterSet());
  return (text: string) =>
    Array.from(text.normalize(), (char) => {
      if (char === '\n') return char;
      if (/[\p{Cc}\p{Cf}]/u.test(char)) return ' ';
      return supported.has(char.codePointAt(0) ?? 0) ? char : '?';
    }).join('');
}

/** Each photo and its caption form one indivisible item. Short stationery pages take one instead of two. */
export async function blockFlow(
  pdf: PDFDocument,
  blocks: DocumentBlock[],
  fonts: Fonts,
  first: Box,
  following: Box,
): Promise<FlowItem[]> {
  const width = Math.min(first.right - first.left, following.right - following.left);
  const room = following.bottom - following.top;
  const height = room >= 580 ? Math.floor(room / 2) : Math.floor(room);
  const regular = printable(fonts.regular);
  const bold = printable(fonts.bold);
  const items: FlowItem[] = [];
  for (const block of blocks) {
    const heading = block.heading ? wrap(bold(block.heading), fonts.bold, 11, width) : [];
    const lines = block.text ? wrap(regular(block.text), fonts.regular, BODY_SIZE, width) : [];
    const caption = heading
      .map((text) => ({ text, font: fonts.bold, size: 11 }))
      .concat(lines.map((text) => ({ text, font: fonts.regular, size: BODY_SIZE })));
    if (!block.jpeg) {
      caption.forEach(({ text, font, size }, i) => {
        const gap = i === 0 ? 9 : 0;
        items.push({
          height: BODY_LEADING + gap,
          keepWithNext: i < heading.length,
          inTable: false,
          draw: (page, top, box) => drawLeft(page, text, box.left, top + gap, font, size),
        });
      });
      continue;
    }
    // pdf-lib reads JPEG dimensions at the start of the buffer, even for a view into a pool.
    const image = await pdf.embedJpg(block.jpeg.byteOffset ? Uint8Array.from(block.jpeg) : block.jpeg);
    const maxHeight = height - caption.length * BODY_LEADING - 26;
    if (maxHeight <= 0) throw new Error('document_caption_too_long');
    const fit = image.scaleToFit(width, maxHeight);
    items.push({
      height,
      inTable: false,
      keepWithNext: false,
      photo: true,
      draw(page, top, box) {
        if (top > box.top) drawRule(page, box.left, box.right, top + 6);
        page.drawImage(image, {
          x: (box.left + box.right - fit.width) / 2,
          y: PAGE_HEIGHT - top - 14 - fit.height,
          ...fit,
        });
        caption.forEach(({ text, font, size }, i) =>
          drawLeft(page, text, box.left, top + 19 + fit.height + i * BODY_LEADING, font, size),
        );
      },
    });
  }
  return items;
}
