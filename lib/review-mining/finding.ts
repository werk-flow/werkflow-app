// One review finding as the mistake-mining skill reads it (.claude/skills/mistake-mining/SKILL.md).
// The collector writes these rows to a file outside the repository; the repository holds parsers
// only, never finding text.

export type FindingSource = 'coderabbit' | 'greptile' | 'sol';

/**
 * What became of a finding. `fixed` and `accepted` are kept: the mistake was real. `declined` was
 * answered as false or out of scope. `open` has no answer and an unresolved thread. `unknown` has
 * an answer no rule reads, a resolved thread without an answer, or no thread at all.
 */
export type Disposition = 'fixed' | 'accepted' | 'declined' | 'open' | 'unknown';

export type FindingRow = {
  pr: number;
  prState: 'merged' | 'closed';
  source: FindingSource;
  findingId: string;
  severity: string | null;
  file: string | null;
  line: number | null;
  claim: string;
  disposition: Disposition;
  /** Whether the finding's review thread is resolved; null without a thread. */
  threadResolved: boolean | null;
  fixCommit: string | null;
  url: string;
};

export const KEPT_DISPOSITIONS: readonly Disposition[] = ['fixed', 'accepted'];

const DECLINED =
  /^(declin|dismiss|disagree|disput|reject|refus|not (a bug|an issue|fixed|changed|applicable|needed|done|accepted|valid)|no change|won'?t|false|kept as is|left as is|leave as is|out of scope|intentional|by design|deliberate|wontfix|n\/a)/;
const FIXED =
  /^(fixed|repaired|fix landed|addressed|done|applied|changed|updated|added|removed|implemented|restored|moved|renamed|replaced|rewritten|tightened|narrowed|split)/;
const ACCEPTED =
  /^(accepted|agreed|agree\b|resolved|partly|partially|valid|good catch|confirmed|follow-up|followup)/;

/** Drops the agent banner, quote markers, emphasis and a leading id or severity from an answer. */
function answerHead(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*>\s?/, ''))
    .filter((line) => !/^\s*\[!NOTE\]/.test(line) && !/responding on behalf of/i.test(line))
    .join(' ')
    .replace(/[*_`]/g, '')
    .replace(/^[\s\-–—:.,|]*(S\d+(\s*(,|and)\s*S\d+)*)?\s*(\[[a-z]+\]|\([a-z ,]+\))?[\s\-–—:.,|]*/i, '')
    .trim()
    .toLowerCase();
}

// An answer that says the finding is still unsettled.
const UNSETTLED = /^(still open|open\b|unresolved|not (yet )?(addressed|resolved))/;
// An outcome inside the text, as "the guard: fixed with …"; the first wins.
const OUTCOME_WORD =
  /\b(not (?:yet )?(?:addressed|resolved)|still open|unresolved|not (?:yet )?(?:fixed|accepted)|unfixed|declined|dismissed|disagreed?|disputed|rejected|fixed|repaired|resolved|accepted)\b/;

function openingOutcome(head: string): Disposition | 'unsettled' | null {
  if (UNSETTLED.test(head)) return 'unsettled';
  if (DECLINED.test(head)) return 'declined';
  if (FIXED.test(head)) return 'fixed';
  return ACCEPTED.test(head) ? 'accepted' : null;
}

function outcomeWord(head: string): Disposition | 'unsettled' | null {
  const word = OUTCOME_WORD.exec(head)?.[1];
  if (!word) return null;
  if (UNSETTLED.test(word)) return 'unsettled';
  if (/^(fixed|repaired)$/.test(word)) return 'fixed';
  return /^(resolved|accepted)$/.test(word) ? 'accepted' : 'declined';
}

/**
 * Reads a reply or a ledger outcome by its opening words, then by the words after a leading label
 * ("should: not resolved"), then by its first outcome word; `unsettled` when it says still open.
 */
export function outcomeOf(text: string): Disposition | 'unsettled' | null {
  const head = answerHead(text);
  return openingOutcome(head) ?? openingOutcome(head.replace(/^[^:]{1,40}:\s*/, '')) ?? outcomeWord(head);
}

/** The outcome as a disposition; null when none reads or it is unsettled. */
export function dispositionOf(text: string): Disposition | null {
  const found = outcomeOf(text);
  return found === 'unsettled' ? null : found;
}

/** The first abbreviated or full commit hash the text names, as in "Fixed in `e89d68374`". */
export function commitNamedIn(text: string): string | null {
  for (const match of text.matchAll(/(?<![0-9a-z/])([0-9a-f]{7,40})(?![0-9a-z])/gi)) {
    const candidate = match[1] ?? '';
    if (/[a-f]/i.test(candidate) && /\d/.test(candidate)) return candidate.toLowerCase();
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', '#39': "'", quot: '"' };

/** Plain text of a review comment: no HTML comments, tags or collapsed sections. */
function plainText(markdown: string): string {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<details>[\s\S]*?<\/details>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|#39|quot);/g, (_, name: string) => ENTITIES[name] ?? '');
}

const SEVERITY = /\b(Critical|Major|Minor|Trivial|Nitpick|P0|P1|P2|P3)\b/;
// A line that opens with a severity label, as "**Minor** · **Functional Correctness**".
const SEVERITY_LINE = /^\W*(Critical|Major|Minor|Trivial|Nitpick|P[0-3])\b/;

/** The vendor's severity label in the first lines of a finding, as CodeRabbit's "Minor". */
export function vendorSeverity(markdown: string): string | null {
  const head = plainText(markdown).slice(0, 400);
  return SEVERITY.exec(head)?.[1]?.toLowerCase() ?? null;
}

const CLAIM_LIMIT = 400;
// Bold labels a vendor sets above the headline.
const LABEL = /^\*\*(unverified finding|potential issue|refactor suggestion|verification agent)\*\*$/i;

/** The finding's headline: its first bold line that is not a label, else its first line. */
export function vendorClaim(markdown: string): string {
  const lines = plainText(markdown)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const ordinary = lines.filter(
    (line) => !/[·|]/.test(line) && !SEVERITY_LINE.test(line) && !LABEL.test(line),
  );
  // A security finding opens with its category in bold, then "**Reachability:** …"; the headline follows.
  const headline = ordinary.find(
    (line, index) =>
      /^\*\*[^*].*\*\*[.:]?$/.test(line) && !ordinary[index + 1]?.startsWith('**Reachability:**'),
  );
  const chosen = headline ?? ordinary[0] ?? '';
  return chosen.replace(/\*\*/g, '').slice(0, CLAIM_LIMIT);
}
