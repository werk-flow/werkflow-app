import 'server-only';

import type { PDFPage } from 'pdf-lib';

import {
  BODY_LEADING,
  BODY_SIZE,
  columnsOf,
  drawLeft,
  drawRight,
  drawRule,
  MUTED,
  oneParagraph,
  SECTION_LABEL_EXTRA,
  wrap,
  type FlowItem,
  type Fonts,
} from './flow';
import { formatEuroCents } from './format';
import type { BusinessDocument, DocumentSection } from './model';
import type { Box } from './page-geometry';

// What a long document prints across its pages (BusinessDocument's
// `followingPageHead` and `runningSums`): the head of every following page,
// the running sum („Übertrag“) where the table breaks, and the sections'
// sums before the totals. Every amount arrives computed; the carry-over only
// adds them up.

type TableLine = DocumentSection['positions'][number];

/**
 * The running sum („Übertrag“) of the lines before a page break: the sum of
 * their amounts as computed, of the lines in the sum only. A Bedarfs- or
 * Alternativposition stands outside the sum, a text line has no amount.
 */
export function carryOverCents(lines: readonly TableLine[]): number {
  let cents = 0;
  for (const line of lines) {
    if (line.kind === 'standard' || line.kind === 'adjustment') cents += line.amountCents;
  }
  if (!Number.isSafeInteger(cents)) throw new Error('document_amount_not_integer_cents');
  return cents;
}

export type CarryOver = { top: number; cents: number };

export const CARRY_OVER_HEIGHT = 18;

/** „Übertrag“ and the running sum: under the header of a continued page, or ruled off at the foot of one the table continues from. */
export function drawCarryOver(
  page: PDFPage,
  carry: CarryOver,
  at: 'head' | 'foot',
  box: Box,
  fonts: Fonts,
): void {
  const columns = columnsOf(box);
  const line = carry.top + (at === 'head' ? 2 : 7);
  if (at === 'foot') drawRule(page, columns.textLeft, columns.amountRight, carry.top + 3);
  drawLeft(page, 'Übertrag', columns.textLeft, line, fonts.bold, BODY_SIZE);
  drawRight(page, formatEuroCents(carry.cents), columns.amountRight, line, fonts.bold, BODY_SIZE);
  if (at === 'head') drawRule(page, columns.textLeft, columns.amountRight, carry.top + 14);
}

/** „Zusammenstellung“: each section's number, title and sum, kept with the totals that follow. */
export function recapFlow(sections: DocumentSection[], fonts: Fonts, textWidth: number): FlowItem[] {
  const labelWidth = textWidth + SECTION_LABEL_EXTRA;
  const heading: FlowItem = {
    height: 30,
    keepWithNext: true,
    bindsNext: true,
    inTable: false,
    draw: (page, top, box) =>
      drawLeft(page, 'Zusammenstellung', columnsOf(box).textLeft, top + 16, fonts.bold, 10),
  };
  const rows = sections.map((section): FlowItem => {
    const titleLines = wrap(oneParagraph(section.title), fonts.regular, BODY_SIZE, labelWidth);
    return {
      height: titleLines.length * BODY_LEADING + 2,
      keepWithNext: true,
      inTable: false,
      draw: (page, top, box) => {
        const columns = columnsOf(box);
        drawLeft(page, section.number, columns.numberLeft, top, fonts.regular, BODY_SIZE);
        titleLines.forEach((line, index) =>
          drawLeft(page, line, columns.textLeft, top + index * BODY_LEADING, fonts.regular, BODY_SIZE),
        );
        const amount = formatEuroCents(section.subtotalCents);
        drawRight(page, amount, columns.amountRight, top, fonts.regular, BODY_SIZE);
      },
    };
  });
  return [heading, ...rows];
}

const PAGE_HEAD_SIZE = 8;
const PAGE_HEAD_LEADING = 11;

/**
 * The head of the following pages within `width`, and the height it takes
 * from their content; none without rows. Each value prints as one paragraph.
 * Lines break between rows, so a label stays with its value; only a row wider
 * than the page wraps on its own, its label beside the value's start.
 */
export function pageHeadLayout(
  rows: BusinessDocument['followingPageHead'],
  fonts: Fonts,
  width: number,
): { lines: string[]; height: number } {
  const fits = (text: string) => fonts.regular.widthOfTextAtSize(text, PAGE_HEAD_SIZE) <= width;
  const wrapped = (text: string) => wrap(text, fonts.regular, PAGE_HEAD_SIZE, width);
  const rowLines = (label: string, value: string) => {
    const lines = wrapped(`${label} ${value}`);
    if (lines.length < 2 || lines[0] !== label) return lines;
    // The value's first word does not fit beside the label: cut it there, so the label never stands alone.
    let cut = 1;
    while (cut < value.length && fits(`${label} ${value.slice(0, cut + 1)}`)) cut += 1;
    return [`${label} ${value.slice(0, cut)}`, ...wrapped(value.slice(cut))];
  };
  const lines: string[] = [];
  for (const row of rows ?? []) {
    const value = oneParagraph(row.value);
    const text = `${row.label} ${value}`;
    const last = lines.at(-1);
    if (last !== undefined && fits(`${last} · ${text}`)) lines[lines.length - 1] = `${last} · ${text}`;
    else lines.push(...rowLines(row.label, value));
  }
  return { lines, height: lines.length ? lines.length * PAGE_HEAD_LEADING + 8 : 0 };
}

/** The head of a following page at the top of its planned content box, ruled off from the content below. */
export function drawPageHead(page: PDFPage, lines: string[], box: Box, fonts: Fonts): void {
  lines.forEach((line, index) =>
    drawLeft(page, line, box.left, box.top + index * PAGE_HEAD_LEADING, fonts.regular, PAGE_HEAD_SIZE, MUTED),
  );
  drawRule(page, box.left, box.right, box.top + lines.length * PAGE_HEAD_LEADING + 2);
}
