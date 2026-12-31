// check:changed scans lib/document-rendering/fonts/*.ttf
import 'server-only';

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFEmbeddedPage, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';

import {
  BODY_LEADING,
  BODY_SIZE,
  columnsOf,
  DESCRIPTION_LEADING,
  DESCRIPTION_SIZE,
  drawLeft,
  drawRight,
  drawRule,
  MUTED,
  oneParagraph,
  SECTION_LABEL_EXTRA,
  SMALL_LEADING,
  SMALL_SIZE,
  wrap,
  type FlowItem,
  type Fonts,
} from './flow';
import { blockFlow } from './blocks';
import { formatAlternativeMark, formatEuroCents, formatQuantity, formatTaxRate } from './format';
import type {
  BusinessDocument,
  DocumentAdjustmentLine,
  DocumentImage,
  DocumentPosition,
  DocumentSection,
  DocumentTextLine,
  DocumentTotals,
  StationeryFile,
} from './model';
import {
  INFO_BLOCK_LEFT_MM,
  INFO_LABEL_WIDTH_MM,
  MM,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PLAIN_MARGINS,
  pageGeometry,
  type Box,
} from './page-geometry';
import {
  CARRY_OVER_HEIGHT,
  carryOverCents,
  drawCarryOver,
  drawPageHead,
  pageHeadLayout,
  recapFlow,
  type CarryOver,
} from './running-sums';

// The one renderer of generated business documents
// (docs/technical/document-storage-and-access.md). It lays out the plain
// document model on A4 pages and draws them with pdf-lib: no browser, no
// external service. The same model gives the same bytes: fonts, images and
// the PDF's dates all come from the input and the bundled files.

const PLAIN_FOOTER_HEIGHT_MM = 17;
const RETURN_ADDRESS_TOP_MM = 47;
const LOGO_MAX_WIDTH_MM = 55;

type PlacedPage = {
  header: number | null;
  /** The running sum below the header of a page the table continues on, and at the foot of one it continues from. */
  carryIn: CarryOver | null;
  carryOut: CarryOver | null;
  items: Array<{ item: FlowItem; top: number }>;
};

// Read once per server instance, by a path from the app root. In a Server Action, Turbopack's
// production build turns `new URL(…, import.meta.url)` into an object readFile refuses
// (ERR_INVALID_ARG_TYPE); the build traces the joined path (audit:wave-3:document-pdfs).
let fontBytes: Promise<[Uint8Array, Uint8Array]> | null = null;

function loadFontBytes(): Promise<[Uint8Array, Uint8Array]> {
  fontBytes ??= Promise.all([
    readFile(join(process.cwd(), 'lib/document-rendering/fonts/Geist-Regular.ttf')),
    readFile(join(process.cwd(), 'lib/document-rendering/fonts/Geist-SemiBold.ttf')),
  ]).catch((error: unknown) => {
    fontBytes = null;
    throw error;
  });
  return fontBytes;
}

const POSITION_MARKS: Record<DocumentPosition['kind'], string | null> = {
  standard: null,
  bedarf: 'Bedarfsposition',
  alternative: 'Alternativposition',
};

/** The mark below a position's text: its kind, an Alternativposition's Position, or a Nachlass's base. */
function markOf(position: DocumentPosition | DocumentTextLine | DocumentAdjustmentLine): string | null {
  if (position.kind === 'text') return null;
  if (position.kind === 'adjustment') return position.mark;
  return position.alternativeTo
    ? formatAlternativeMark(position.alternativeTo)
    : POSITION_MARKS[position.kind];
}

/**
 * The quantity, unit price and amount columns of a position's head line. A
 * Nachlass or Zuschlag has no quantity or price; its amount counts in the sum.
 */
