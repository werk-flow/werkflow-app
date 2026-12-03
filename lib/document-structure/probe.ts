import { existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { selfCheckOutput } from '../export-profile/output-safety';
import { analyzeDocument } from './analyze';
import { extractImage, extractPdf, type Extraction } from './extract';
import { structureJson, summaryMarkdown, type DocumentOutcome } from './render';

// Runs the structure probe over a folder of documents. Output documents are
// named doc-NNN in the stable order of their relative paths, never by file
// name; the name index goes beside the output folder, never into it.

type DocumentKind = 'pdf' | 'image';

export type Extractor = (file: string, kind: DocumentKind) => Extraction;

const KINDS: Readonly<Record<string, DocumentKind>> = {
  '.pdf': 'pdf',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.png': 'image',
};

// Only these are named in the summary; any other extension could be a word from a file name.
const KNOWN_EXTENSIONS = new Set(
  '.heic .heif .tif .tiff .gif .bmp .webp .doc .docx .xls .xlsx .odt .ods .txt .rtf .eml .msg .zip .csv .xml .html .htm .json'.split(
    ' ',
  ),
);

/** Every regular file below a folder; links are not followed. */
export function filesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) return filesUnder(path);
    return stat.isFile() ? [path] : [];
  });
}

export function indexPathFor(output: string): string {
  return `${output.replace(/[/\\]+$/, '')}.index.tsv`;
}

const extractDocument: Extractor = (file, kind) => (kind === 'pdf' ? extractPdf(file) : extractImage(file));

// Placeholders are the probe's own text: a [CODE:…] shape such as AA99AAAA9999
// must not read as an IBAN to the self-check.
const withoutPlaceholders = (text: string) => text.replace(/\[(?:CODE:[^\]\n]*|[A-Z?]+(?:-\d+)?)\]/g, '[]');

export type ProbeResult = {
  outcomes: DocumentOutcome[];
  unsupported: Map<string, number>;
  indexPath: string;
};

/** Probes every document under `input` into the empty or new folder `output`. */
export function runProbe(input: string, output: string, extract: Extractor = extractDocument): ProbeResult {
  const indexPath = indexPathFor(output);
  if (existsSync(indexPath)) throw new Error('structure probe: the index file exists already');
  const documents: { file: string; kind: DocumentKind }[] = [];
  const unsupported = new Map<string, number>();
  for (const file of filesUnder(input).sort((first, second) =>
    first < second ? -1 : first > second ? 1 : 0,
  )) {
    const extension = extname(file).toLowerCase();
    const kind = KINDS[extension];
    if (kind !== undefined) documents.push({ file, kind });
    else {
      const label = KNOWN_EXTENSIONS.has(extension) ? extension : '(other)';
      unsupported.set(label, (unsupported.get(label) ?? 0) + 1);
    }
  }
  // Reserved before anything is written: a second run on the same folder stops here.
  mkdirSync(dirname(indexPath), { recursive: true });
  writeFileSync(indexPath, '', { flag: 'wx', mode: 0o600 });
  mkdirSync(output, { recursive: true });
  const outcomes = documents.map(({ file, kind }, index): DocumentOutcome => {
    const id = `doc-${String(index + 1).padStart(3, '0')}`;
    const extraction = extract(file, kind);
    if (!extraction.ok) return { id, status: 'failed', step: extraction.step, exitCode: extraction.exitCode };
    const structure = analyzeDocument(extraction.document);
    const files = [
      { file: 'structure.json', text: structureJson(id, structure) },
      { file: 'redacted.txt', text: structure.redactedText },
    ];
    const findings = selfCheckOutput(
      files.map(({ file: name, text }) => ({ file: name, text: withoutPlaceholders(text) })),
    );
    if (findings.length > 0)
      return { id, status: 'withheld', kinds: [...new Set(findings.map((finding) => finding.kind))].sort() };
    mkdirSync(join(output, id));
    for (const { file: name, text } of files) writeFileSync(join(output, id, name), text);
    return { id, status: 'ok', structure };
  });
  writeFileSync(join(output, 'summary.md'), summaryMarkdown(outcomes, unsupported));
  const index = documents.map(({ file }, position) => {
    const name = relative(input, file).replace(/[\p{C}]/gu, '?');
    return `${outcomes[position]?.id ?? '?'}\t${name}\n`;
  });
  writeFileSync(indexPath, index.join(''), { mode: 0o600 });
  return { outcomes, unsupported, indexPath };
}
