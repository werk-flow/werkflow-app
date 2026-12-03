// The layout a document extractor yields: pages of blocks of lines of words,
// each with a box in points (PDF) or pixels (image). Raw word text lives only
// in memory; nothing writes it before redaction.

/** [x0, y0, x1, y1], origin top left. */
export type Box = readonly [number, number, number, number];

export type Word = { text: string; box: Box; confidence: number | null };

export type Line = { words: Word[] };

export type Block = { lines: Line[] };

export type OcrPage = { rotation: number; rotationConfidence: number | null };

export type Page = { number: number; width: number; height: number; blocks: Block[]; ocr: OcrPage | null };

export type ExtractedDocument = { kind: 'pdf' | 'image'; pages: Page[] };

export function boxOf(boxes: readonly Box[]): Box {
  return [
    Math.min(...boxes.map((box) => box[0])),
    Math.min(...boxes.map((box) => box[1])),
    Math.max(...boxes.map((box) => box[2])),
    Math.max(...boxes.map((box) => box[3])),
  ];
}