function drawPriceColumns(
  page: PDFPage,
  position: DocumentPosition | DocumentAdjustmentLine,
  columns: ReturnType<typeof columnsOf>,
  line: number,
  font: PDFFont,
) {
  const amount = formatEuroCents(position.amountCents);
  if (position.kind === 'adjustment') {
    drawRight(page, amount, columns.amountRight, line, font, BODY_SIZE);
    return;
  }
  const quantity = `${formatQuantity(position.quantity)} ${position.unitLabel}`;
  drawRight(page, quantity, columns.quantityRight, line, font, BODY_SIZE);
  const per = position.priceQuantity && position.priceQuantity !== 1 ? `/${position.priceQuantity}` : '';
  const unitPrice = `${formatEuroCents(position.unitPriceCents)}${per}`;
  drawRight(page, unitPrice, columns.priceRight, line, font, BODY_SIZE);
  // A Bedarfs- or Alternativposition is not in the sum: its amount stands in
  // parentheses, so a reader adding up the column gets the subtotal.
  const shownAmount = position.kind === 'standard' ? amount : `(${amount})`;
  drawRight(page, shownAmount, columns.amountRight, line, font, BODY_SIZE);
}

/**
 * A position's head line with its price columns and mark, then one item per
 * description line. A text line draws its text and description only.
 */
function positionFlow(
  position: DocumentPosition | DocumentTextLine | DocumentAdjustmentLine,
  travelsWithSubtotal: boolean,
  fonts: Fonts,
  textWidth: number,
): FlowItem[] {
  const [firstLine = '', ...moreLines] = wrap(position.text, fonts.regular, BODY_SIZE, textWidth);
  const mark = markOf(position);
  const descriptionLines = position.description.trim()
    ? wrap(position.description, fonts.regular, DESCRIPTION_SIZE, textWidth)
    : [];
  // The text's lines, its mark and the first description line form one kept chain,
  // so a position never leaves the first line of its description behind; a line
  // per item lets a text longer than a page break instead of overflowing it.
  const tableLine = (height: number, draw: FlowItem['draw']): FlowItem => ({
    height,
    keepWithNext: true,
    bindsNext: true,
    inTable: true,
    draw,
  });
  const head = [
    {
      ...tableLine(4 + BODY_LEADING, (page, top, box) => {
        const columns = columnsOf(box);
        const line = top + 4;
        if (position.kind !== 'text') {
          drawLeft(page, position.number, columns.numberLeft, line, fonts.regular, BODY_SIZE);
        }
        drawLeft(page, firstLine, columns.textLeft, line, fonts.regular, BODY_SIZE);
        if (position.kind !== 'text') drawPriceColumns(page, position, columns, line, fonts.regular);
      }),
      line: position,
    },
    ...moreLines.map((text) =>
      tableLine(BODY_LEADING, (page, top, box) =>
        drawLeft(page, text, columnsOf(box).textLeft, top, fonts.regular, BODY_SIZE),
      ),
    ),
    // A mark wraps within the text column, as a Nachlass's parts by rate may run long.
    ...(mark ? wrap(mark, fonts.bold, SMALL_SIZE, textWidth) : []).map((text) =>
      tableLine(SMALL_LEADING + 1, (page, top, box) =>
        drawLeft(page, text, columnsOf(box).textLeft, top + 1, fonts.bold, SMALL_SIZE, MUTED),
      ),
    ),
  ];
  const last = head.at(-1);
  if (last && !descriptionLines.length) {
    last.height += 4;
    last.keepWithNext = travelsWithSubtotal;
    last.bindsNext = false;
  }
  const description = descriptionLines.map(
    (text, index): FlowItem => ({
      height: DESCRIPTION_LEADING + (index === descriptionLines.length - 1 ? 5 : 0),
      keepWithNext: travelsWithSubtotal,
      inTable: true,
      draw: (page, top, box) =>
        drawLeft(page, text, columnsOf(box).textLeft, top, fonts.regular, DESCRIPTION_SIZE, MUTED),
    }),
  );
  return [...head, ...description];
}

