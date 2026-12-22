// The findings of astra-loop, sol-loop until 2026-12-22, on one pull request, read from its ledger
// (.claude/skills/astra-loop/SKILL.md):
// the ledger table in the PR body and `S<n>` lines in the body or in the author's round comments.
// Ledgers differ in their columns, so a column is found by its header word.
import { commitNamedIn, dispositionOf, type FindingRow, outcomeOf } from './finding';
import type { PullContext } from './vendor-findings';

type LedgerEntry = {
  id: string;
  severity: string | null;
  claim: string;
  outcome: string;
};

// A place a claim names, as "lib/a.ts:42".
const PLACE = /([\w./()[\]@-]+\.\w+):(\d+)/;
const SOL_ID = /^\**(S\d+)\**(?:[:.]\s*|\s+|$)(.*)$/;
const SEVERITY_WORD = /\b(blocker|should|nit)\b/i;

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

const isSeparator = (line: string): boolean => /^\|?\s*:?-{3,}/.test(line.trim());

function column(header: readonly string[], words: RegExp): number {
  return header.findIndex((cell) => words.test(cell.toLowerCase()));
}

function tableEntry(header: readonly string[], row: readonly string[]): LedgerEntry | null {
  const idCell = row.findIndex((cell, index) => index < 2 && SOL_ID.test(cell));
  if (idCell < 0) return null;
  const [, id = '', rest = ''] = SOL_ID.exec(row[idCell] ?? '') ?? [];
  const severityCell = row[column(header, /sev/)] ?? '';
  const findingColumn = column(header, /finding|claim|issue/);
  const outcome = row[column(header, /outcome|disposition|status|result|answer/)] ?? '';
  const claim = findingColumn >= 0 && findingColumn !== idCell ? (row[findingColumn] ?? '') : rest;
  return {
    id,
    severity: SEVERITY_WORD.exec(severityCell)?.[1]?.toLowerCase() ?? null,
    claim: claim || outcome,
    outcome,
  };
}

function tableEntries(lines: readonly string[]): LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  let header: string[] | null = null;
  lines.forEach((line, index) => {
    if (!line.trim().startsWith('|')) {
      header = null;
      return;
    }
    if (isSeparator(line)) return;
    if (header === null) {
      if (isSeparator(lines[index + 1] ?? '')) header = cells(line);
      return;
    }
    const entry = tableEntry(header, cells(line));
    if (entry) entries.push(entry);
  });
  return entries;
}

// "- S1 [nit], declined: …", "S2 and S4 resolved at Tier 2.", "  - S10: …", after emphasis is dropped.
const LIST_LINE =
  /^(\s*)(?:[-*]|\d+\.)?\s*(S\d+(?:(?:\s*,\s*|\s+and\s+)S\d+)*)\s*(?:\[(\w+)\]|\((\w+)\))?\s*[,:.]?\s*(.*)$/;
// A group's heading, whose label is the outcome of the ids on its line and the lines nested under it:
// "- **Declined:** S12, second half." or "- **Disputed, for the lead:**".
const GROUP_HEADING = /^(\s*)(?:[-*]\s*)?\*\*([^*]+?)\*\*:?\s*(.*)$/;

type Group = { indent: number; label: string };

function listEntry(match: RegExpExecArray, group: Group | null): LedgerEntry[] {
  const [, indent = '', ids = '', bracket, paren, text = ''] = match;
  // "[nit]", "(should)", or a leading word as in "S1 blocker (…): fixed".
  const label = bracket ?? paren ?? /^(blocker|should|nit)\b/i.exec(text)?.[1] ?? '';
  const severity = SEVERITY_WORD.exec(label)?.[1]?.toLowerCase() ?? null;
  const nested = group !== null && indent.length > group.indent;
  const outcome = nested && !outcomeOf(text) ? `${group.label}: ${text}` : text;
  return ids.split(/\s*,\s*|\s+and\s+/).map((id) => ({ id, severity, claim: text, outcome }));
}

function listEntries(lines: readonly string[]): LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  let group: Group | null = null;
  for (const raw of lines) {
    if (raw.trim().startsWith('|')) continue;
    const heading = GROUP_HEADING.exec(raw);
    if (heading && !/^S\d+\b/.test(heading[2] ?? '')) {
      const [, indent = '', label = '', rest = ''] = heading;
      group = { indent: indent.length, label: label.replace(/:$/, '') };
      const inline = LIST_LINE.exec(`${' '.repeat(group.indent + 1)}${rest}`);
      if (inline) entries.push(...listEntry(inline, group));
      continue;
    }
    const match = LIST_LINE.exec(raw.replace(/\*\*/g, ''));
    if (match) entries.push(...listEntry(match, group));
    else if (raw.trim() && group && raw.search(/\S/) <= group.indent) group = null;
  }
  return entries;
}

/**
 * One row per Sol finding id on the pull request. `texts` are the PR body first, then the
 * author's comments in order; `url` is the PR's address.
 */
export function solFindings(context: PullContext, url: string, texts: readonly string[]): FindingRow[] {
  const best = new Map<string, LedgerEntry>();
  for (const text of texts) {
    const lines = text.split('\n');
    for (const entry of [...tableEntries(lines), ...listEntries(lines)]) {
      const held = best.get(entry.id);
      // A later stated outcome, settled or still open, replaces an earlier one; the first entry names the finding.
      const outcome =
        held && outcomeOf(held.outcome) !== null && outcomeOf(entry.outcome) === null ? held : entry;
      best.set(entry.id, {
        ...outcome,
        claim: held?.claim || entry.claim,
        severity: held?.severity ?? entry.severity,
      });
    }
  }
  return [...best.values()]
    .sort((left, right) => Number(left.id.slice(1)) - Number(right.id.slice(1)))
    .map((entry) => ({
      ...context,
      source: 'sol',
      findingId: entry.id,
      severity: entry.severity,
      file: PLACE.exec(entry.claim)?.[1] ?? null,
      line: Number(PLACE.exec(entry.claim)?.[2]) || null,
      claim: entry.claim.slice(0, 400),
      disposition: dispositionOf(entry.outcome) ?? 'unknown',
      threadResolved: null,
      fixCommit: commitNamedIn(entry.outcome),
      url,
    }));
}

/** Whether a PR body carries the loop's PR line with a round, or a heading that names the loop, by either name; only then is its ledger read. */
export function namesSolRounds(body: string): boolean {
  return /Reviewed with (?:sol|astra)-loop:\s*[1-9]|^#{1,6} .*(?:sol|astra)-loop/im.test(body);
}

// A finding id (`S3`, `WF-01`) and a count of findings in prose ("Round 2 found two nits").
const FINDING_ID = /\bS\d+\b|\b[A-Z]{1,3}-\d{2}\b/g;
const PROSE_COUNT =
  /\b(a|an|one|two|three|four|five|six|seven|eight|nine|\d+) (blockers?|nits?|findings?|shoulds?)\b/i;

/** Whether a ledger's texts name a finding id no rule read, or count findings in prose, which may hide some without an id. */
export function solLedgerUnread(texts: readonly string[], readIds: ReadonlySet<string>): boolean {
  const text = texts.join('\n');
  return (text.match(FINDING_ID) ?? []).some((id) => !readIds.has(id)) || PROSE_COUNT.test(text);
}
