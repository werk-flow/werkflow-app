import { selfCheckOutput } from '../export-profile/output-safety';
import type { PersonalDataKind } from '../export-profile/personal-data';
import { characterShape } from './redact';

// The last check before a document's output is written. A finding the owner
// may relay names the file, the kind and the match as a masked shape, never
// the matched text.

/** A self-check finding as the owner may relay it: its file, kind, match shape, lines and occurrences. */
export type WithheldFinding = {
  file: string;
  kind: PersonalDataKind;
  shape: string;
  lines: number[];
  count: number;
};

// Placeholders are the probe's own text: a [CODE:…] shape such as AA99AAAA9999
// must not read as an IBAN to the self-check.
const withoutPlaceholders = (text: string) => text.replace(/\[(?:CODE:[^\]\n]*|[A-Z?]+(?:-\d+)?)\]/g, '[]');

const SHAPE_LENGTH = 40;

/**
 * What the self-check finds in a document's output files, each distinct
 * file, kind and match shape once with every line it is on and how often
 * it occurs. The shape tells
 * only which characters are letters, digits or punctuation, so the owner can
 * relay it.
 */
export function withheldFindings(files: readonly { file: string; text: string }[]): WithheldFinding[] {
  const checked = files.map(({ file, text }) => ({ file, text: withoutPlaceholders(text) }));
  const lines = new Map(checked.map(({ file, text }) => [file, text.split('\n')]));
  const findings = new Map<string, WithheldFinding>();
  for (const finding of selfCheckOutput(checked)) {
    const line = (lines.get(finding.file)?.[finding.line - 1] ?? '').normalize('NFC');
    for (const { column, length } of finding.matches) {
      const shape = characterShape(line.slice(column, column + length));
      const capped = shape.length > SHAPE_LENGTH ? `${shape.slice(0, SHAPE_LENGTH)}…` : shape;
      const key = JSON.stringify([finding.file, finding.kind, capped]);
      const entry = findings.get(key) ?? {
        file: finding.file,
        kind: finding.kind,
        shape: capped,
        lines: [],
        count: 0,
      };
      if (!entry.lines.includes(finding.line)) entry.lines.push(finding.line);
      entry.count += 1;
      findings.set(key, entry);
    }
  }
  return [...findings.values()];
}
