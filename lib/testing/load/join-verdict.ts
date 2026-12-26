import { ALL_TABLES, GIVEN_UP, type ChannelEvent } from './live-channel-plan';

// The rule that says why a page got no live channel in a round, written before the run it judges
// (werk-flow/werkflow-planning#1225). A join writes one row per table in one transaction, on one of
// the few connections Realtime keeps for it; the page gives a join up 5 s after it was accepted.

/** Realtime's connections for new subscriptions at one moment. */
export type PoolSample = { at: number; connections: number; busy: number };

export type RoundEvidence = {
  pages: readonly { openedAt: number; events: readonly ChannelEvent[] }[];
  /** Realtime's log of the round. */
  log: readonly string[];
  /** The finished statements that write a page's tables, and how long one took on average. */
  joins: { calls: number; meanMs: number | null };
  /** Of those statements, how many Postgres cancelled at Realtime's own limit. */
  cancelled: number;
  pool: readonly PoolSample[];
  /** The longest any join held its connection. */
  longestJoinMs: number;
};

type FailedJoin = {
  page: number;
  /** Since the page opened. */
  atMs: number;
  waitedMs: number;
  how: 'refused after timeouts' | 'given up' | 'other';
  text: string;
  /** The share of the wait in which every connection was busy; null when none of it was sampled. */
  allBusy: number | null;
};

type Answer = 'confirmed' | 'refuted' | 'not decided' | 'no failed join';
export type Verdict = {
  /** Joins wait for one of Realtime's database connections. */
  waits: Answer;
  /** The app leaves a join that would have succeeded. */
  limitAdds: Answer;
  /** Failed joins that neither explains. */
  other: string[];
  failed: FailedJoin[];
  /** Joins whose tables were all written, and joins that were confirmed. */
  written: number;
  confirmed: number;
  rebalanced: boolean;
};

const TIMEOUTS = 'Too many database timeouts';
const POOL_LINE = 'IncreaseSubscriptionConnectionPool';
const REBALANCING = /Rebalancing/;
/** Realtime ends a join's transaction after this long. */
const JOIN_LIMIT_MS = 10_000;
/** The app's own limit (lib/realtime/channel-subscription.ts). */
const PAGE_LIMIT_MS = 5_000;

const hasRebalancing = (log: readonly string[]): boolean => log.some((line) => REBALANCING.test(line));

/** Each sample stands until the next one. */
function allBusyShare(pool: readonly PoolSample[], from: number, to: number): number | null {
  let seen = 0;
  let busy = 0;
  for (const [index, { at, connections, busy: used }] of pool.entries()) {
    const start = Math.max(from, at);
    const end = Math.min(to, pool[index + 1]?.at ?? at);
    if (end <= start) continue;
    seen += end - start;
    if (connections > 0 && used >= connections) busy += end - start;
  }
  return seen === 0 ? null : busy / seen;
}

function failedJoins({ pages, pool }: RoundEvidence): FailedJoin[] {
  return pages.flatMap(({ openedAt, events }, index) => {
    const failed: FailedJoin[] = [];
    let joinedAt: number | null = null;
    for (const { kind, atMs, text = '' } of events) {
      if (kind === 'joined') joinedAt = atMs;
      if (kind === 'ready') joinedAt = null;
      if (kind === 'joined' || kind === 'ready') continue;
      // A page that leaves after a refusal, or a channel that breaks once it is confirmed, is no failed join.
      if (kind === 'left' && joinedAt === null) continue;
      const since = joinedAt ?? atMs;
      joinedAt = null;
      failed.push({
        page: index + 1,
        atMs,
        waitedMs: atMs - since,
        how: kind === 'left' ? 'given up' : text.includes(TIMEOUTS) ? 'refused after timeouts' : 'other',
        text: kind === 'left' ? GIVEN_UP : text || kind,
        allBusy: allBusyShare(pool, openedAt + since, openedAt + atMs),
      });
    }
    return failed;
  });
}

/**
 * Waiting is confirmed when a join was refused for timeouts, or given up, while every connection was
 * busy for at least half of its wait, and no join was too slow by itself: none cancelled, none at
 * Realtime's limit, and a mean one shorter than the page waits.
 *
 * The app's limit is confirmed when it gave joins up and more joins were written than confirmed.
 */