/** The flow of a section: its heading, its positions and its subtotal. */
function sectionFlow(section: DocumentSection, fonts: Fonts, textWidth: number): FlowItem[] {
  // A heading or subtotal label wraps before the amount column, which keeps room for the subtotal.
  const labelWidth = textWidth + SECTION_LABEL_EXTRA;
  const title = oneParagraph(section.title);
  const titleLines = wrap(title, fonts.bold, 10, labelWidth);
  const heading: FlowItem = {
    height: 24 + (titleLines.length - 1) * BODY_LEADING,
    keepWithNext: true,
    bindsNext: true,
    inTable: true,
    draw: (page, top, box) => {
      const columns = columnsOf(box);
      drawLeft(page, section.number, columns.numberLeft, top + 10, fonts.bold, 10);
      titleLines.forEach((line, index) =>
        drawLeft(page, line, columns.textLeft, top + 10 + index * BODY_LEADING, fonts.bold, 10),
      );
    },
  };
  const labelLines = wrap(
    ['Summe', section.number, title].filter(Boolean).join(' '),
    fonts.bold,
    BODY_SIZE,
    labelWidth,
  );
  const subtotal: FlowItem = {
    height: 26 + (labelLines.length - 1) * BODY_LEADING,
    keepWithNext: false,
    inTable: true,
    draw: (page, top, box) => {
      const columns = columnsOf(box);
      drawRule(page, columns.textLeft, columns.amountRight, top + 4);
      labelLines.forEach((line, index) =>
        drawLeft(page, line, columns.textLeft, top + 9 + index * BODY_LEADING, fonts.bold, BODY_SIZE),
      );
      drawRight(
        page,
        formatEuroCents(section.subtotalCents),
        columns.amountRight,
        top + 9,
        fonts.bold,
        BODY_SIZE,
      );
    },
  };
  // The last position travels with the subtotal, so a subtotal never opens a page alone.
  const positions = section.positions.flatMap((position, index) =>
    positionFlow(position, index === section.positions.length - 1, fonts, textWidth),
  );
  return [heading, ...positions, subtotal];
}

function drawTableHeader(page: PDFPage, top: number, box: Box, fonts: Fonts) {
  const columns = columnsOf(box);
  const size = 8;
  drawLeft(page, 'Pos.', columns.numberLeft, top + 2, fonts.bold, size);
  drawLeft(page, 'Bezeichnung', columns.textLeft, top + 2, fonts.bold, size);
  drawRight(page, 'Menge', columns.quantityRight, top + 2, fonts.bold, size);
  drawRight(page, 'Einzelpreis', columns.priceRight, top + 2, fonts.bold, size);
  drawRight(page, 'Gesamt', columns.amountRight, top + 2, fonts.bold, size);
  drawRule(page, box.left, box.right, top + 14);
}
const TABLE_HEADER_HEIGHT = 18;

/** Text paragraphs as one item per line, so they break between any two lines. */
function paragraphFlow(text: string, font: PDFFont, width: number, spaceBefore: number): FlowItem[] {
  if (!text.trim()) return [];
  return wrap(text, font, BODY_SIZE, width).map((line, index) => ({
    height: BODY_LEADING + (index === 0 ? spaceBefore : 0),
    keepWithNext: false,
    inTable: false,
    draw: (page, top, box) =>
      drawLeft(page, line, box.left, top + (index === 0 ? spaceBefore : 0), font, BODY_SIZE),
  }));
}

