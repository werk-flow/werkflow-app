// CodeRabbit's and Greptile's findings on one pull request: their inline review threads with the
// author's answer, and the findings CodeRabbit puts only in a review's body (outside the diff,
// nitpicks, "Additional comments").
import {
  commitNamedIn,
  type Disposition,
  dispositionOf,
  type FindingRow,
  type FindingSource,
  vendorClaim,
  vendorSeverity,
} from './finding';

export type ReviewComment = {
  id: number;
  inReplyToId: number | null;
  author: string;
  body: string;
  path: string | null;
  line: number | null;
  url: string;
  createdAt: string;
};

export type ReviewBody = { id: number; author: string; body: string; url: string };

export type PullContext = { pr: number; prState: FindingRow['prState'] };

const VENDOR_ACCOUNTS: ReadonlyArray<[RegExp, FindingSource]> = [
  [/^coderabbitai(\[bot\])?$/, 'coderabbit'],
  [/^greptile-apps(\[bot\])?$/, 'greptile'],
];

/** The review vendor an account belongs to, or null for a person or another bot. */
export function vendorOf(author: string): FindingSource | null {
  return VENDOR_ACCOUNTS.find(([account]) => account.test(author))?.[1] ?? null;
}

const isBot = (author: string): boolean => author.endsWith('[bot]');

/** The finding's fate from the vendor's own "Addressed in commit" mark and the people's replies. */
function threadOutcome(
  root: ReviewComment,
  replies: readonly ReviewComment[],
  resolved: boolean | null,
): { disposition: Disposition; fixCommit: string | null } {
  const addressed = /Addressed in commits? `?([0-9a-f]{7,40})/i.exec(root.body)?.[1] ?? null;
  const human = replies.filter((reply) => !isBot(reply.author));
  let answer: { disposition: Disposition; text: string } | null = null;
  for (const reply of human) {
    const disposition = dispositionOf(reply.body);
    if (disposition) answer = { disposition, text: reply.body };
  }
  if (answer) return { disposition: answer.disposition, fixCommit: commitNamedIn(answer.text) ?? addressed };
  if (addressed) return { disposition: 'fixed', fixCommit: addressed };
  if (human.length === 0 && resolved === false) return { disposition: 'open', fixCommit: null };
  return { disposition: 'unknown', fixCommit: null };
}

/**
 * One row per vendor thread. `resolvedRoots` maps a thread's first comment id to whether the
 * thread is resolved; a root it lacks reads as null.
 */
export function inlineVendorFindings(
  context: PullContext,
  comments: readonly ReviewComment[],
  resolvedRoots: ReadonlyMap<number, boolean>,
): FindingRow[] {
  const ordered = [...comments].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  const rows: FindingRow[] = [];
  for (const root of ordered) {
    const source = vendorOf(root.author);
    if (!source || root.inReplyToId !== null) continue;
    const replies = ordered.filter((comment) => comment.inReplyToId === root.id);
    const resolved = resolvedRoots.get(root.id) ?? null;
    rows.push({
      ...context,
      source,
      findingId: `${source}-${root.id}`,
      severity: vendorSeverity(root.body),
      file: root.path,
      line: root.line,
      claim: vendorClaim(root.body),
      threadResolved: resolved,
      ...threadOutcome(root, replies, resolved),
      url: root.url,
    });
  }
  return rows;
}

// A file heading in a review body: `<summary>lib/a.ts-64-64: 1</summary>` or `<summary>lib/a.ts (2)</summary>`.
const FILE_SUMMARY = /<summary>\s*([\w./@-]+?\.[\w]+)(?:-\d+-\d+)?(?::\s*\d+|\s*\(\d+\))\s*<\/summary>/;
// A finding's start in a review body: `` `64-64`: **…** ``.
const BODY_FINDING = /^\s*`(\d+)(?:-\d+)?`:\s*(.*)$/;

type BodyChunk = { file: string; line: number; text: string };

function bodyChunks(body: string): BodyChunk[] {
  const chunks: BodyChunk[] = [];
  let file: string | null = null;
  let current: BodyChunk | null = null;
  for (const line of body.split('\n')) {
    const heading = FILE_SUMMARY.exec(line);
    if (heading) {
      file = heading[1] ?? null;
      current = null;
      continue;
    }
    const start = BODY_FINDING.exec(line);
    if (start && file) {
      current = { file, line: Number(start[1]), text: start[2] ?? '' };
      chunks.push(current);
    } else if (current && /<\/blockquote>|<\/details>/.test(line)) current = null;
    else if (current) current.text += `\n${line}`;
  }
  return chunks;
}

/** Findings a vendor review holds only in its body. No thread answers them, so they read `unknown`. */
export function bodyVendorFindings(context: PullContext, reviews: readonly ReviewBody[]): FindingRow[] {
  const rows: FindingRow[] = [];
  const seen = new Set<string>();
  for (const review of reviews) {
    const source = vendorOf(review.author);
    if (!source) continue;
    bodyChunks(review.body).forEach((chunk, index) => {
      const claim = vendorClaim(chunk.text);
      const key = `${chunk.file}:${chunk.line}:${claim}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({
        ...context,
        source,
        findingId: `${source}-review-${review.id}-${index + 1}`,
        severity: vendorSeverity(chunk.text),
        file: chunk.file,
        line: chunk.line,
        claim,
        disposition: 'unknown',
        threadResolved: null,
        fixCommit: null,
        url: review.url,
      });
    });
  }
  return rows;
}
