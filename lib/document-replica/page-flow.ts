import type { PdfPage, PdfText } from '@/lib/document-structure/pdf-writer';

// Rows of text flowed down pages: a row that does not fit starts a new page,
// whose repeated header (and an optional carry-over such as an Übertrag) the
// document supplies. Positions are in points from the top-left corner.

type Cell = readonly [x: number, text: string];

export type FlowRow = { cells: readonly Cell[]; size?: number; advance?: number };

export const A4_PORTRAIT = { width: 595, height: 842 } as const;

/** Approximate Helvetica width: digits and most letters are about 0.55 em wide. */
export function rightAligned(right: number, text: string, size = 9): Cell {
  return [Math.round(right - text.length * size * 0.55), text];
}

/** A row of cells in the default size. */
export const cellsRow = (...cells: readonly Cell[]): FlowRow => ({ cells });

export const textRow = (x: number, text: string, size?: number): FlowRow =>
  size === undefined ? { cells: [[x, text]] } : { cells: [[x, text]], size };

type PageBreak = { footer: readonly FlowRow[]; header: readonly FlowRow[] };

type FlowOptions = {
  width: number;
  height: number;
  top: number;
  bottom: number;
  /** Rows at the top of every page after the first. */
  pageHeader?: () => readonly FlowRow[];
  /** Asked at each break: rows below the old page's last row, and rows after the new page's header. */
  onBreak?: () => PageBreak;
};

export type PageFlow = {
  /** Places the rows together on one page, starting a new page first when they do not fit. */
  block: (rows: readonly FlowRow[]) => void;
  gap: (points: number) => void;
  newPage: () => void;
  /** The pages, each with the texts `decorate` adds for its number and the page count. */
  finish: (decorate?: (pageNumber: number, pageCount: number) => readonly PdfText[]) => PdfPage[];
};

const advanceOf = (row: FlowRow) => row.advance ?? (row.size ?? 9) + 4;

export function createPageFlow(options: FlowOptions): PageFlow {
  const pages: PdfText[][] = [[]];
  let y = options.top;
  const place = (row: FlowRow) => {
    const size = row.size ?? 9;
    const page = pages.at(-1) ?? [];
    for (const [x, text] of row.cells) page.push({ x, y, size, text });
    y += advanceOf(row);
  };
  const startPage = (pageBreak: PageBreak) => {
    pageBreak.footer.forEach(place);
    pages.push([]);
    y = options.top;
    options.pageHeader?.().forEach(place);
    pageBreak.header.forEach(place);
  };
  return {
    block: (rows) => {
      const needed = rows.reduce((sum, row) => sum + advanceOf(row), 0);
      if (y + needed > options.bottom && y > options.top)
        startPage(options.onBreak?.() ?? { footer: [], header: [] });
      rows.forEach(place);
    },
    gap: (points) => {
      y += points;
    },
    newPage: () => startPage({ footer: [], header: [] }),
    finish: (decorate) =>
      pages.map((texts, index) => ({
        width: options.width,
        height: options.height,
        texts: [...texts, ...(decorate?.(index + 1, pages.length) ?? [])],
      })),
  };
}
