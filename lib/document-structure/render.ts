import type { DocumentStructure } from './analyze';
import type { ImageMagickFailure } from './imagemagick-failure';
import type { WithheldFinding } from './withheld';

// The files the owner reviews and copies: structure.json and redacted.txt per
// document, summary.md across all. They hold only redacted tokens, counts,
// rounded positions and allow-list words.

export type DocumentOutcome =
  | { id: string; status: 'ok'; structure: DocumentStructure }
  | { id: string; status: 'failed'; step: string; exitCode: number | null; failure?: ImageMagickFailure }
  | { id: string; status: 'withheld'; findings: WithheldFinding[] };

/** A failed document as the console and summary.md name it: the step, its exit code and, for ImageMagick, the class of its error. */
export function failedDocumentText(outcome: Extract<DocumentOutcome, { status: 'failed' }>): string {
  const exit = `exit ${outcome.exitCode ?? '?'}`;
  return `${outcome.step} failed (${outcome.failure === undefined ? exit : `${exit}, ${outcome.failure}`})`;
}

// An integer stays as it is: multiplied by 1000 above 2^53 / 1000 it would lose digits.
const roundedInSafeRange = (value: number) =>
  Number.isInteger(value) ? value : Math.round(value * 1000) / 1000;

/**
 * Every number as structure.json writes it: held within the safe integers,
 * a fraction rounded to three decimals, so it never takes an exponent. The
 * self-check reads „0.0645161290“ or „1.012345678e+21“ as a phone number;
 * one needs a 0 or + before eight digits in a row, and an integer part never
 * starts with 0.
 */
const boundedNumber = (_key: string, value: unknown): unknown =>
  typeof value === 'number'
    ? roundedInSafeRange(Math.min(Math.max(value, Number.MIN_SAFE_INTEGER), Number.MAX_SAFE_INTEGER))
    : value;

export function structureJson(id: string, structure: DocumentStructure): string {
  const { kind, pages, words, keptShare, typeGuess, ocr, fields, tables } = structure;
  // One block per line keeps the file readable without printing boxes vertically.
  const blockLines = structure.blocks
    .map((block) => `    ${JSON.stringify(block, boundedNumber)}`)
    .join(',\n');
  const head = JSON.stringify(
    { id, kind, pages, words, keptShare, typeGuess, ocr, fields, tables },
    boundedNumber,
    2,
  ).replace(/\n}$/, '');
  return `${head},\n  "blocks": [\n${blockLines}\n  ]\n}\n`;
}

/** The kinds of a withheld document's findings, sorted, each once. */
export function withheldKinds(findings: readonly WithheldFinding[]): string {
  return [...new Set(findings.map((finding) => finding.kind))].sort().join(', ');
}

const structurePercent = (share: number) => `${Math.round(share * 100)} %`;

function documentRow(outcome: DocumentOutcome): string {
  if (outcome.status === 'failed')
    return `| ${outcome.id} | – | – | – | – | – | – | ${failedDocumentText(outcome)} |`;
  if (outcome.status === 'withheld')
    return `| ${outcome.id} | – | – | – | – | – | – | withheld: self-check found ${withheldKinds(outcome.findings)} |`;
  const { structure } = outcome;
  const ocr = structure.ocr;
  const confidence = ocr === null ? '–' : `${ocr.meanConfidence ?? '?'} / ${ocr.medianConfidence ?? '?'}`;
  const rotation =
    ocr === null
      ? ''
      : `, rotated ${ocr.pages.map((page) => `${page.rotation}°${page.rotationChosenBy === 'trial' ? ' (tried all four)' : ''}${page.contrast === 'unchanged' ? '' : ` (contrast ${page.contrast})`}`).join(' ')}`;
  return (
    `| ${outcome.id} | ${structure.kind} | ${structure.typeGuess.type} (${structure.typeGuess.score}) | ` +
    `${structure.pages} | ${structure.words} | ${structurePercent(structure.keptShare)} | ${confidence} | ok${rotation} |`
  );
}

const CHECKLIST = `## Before you copy this folder

1. Open every \`doc-NNN/redacted.txt\`. A word outside square brackets is on the reviewed allow-list. Look for one that is a person, company, street or place in its context ("Herr Wasser"). If you find one, copy nothing and report the document id, the line and that word; an allow-list word is public already.
2. Every \`[CODE:…]\` holds only A, 9 and punctuation. Every number is a placeholder.
3. In \`structure.json\`, field labels and table columns are allow-list words or placeholders.
4. The file \`<this folder>.index.tsv\` beside this folder maps doc-NNN to the file names. It stays on this computer. Never copy it.
5. Copy only this folder.
`;

/** summary.md: one table of all documents, the union of field labels, and the owner's checklist. */
export function summaryMarkdown(
  outcomes: readonly DocumentOutcome[],
  unsupported: ReadonlyMap<string, number>,
): string {
  const labels = new Map<string, { documents: number; count: number }>();
  for (const outcome of outcomes) {
    if (outcome.status !== 'ok') continue;
    for (const field of outcome.structure.fields) {
      const entry = labels.get(field.label) ?? { documents: 0, count: 0 };
      labels.set(field.label, { documents: entry.documents + 1, count: entry.count + field.count });
    }
  }
  const unsupportedText =
    unsupported.size === 0
      ? 'none'
      : [...unsupported].map(([extension, count]) => `${count} × ${extension}`).join(', ');
  return [
    '# Document structure probe',
    '',
    `${outcomes.length} documents read. Unsupported files, not read: ${unsupportedText}.`,
    '',
    '| Document | Kind | Type guess (score) | Pages | Words | Kept verbatim | OCR confidence (mean / median) | Result |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...outcomes.map(documentRow),
    '',
    '## Field labels',
    '',
    '| Label | Documents | Occurrences |',
    '| --- | --- | --- |',
    ...[...labels]
      .sort(([first], [second]) => first.localeCompare(second, 'de'))
      .map(([label, { documents, count }]) => `| ${label} | ${documents} | ${count} |`),
    '',
    CHECKLIST,
  ].join('\n');
}