/** Net, VAT and gross per tax rate and in total, kept together on one page. */
function totalsFlow(totals: DocumentTotals, fonts: Fonts): FlowItem[] {
  const rows = [
    { cells: ['USt.-Satz', 'Netto', 'USt.', 'Brutto'], font: fonts.bold, size: 8 },
    ...totals.byRate.map((rate) => ({
      cells: [
        rate.label ?? formatTaxRate(rate.rateBasisPoints),
        formatEuroCents(rate.netCents),
        formatEuroCents(rate.vatCents),
        formatEuroCents(rate.grossCents),
      ],
      font: fonts.regular,
      size: BODY_SIZE,
    })),
    {
      cells: [
        'Gesamt',
        formatEuroCents(totals.netCents),
        formatEuroCents(totals.vatCents),
        formatEuroCents(totals.grossCents),
      ],
      font: fonts.bold,
      size: BODY_SIZE,
    },
  ];
  return rows.map((row, index) => {
    const isFirst = index === 0;
    const isTotal = index === rows.length - 1;
    const spaceBefore = isFirst ? 14 : isTotal ? 6 : 0;
    return {
      height: spaceBefore + 15,
      // Bound as well as kept, so a longer chain before them, such as a recap, breaks before the totals, never inside.
      keepWithNext: !isTotal,
      bindsNext: !isTotal,
      inTable: false,
      draw: (page, top, box) => {
        const columns = columnsOf(box);
        const rights = [columns.quantityRight, columns.priceRight, columns.amountRight];
        const baseline = top + spaceBefore + 2;
        if (isTotal)
          drawRule(page, columns.textLeft + columns.textWidth / 2, box.right, top + spaceBefore - 2);
        const [label = '', ...amounts] = row.cells;
        drawLeft(page, label, columns.textLeft + columns.textWidth / 2, baseline, row.font, row.size);
        amounts.forEach((amount, cell) =>
          drawRight(page, amount, rights[cell] ?? box.right, baseline, row.font, row.size),
        );
      },
    };
  });
}

function paginate(items: FlowItem[], boxOf: (pageIndex: number) => Box, runningSums: boolean): PlacedPage[] {
  // A break between two table items carries the running sum, at the page's foot and the next page's head.
  const carriesAt = (index: number) =>
    runningSums && Boolean(items[index - 1]?.inTable && items[index]?.inTable);
  const carryBefore = (index: number) =>
    carryOverCents(items.slice(0, index).flatMap((item) => (item.line ? [item.line] : [])));
  const pages: PlacedPage[] = [];
  let start = 0;
  while (start < items.length) {
    const box = boxOf(pages.length);
    let top = box.top;
    let header: number | null = null;
    let photos = 0;
    let end = start;
    for (; end < items.length; end += 1) {
      const item = items[end];
      if (!item) break;
      if (item.photo && ++photos > 2) break;
      const carryIn = end === start && carriesAt(start) ? CARRY_OVER_HEIGHT : 0;
      const headerHeight = item.inTable && header === null ? TABLE_HEADER_HEIGHT + carryIn : 0;
      // Room for the foot's carry-over, should the page end after this item.
      const carryOut = carriesAt(end + 1) ? CARRY_OVER_HEIGHT : 0;
      if (end > start && top + headerHeight + item.height + carryOut > box.bottom) break;
      if (headerHeight) {
        header = top;
        top += headerHeight;
      }
      top += item.height;
    }
    // Move a chain of kept items to the next page with the item they keep with,
    // unless the chain fills the whole page; then it breaks where it must.
    let cut = end;
    if (end < items.length) {
      while (cut > start && items[cut - 1]?.keepWithNext) cut -= 1;
      // A chain longer than a page breaks inside: at the latest point before the
      // overflowing item that splits no bound pair; failing that, the overflowing
      // item takes the item it is bound to along, so no item goes alone.
      if (cut === start) {
        cut = items[end - 1]?.bindsNext && end - 1 > start ? end - 1 : end;
        for (let candidate = end - 1; candidate > start; candidate -= 1) {
          if (!items[candidate - 1]?.bindsNext) {
            cut = candidate;
            break;
          }
        }
      }
    }
    pages.push(
      placeItems(items.slice(start, cut), box.top, {
        in: carriesAt(start) ? carryBefore(start) : null,
        out: cut < items.length && carriesAt(cut) ? carryBefore(cut) : null,
      }),
    );
    start = cut;
  }
  return pages;
}

function placeItems(
  items: FlowItem[],
  top: number,
  carry: { in: number | null; out: number | null },
): PlacedPage {
  const page: PlacedPage = { header: null, carryIn: null, carryOut: null, items: [] };
  let cursor = top;
  for (const item of items) {
    if (item.inTable && page.header === null) {
      page.header = cursor;
      cursor += TABLE_HEADER_HEIGHT;
      if (carry.in !== null) {
        page.carryIn = { top: cursor, cents: carry.in };
        cursor += CARRY_OVER_HEIGHT;
      }
    }
    page.items.push({ item, top: cursor });
    cursor += item.height;
  }
  if (carry.out !== null) page.carryOut = { top: cursor, cents: carry.out };
  return page;
}

