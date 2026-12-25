import { lastMatch, objectStreams, objectText } from '@/lib/pdf/bounded-objects';

// The page count of an uploaded PDF for the page cap (werk-flow/werkflow-planning#534,
// B13), read without a PDF parser (lib/pdf/bounded-objects.ts). It follows the
// page tree as the specification defines it (PDF 32000-1, 7.7.2 and 7.7.3): the
// last trailer's /Root, the catalog's /Pages, that node's /Count. The count is
// the one the file declares, so the page cap is advisory (epic
// werk-flow/werkflow-planning#20, decision 34): the 10 MB file cap bounds
// what is stored, and KI-9's quarantined extractor (B9) enforces its own limit
// before anything reaches a model. A tree the reader cannot follow leaves the
// count unknown.

/** The object number a dictionary entry refers to. */
function reference(text: string | null, key: string): number | null {
  const match = text === null ? null : new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R`).exec(text);
  return match ? Number(match[1]) : null;
}

/**
 * The pages a PDF declares at its page tree's root, or null when the tree
 * cannot be followed. The caller checks the `%PDF-` header first.
 */
export function countPdfPages(bytes: Uint8Array): number | null {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = buffer.toString('latin1');
  // The last trailer, or cross-reference stream, names the catalog of the file's latest revision.
  const root = lastMatch(text, /\/Root\s+(\d+)\s+\d+\s+R/g);
  const streams = objectStreams(buffer, text);
  if (!root || !streams) return null;
  const pages = reference(objectText(text, streams, Number(root[1])), 'Pages');
  const tree = pages === null ? null : objectText(text, streams, pages);
  const value = Number((tree === null ? null : /\/Count\s+(\d+)/.exec(tree))?.[1] ?? 0);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
