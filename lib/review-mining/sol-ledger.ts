// Sol's findings on one pull request, read from the sol-loop ledger (.claude/skills/sol-loop/SKILL.md):
// the ledger table in the PR body and `S<n>` lines in the body or in the author's round comments.
// Ledgers differ in their columns, so a column is found by its header word.
import { commitNamedIn, dispositionOf, type FindingRow } from './finding';
import type { PullContext } from './vendor-findings';

type LedgerEntry = {
  id: string;
  severity: string | null;
  claim: string;
  outcome: string;
  fromTable: boolean;
};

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
    fromTable: true,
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
  const outcome = nested && !dispositionOf(text) ? `${group.label}: ${text}` : text;
  return ids
    .split(/\s*,\s*|\s+and\s+/)
    .map((id) => ({ id, severity, claim: text, outcome, fromTable: false }));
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

/** A table row wins over a list line, a known outcome over an unknown one, an earlier entry over a later one. */
function rank(entry: LedgerEntry): number {
  return (entry.fromTable ? 2 : 0) + (dispositionOf(entry.outcome) ? 1 : 0);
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
      if (!held || rank(entry) > rank(held)) best.set(entry.id, entry);
      else if (!held.severity && entry.severity) held.severity = entry.severity;
    }
  }
  return [...best.values()]
    .sort((left, right) => Number(left.id.slice(1)) - Number(right.id.slice(1)))
    .map((entry) => ({
      ...context,
      source: 'sol',
      findingId: entry.id,
      severity: entry.severity,
      file: null,
      line: null,
      claim: entry.claim.slice(0, 400),
      disposition: dispositionOf(entry.outcome) ?? 'unknown',
      threadResolved: null,
      fixCommit: commitNamedIn(entry.outcome),
      url,
    }));
}

/**
 * Whether the body names sol-loop rounds that found something: an `S<n>` id, or a count of
 * blockers, nits or findings in prose ("Round 1 found two nits"). "Approved (no findings)" is not.
 */
export function namesSolFindings(body: string): boolean {
  return (
    /Reviewed with sol-loop:\s*[1-9]/i.test(body) &&
    /\bS\d+\b|\b(blockers?|nits?)\b|\b(one|two|three|four|five|six|seven|eight|nine|\d+) (findings?|shoulds?)\b/i.test(
      body,
    )
  );
}