type Underlay = { kind: 'page'; page: PDFEmbeddedPage } | { kind: 'image'; image: PDFImage };

async function embedImage(pdf: PDFDocument, image: DocumentImage): Promise<PDFImage> {
  return image.format === 'png' ? pdf.embedPng(image.bytes) : pdf.embedJpg(image.bytes);
}

async function embedStationery(pdf: PDFDocument, file: StationeryFile): Promise<Underlay> {
  if (file.format === 'pdf') {
    const [page] = await pdf.embedPdf(file.bytes, [0]);
    if (!page) throw new Error('document_stationery_without_page');
    return { kind: 'page', page };
  }
  return { kind: 'image', image: await embedImage(pdf, file) };
}

function drawUnderlay(page: PDFPage, underlay: Underlay) {
  const full = { x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT };
  if (underlay.kind === 'page') page.drawPage(underlay.page, full);
  else page.drawImage(underlay.image, full);
}

function letterheadLayout(document: BusinessDocument, fonts: Fonts, box: Box) {
  // A long firm name wraps beside the logo; the address lines follow below it.
  const nameWidth = box.right - box.left - (document.sender.logo ? LOGO_MAX_WIDTH_MM * MM + 5 * MM : 0);
  const nameLines = wrap(document.sender.name, fonts.bold, 13, nameWidth);
  const addressTop = 15 * MM + nameLines.length * 16 + 3;
  const bottom = addressTop + document.sender.addressLines.length * 10.5;
  return { nameLines, addressTop, contentTop: Math.max(45 * MM, bottom + 5 * MM) };
}

/** The plain letterhead: sender name and address top left, the logo top right. */
function drawLetterhead(
  page: PDFPage,
  document: BusinessDocument,
  fonts: Fonts,
  logo: PDFImage | null,
  box: Box,
  { nameLines, addressTop }: ReturnType<typeof letterheadLayout>,
) {
  nameLines.forEach((line, index) => drawLeft(page, line, box.left, 15 * MM + index * 16, fonts.bold, 13));
  document.sender.addressLines.forEach((line, index) =>
    drawLeft(page, line, box.left, addressTop + index * 10.5, fonts.regular, 8, MUTED),
  );
  if (!logo) return;
  const scale = Math.min((LOGO_MAX_WIDTH_MM * MM) / logo.width, (22 * MM) / logo.height, 1);
  const width = logo.width * scale;
  const height = logo.height * scale;
  page.drawImage(logo, { x: box.right - width, y: PAGE_HEIGHT - 12 * MM - height, width, height });
}

/** The address field's lines, each wrapped to the field so a long name or street stays left of the info block. */
function recipientLinesOf(document: BusinessDocument, fonts: Fonts, box: Box): string[] {
  const width = (INFO_BLOCK_LEFT_MM - RECIPIENT_GAP_MM) * MM - box.left;
  return document.recipientLines.flatMap((line) => wrap(line, fonts.regular, BODY_SIZE, width));
}

/**
 * The address field and the info block of the first page (DIN 5008, form B),
 * moved down by `shift` and starting at the content's left edge, so they keep
 * to a stationery page's margins too.
 */
function drawAddressAndInfo(
  page: PDFPage,
  document: BusinessDocument,
  fonts: Fonts,
  box: Box,
  shift: number,
) {
  const returnAddress = [document.sender.name, ...document.sender.addressLines].join(' · ');
  drawLeft(page, returnAddress, box.left, RETURN_ADDRESS_TOP_MM * MM + shift, fonts.regular, 6.5, MUTED);
  recipientLinesOf(document, fonts, box).forEach((line, index) =>
    drawLeft(page, line, box.left, 55 * MM + shift + index * BODY_LEADING, fonts.regular, BODY_SIZE),
  );
  const labelLeft = INFO_BLOCK_LEFT_MM * MM;
  const valueLeft = labelLeft + INFO_LABEL_WIDTH_MM * MM;
  let top = INFO_BLOCK_TOP_MM * MM + shift;
  for (const row of document.metaRows) {
    drawLeft(page, row.label, labelLeft, top, fonts.regular, 8, MUTED);
    const lines = wrap(row.value, fonts.regular, 8, box.right - valueLeft);
    lines.forEach((line, index) => drawLeft(page, line, valueLeft, top + index * 11, fonts.regular, 8));
    top += lines.length * 11 + 2;
  }
}

