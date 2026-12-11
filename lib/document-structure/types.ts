// The layout a document extractor yields: pages of blocks of lines of words,
// each with a box in points (PDF) or pixels (image). Raw word text lives only
// in memory; nothing writes it before redaction.

/** [x0, y0, x1, y1], origin top left. */
export type PageBox = readonly [number, number, number, number];

export type ExtractedWord = { text: string; box: PageBox; confidence: number | null };

export type Line = { words: ExtractedWord[] };

export type Block = { lines: Line[] };

/**
 * How an OCR page was turned upright: the clockwise rotation, OSD's confidence
 * in it (null when OSD gave none or chose another), whether OSD's answer stood
 * or all four rotations were read, and whether the chosen reading had its
 * contrast raised, or raising it was needed but failed.
 */
export type OcrPage = {
  rotation: number;
  rotationConfidence: number | null;
  rotationChosenBy: 'osd' | 'trial';
  contrast: 'unchanged' | 'raised' | 'failed';
};

export type Page = { number: number; width: number; height: number; blocks: Block[]; ocr: OcrPage | null };

export type ExtractedDocument = { kind: 'pdf' | 'image'; pages: Page[] };

export function boxOf(boxes: readonly PageBox[]): PageBox {
  return [
    Math.min(...boxes.map((box) => box[0])),
    Math.min(...boxes.map((box) => box[1])),
    Math.max(...boxes.map((box) => box[2])),
    Math.max(...boxes.map((box) => box[3])),
  ];
}