export function verdictOf(evidence: RoundEvidence): Verdict {
  const { pages, log, joins, cancelled, longestJoinMs } = evidence;
  const failed = failedJoins(evidence);
  const confirmed = pages.flatMap(({ events }) => events.filter(({ kind }) => kind === 'ready')).length;
  const written = Math.floor(joins.calls / ALL_TABLES);
  const givenUp = failed.filter(({ how }) => how === 'given up');
  const explained = failed.filter(({ how }) => how !== 'other');
  const named = failed.filter(({ how }) => how === 'other').map(({ text }) => text);
  const facts = { failed, written, confirmed, rebalanced: hasRebalancing(log) };
  if (failed.length === 0)
    return { waits: 'no failed join', limitAdds: 'no failed join', other: [], ...facts };

  const slowByItself =
    cancelled > 0 || longestJoinMs >= JOIN_LIMIT_MS || (joins.meanMs ?? 0) * ALL_TABLES >= PAGE_LIMIT_MS;
  const sampled = explained.filter(({ allBusy }) => allBusy !== null);
  const waited = sampled.some(({ allBusy }) => (allBusy ?? 0) >= 0.5);
  const reported = log.some((line) => line.includes(POOL_LINE) || line.includes(TIMEOUTS));
  const waits = (): Answer => {
    if (explained.length === 0) return 'refuted';
    if (slowByItself || sampled.length === 0) return 'not decided';
    if (waited) return 'confirmed';
    // Refused although a connection was free: the timeouts before it may have had another reason.
    return reported ? 'not decided' : 'refuted';
  };
  const limitAdds = (): Answer => {
    if (givenUp.length === 0) return 'refuted';
    // A cancelled join leaves finished statements behind, so the written ones cannot be counted.
    if (cancelled > 0) return 'not decided';
    return written > confirmed ? 'confirmed' : 'refuted';
  };
  const answers = { waits: waits(), limitAdds: limitAdds() };
  // Given up, although a connection was free and nothing was written later: a third reason, to be found.
  const unexplained =
    answers.waits === 'refuted' && answers.limitAdds === 'refuted' ? givenUp.map(({ text }) => text) : [];
  return { ...answers, other: [...new Set([...named, ...unexplained])], ...facts };
}

/**
 * What several rounds say together. A reason is confirmed when one round confirms it, and refuted when
 * joins failed and every such round refutes it. A round with a rebalancing line counts for neither.
 */
export function runAnswer(verdicts: readonly Verdict[], reason: 'waits' | 'limitAdds'): Answer {
  const answers = verdicts
    .filter(({ rebalanced, failed }) => !rebalanced && failed.length > 0)
    .map((verdict) => verdict[reason]);
  if (answers.length === 0) return 'no failed join';
  if (answers.includes('confirmed')) return 'confirmed';
  return answers.includes('not decided') ? 'not decided' : 'refuted';
}

/** Both reasons are confirmed or refuted, so another round would not change what is asked. */
export const isDecided = (verdicts: readonly Verdict[]): boolean =>
  (['waits', 'limitAdds'] as const).every((reason) =>
    ['confirmed', 'refuted'].includes(runAnswer(verdicts, reason)),
  );

/** The statements that write a page's tables and that Postgres cancelled, from its own log. */
export function cancelledJoins(databaseLog: string): number {
  const lines = databaseLog.split('\n');
  return lines.filter(
    (line, index) =>
      line.includes('canceling statement due to') &&
      lines.slice(index + 1, index + 4).some((next) => /STATEMENT:\s+with sub_tables/.test(next)),
  ).length;
}

/**
 * After `count` tries without a miss, the largest chance of a miss that would still give such a row of
 * successes one time in twenty.
 */
export const missStillPossible = (count: number): number => (count > 0 ? 1 - 0.05 ** (1 / count) : 1);

/** Realtime's whole log without tokens, addresses or a join's parameters, which hold a person's claims. */
export function readableLog(lines: readonly string[]): string[] {
  return lines.map((line) =>
    line
      .replace(/(with params|parameters|claims)\b.*$/i, '$1 <left out>')
      .replace(/\beyJ[\w.-]+/g, '<token>')
      .replace(/[^\s"'<>=:,]+@[^\s"'<>,]+/g, '<address>')
      .replace(/[0-9a-f-]{20,}/g, '<id>'),
  );
}