const INFO_BLOCK_TOP_MM = 50;
/** The least space between the address field and the info block. */
const RECIPIENT_GAP_MM = 5;
/** The least space between the address field or info block and the first page's content. */
const HEAD_GAP_MM = 6;

/**
 * Where the first page's address field and info block end. Many or long info
 * rows, as an invoice may have, reach further down than the usual content top;
 * the content then starts below them instead of under them.
 */
/** The least room the first page keeps below the head for the title and first lines. */
const MIN_FIRST_PAGE_CONTENT_MM = 40;

function headBottom(document: BusinessDocument, fonts: Fonts, box: Box, shift: number): number {
  const valueWidth = box.right - (INFO_BLOCK_LEFT_MM + INFO_LABEL_WIDTH_MM) * MM;
  const infoBottom = document.metaRows.reduce(
    (top, row) => top + wrap(row.value, fonts.regular, 8, valueWidth).length * 11 + 2,
    INFO_BLOCK_TOP_MM * MM + shift,
  );
  const recipientBottom = 55 * MM + shift + recipientLinesOf(document, fonts, box).length * BODY_LEADING;
  return Math.max(infoBottom, recipientBottom) + HEAD_GAP_MM * MM;
}

/** The plain footer: each column's left edge and wrapped lines, and the height they take in millimetres. */
type FooterLayout = { columns: Array<{ left: number; lines: string[] }>; heightMm: number };

const FOOTER_COLUMN_GAP = 10;
/** Small enough that four usual columns (address, contact, register, bank) fit side by side. */
const FOOTER_SIZE = 6.5;
const FOOTER_LEADING = 8.5;

