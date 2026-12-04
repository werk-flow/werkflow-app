// The review-finding collector: every CodeRabbit, Greptile and sol-loop finding on the pull
// requests closed inside a window. scripts/review-mining/collect.ts runs it for the mistake-mining
// skill (.claude/skills/mistake-mining/SKILL.md).
import { type Disposition, type FindingRow, type FindingSource, KEPT_DISPOSITIONS } from './finding';
import type { ClosedPull, ReviewSourceReader } from './github';
import { solFindings, solLedgerUnread } from './sol-ledger';
import { bodyVendorFindings, inlineVendorFindings, unreadVendorBodies, vendorOf } from './vendor-findings';

export type MiningWindow = { since: Date; until: Date };

export type CollectionSummary = {
  since: string;
  until: string;
  pulls: number;
  findings: number;
  /** Findings per source and disposition. */
  bySource: Record<FindingSource, Record<Disposition, number>>;
  kept: number;
  /** PRs whose body names Sol findings that no rule read: the miner reads them by hand. */
  solLedgersUnread: number[];
  /** Vendor reviews whose body announces more findings than the parser read. */
  vendorBodiesUnread: string[];
};

type PullReading = { rows: FindingRow[]; unreadBodies: string[] };

/** REST calls per PR (review comments, reviews, issue comments), plus a reserve for the other agents. */
const CALLS_PER_PULL = 3;
const RESERVED_CALLS = 500;
const CONCURRENCY = 4;

/** The window of `days` days that ends at the start of `until` (UTC). */
export function windowEnding(until: string, days: number): MiningWindow {
  const end = new Date(`${until}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) throw new Error(`Not a date: ${until}`);
  if (!Number.isInteger(days) || days < 1) throw new Error(`Not a number of days: ${days}`);
  return { since: new Date(end.getTime() - days * 86_400_000), until: end };
}

async function pullFindings(reader: ReviewSourceReader, pull: ClosedPull): Promise<PullReading> {
  const context = { pr: pull.number, prState: pull.state };
  const [comments, reviews, issueComments] = await Promise.all([
    reader.reviewComments(pull.number),
    reader.reviews(pull.number),
    reader.issueComments(pull.number),
  ]);
  const vendorThreads = comments.some((comment) => vendorOf(comment.author) && comment.inReplyToId === null);
  const resolved = vendorThreads ? await reader.resolvedRoots(pull.number) : new Map<number, boolean>();
  const authorTexts = issueComments
    .filter((comment) => !comment.author.endsWith('[bot]'))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .map((comment) => comment.body);
  const rows = [
    ...inlineVendorFindings(context, comments, resolved),
    ...bodyVendorFindings(context, reviews),
    ...solFindings(context, pull.url, [pull.body, ...authorTexts]),
  ];
  return { rows, unreadBodies: unreadVendorBodies(reviews) };
}

function summarizeCollection(
  window: MiningWindow,
  pulls: readonly ClosedPull[],
  readings: readonly PullReading[],
): CollectionSummary {
  const bySource: CollectionSummary['bySource'] = {
    coderabbit: { fixed: 0, accepted: 0, declined: 0, open: 0, unknown: 0 },
    greptile: { fixed: 0, accepted: 0, declined: 0, open: 0, unknown: 0 },
    sol: { fixed: 0, accepted: 0, declined: 0, open: 0, unknown: 0 },
  };
  const rows = readings.flatMap((reading) => reading.rows);
  for (const row of rows) bySource[row.source][row.disposition] += 1;
  const solIds = (pr: number): Set<string> =>
    new Set(rows.filter((row) => row.source === 'sol' && row.pr === pr).map((row) => row.findingId));
  return {
    since: window.since.toISOString(),
    until: window.until.toISOString(),
    pulls: pulls.length,
    findings: rows.length,
    bySource,
    kept: rows.filter((row) => KEPT_DISPOSITIONS.includes(row.disposition)).length,
    solLedgersUnread: pulls
      .filter((pull) => solLedgerUnread(pull.body, solIds(pull.number)))
      .map((pull) => pull.number)
      .sort((left, right) => left - right),
    vendorBodiesUnread: readings.flatMap((reading) => reading.unreadBodies),
  };
}

/** Reads every finding of the window. Refuses to start when the run would spend the shared REST budget. */
export async function collectFindings(
  reader: ReviewSourceReader,
  window: MiningWindow,
): Promise<{ rows: FindingRow[]; summary: CollectionSummary }> {
  const pulls = await reader.closedPulls(window.since, window.until);
  const needed = pulls.length * CALLS_PER_PULL + RESERVED_CALLS;
  const budget = await reader.restBudget();
  if (budget.remaining < needed)
    throw new Error(
      `The run needs about ${needed} GitHub REST calls and ${budget.remaining} remain; start again after ${budget.resetsAt}`,
    );
  const readings: PullReading[] = [];
  for (let index = 0; index < pulls.length; index += CONCURRENCY)
    readings.push(
      ...(await Promise.all(
        pulls.slice(index, index + CONCURRENCY).map((pull) => pullFindings(reader, pull)),
      )),
    );
  return {
    rows: readings.flatMap((reading) => reading.rows),
    summary: summarizeCollection(window, pulls, readings),
  };
}