/** The widest a column may be so that all fit: only columns wider than it wrap. */
function footerColumnCap(natural: number[], usable: number): number {
  let remaining = usable;
  const ascending = natural.toSorted((a, b) => a - b);
  for (const [index, width] of ascending.entries()) {
    const left = ascending.length - index;
    if (width * left > remaining) return remaining / left;
    remaining -= width;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * Each column as wide as its longest line, the room left shared out. When the
 * columns do not fit side by side, only the widest ones narrow and wrap, so a
 * short column, an email address or an IBAN usually stays whole.
 */
function footerLayout(columns: string[][], fonts: Fonts): FooterLayout {
  if (columns.length === 0) return { columns: [], heightMm: 0 };
  const left = PLAIN_MARGINS.leftMm * MM;
  const room = PAGE_WIDTH - (PLAIN_MARGINS.leftMm + PLAIN_MARGINS.rightMm) * MM;
  const usable = room - FOOTER_COLUMN_GAP * (columns.length - 1);
  const natural = columns.map((lines) =>
    Math.max(0, ...lines.map((line) => fonts.regular.widthOfTextAtSize(line, FOOTER_SIZE))),
  );
  const total = natural.reduce((sum, width) => sum + width, 0);
  const cap = footerColumnCap(natural, usable);
  const widths =
    total <= usable
      ? natural.map((width) => width + (usable - total) / columns.length)
      : natural.map((width) => Math.min(width, cap));
  let cursor = left;
  const laidOut = columns.map((lines, index) => {
    const width = widths[index] ?? usable;
    const column = {
      left: cursor,
      lines: lines.flatMap((line) => wrap(line, fonts.regular, FOOTER_SIZE, width)),
    };
    cursor += width + FOOTER_COLUMN_GAP;
    return column;
  });
  const tallest = Math.max(...laidOut.map((column) => column.lines.length));
  // The rule, a gap and the lines; never lower than the footer K1 laid out.
  return {
    columns: laidOut,
    heightMm: Math.max(PLAIN_FOOTER_HEIGHT_MM, (8 + tallest * FOOTER_LEADING) / MM),
  };
}

function drawFooter(page: PDFPage, footer: FooterLayout, fonts: Fonts, box: Box) {
  const top = PAGE_HEIGHT - (PLAIN_MARGINS.bottomMm + footer.heightMm) * MM + 4;
  drawRule(page, box.left, box.right, top - 4);
  for (const column of footer.columns) {
    column.lines.forEach((line, index) =>
      drawLeft(page, line, column.left, top + index * FOOTER_LEADING, fonts.regular, FOOTER_SIZE, MUTED),
    );
  }
}

// Glyphs without kerning, ligatures or contextual forms: shaping each string
// tripled the render time of a long offer, and business print needs none of it.
const PLAIN_GLYPHS = {
  kern: false,
  liga: false,
  calt: false,
  ccmp: false,
  locl: false,
  mark: false,
  mkmk: false,
};

/**
 * Whether the renderer can draw the file as a logo (`image`) or as stationery
 * (`page`). pdf-lib embeds lazily, so the check draws the file on a page and
 * saves, as a render does.
 */
export async function canEmbedFile(file: StationeryFile, use: 'image' | 'page'): Promise<boolean> {
  if (file.format === 'pdf' && use === 'image') return false;
  try {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    drawUnderlay(page, await embedStationery(pdf, file));
    await pdf.save();
    return true;
  } catch {
    // A damaged, encrypted, empty or mislabelled file cannot be drawn; the upload refuses it.
    return false;
  }
}

/** Title, opening text, sections, totals and closing text as one flow. */
function documentFlow(
  document: BusinessDocument,
  fonts: Fonts,
  firstBox: Box,
  followingBox: Box,
): FlowItem[] {
  // Lines wrap once, to the narrower of the two page kinds, so a line fits on whichever page it lands.
  const width = Math.min(firstBox.right - firstBox.left, followingBox.right - followingBox.left);
  const textWidth = Math.min(columnsOf(firstBox).textWidth, columnsOf(followingBox).textWidth);
  // A title wider than the page wraps; its lines stay together, and the last keeps the space below.
  const titleLines = wrap(document.title, fonts.bold, 15, width);
  return [
    ...titleLines.map(
      (line, index): FlowItem => ({
        height: index === titleLines.length - 1 ? 26 : 19,
        keepWithNext: index < titleLines.length - 1,
        inTable: false,
        draw: (page, top, box) => drawLeft(page, line, box.left, top, fonts.bold, 15),
      }),
    ),
    ...paragraphFlow(document.openingText, fonts.regular, width, 0),
    { height: 10, keepWithNext: true, bindsNext: true, inTable: false, draw: () => undefined },
    ...document.sections.flatMap((section) => sectionFlow(section, fonts, textWidth)),
    ...(document.runningSums && document.totals && document.sections.length > 1
      ? recapFlow(document.sections, fonts, textWidth)
      : []),
    ...(document.totals ? totalsFlow(document.totals, fonts) : []),
    ...paragraphFlow(document.closingText, fonts.regular, width, 18),
  ];
}

async function embedFonts(pdf: PDFDocument): Promise<Fonts> {
  pdf.registerFontkit(fontkit);
  const [regularBytes, boldBytes] = await loadFontBytes();
  const options = (customName: string) => ({ subset: true, customName, features: PLAIN_GLYPHS });
  return {
    regular: await pdf.embedFont(regularBytes, options('Geist-Regular')),
    bold: await pdf.embedFont(boldBytes, options('Geist-SemiBold')),
  };
}

/** Renders a business document to PDF bytes. */
export async function renderBusinessDocument(document: BusinessDocument): Promise<Uint8Array> {
  return (await drawBusinessDocument(document)).save();
}

/**
 * The drawn document before it is saved, so the e-invoice output
 * (`e-invoice.ts`) adds its PDF/A-3 parts to the same pages.
 */
export async function drawBusinessDocument(document: BusinessDocument): Promise<PDFDocument> {
  const date = new Date(`${document.issuedOn}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) throw new Error('document_date_invalid');
  const { stationery } = document;
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const fonts = await embedFonts(pdf);
  // Stationery carries its own footer, so the plain one exists only without it.
  const footer = footerLayout(stationery ? [] : document.footerColumns, fonts);
  const {
    firstBox: plannedFirstBox,
    followingBox: plannedFollowingBox,
    addressShift,
  } = pageGeometry(
    stationery && {
      firstPage: stationery.firstPage.margins,
      followingPages: stationery.followingPages?.margins ?? null,
    },
    footer.heightMm,
  );
  const letterhead = stationery ? null : letterheadLayout(document, fonts, plannedFirstBox);
  const firstBox = {
    ...plannedFirstBox,
    top: document.blocks
      ? (letterhead?.contentTop ?? (stationery?.firstPage.margins.topMm ?? 0) * MM)
      : Math.max(plannedFirstBox.top, headBottom(document, fonts, plannedFirstBox, addressShift)),
  };
  // The head is drawn on the first page only; one that leaves too little room is refused, never clipped.
  if (firstBox.bottom - firstBox.top < MIN_FIRST_PAGE_CONTENT_MM * MM)
    throw new RangeError('The document head leaves no room for its content.');
  // The following pages' head takes the top of their content box.
  const pageHead = pageHeadLayout(
    document.followingPageHead,
    fonts,
    plannedFollowingBox.right - plannedFollowingBox.left,
  );
  const followingBox = { ...plannedFollowingBox, top: plannedFollowingBox.top + pageHead.height };
  const boxOf = (pageIndex: number) => (pageIndex === 0 ? firstBox : followingBox);
  const firstUnderlay = stationery ? await embedStationery(pdf, stationery.firstPage.file) : null;
  const followingUnderlay = stationery?.followingPages
    ? await embedStationery(pdf, stationery.followingPages.file)
    : null;
  const logo = !stationery && document.sender.logo ? await embedImage(pdf, document.sender.logo) : null;

  const flow = documentFlow(document, fonts, firstBox, followingBox);
  if (document.blocks) {
    const blocks = await blockFlow(pdf, document.blocks, fonts, firstBox, followingBox);
    for (const block of blocks) flow.push(block);
  }
  const pages = paginate(flow, boxOf, document.runningSums === true);
  pages.forEach((placed, pageIndex) => {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    const box = boxOf(pageIndex);
    const underlay = pageIndex === 0 ? firstUnderlay : followingUnderlay;
    if (underlay) drawUnderlay(page, underlay);
    if (pageIndex === 0) {
      if (letterhead) drawLetterhead(page, document, fonts, logo, box, letterhead);
      if (!document.blocks) drawAddressAndInfo(page, document, fonts, box, addressShift);
    } else if (pageHead.lines.length) {
      drawPageHead(page, pageHead.lines, plannedFollowingBox, fonts);
    }
    if (placed.header !== null) drawTableHeader(page, placed.header, box, fonts);
    if (placed.carryIn) drawCarryOver(page, placed.carryIn, 'head', box, fonts);
    for (const { item, top } of placed.items) item.draw(page, top, box);
    if (placed.carryOut) drawCarryOver(page, placed.carryOut, 'foot', box, fonts);
    if (footer.columns.length) drawFooter(page, footer, fonts, box);
    // At the top of the space below the content, clear of the footer's rule.
    const pageNumber = `Seite ${pageIndex + 1} von ${pages.length}`;
    drawRight(page, pageNumber, box.right, box.bottom + 4, fonts.regular, 8);
  });

  pdf.setTitle(document.title);
  pdf.setAuthor(document.sender.name);
  pdf.setLanguage('de-DE');
  pdf.setProducer('WerkFlow');
  pdf.setCreator('WerkFlow');
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  return pdf;
}
