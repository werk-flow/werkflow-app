import { REALTIME_TABLES } from '../../realtime/tables';

// Which pages open their live channel together, and what one page's events say
// (werk-flow/werkflow-planning#1286).

/** `once` joins and stays; `app` recovers as the app does (lib/realtime/channel-subscription.ts). */
export type Joiner = 'once' | 'app';
export type ChannelGroup = { pages: number; withinMs: number; joiner: Joiner; tables: number };
/** Groups that share one size of Realtime's pool for new subscriptions. */
export type ChannelBlock = { name: string; pool: number; groups: readonly ChannelGroup[] };

/** How long a page is left alone, and over which its time without live changes counts. */
export const WINDOW_MS = 60_000;

export const ALL_TABLES = REALTIME_TABLES.length + 1;
const FEW_TABLES = 20;

/** The first tables of the list: with the deletion notices, which every page binds, `count` in all. */
export const tablesOf = (count: number): readonly string[] => REALTIME_TABLES.slice(0, count - 1);

const bothJoiners = (pages: number, withinMs: number, tables = ALL_TABLES): ChannelGroup[] =>
  (['once', 'app'] as const).map((joiner) => ({ pages, withinMs, joiner, tables }));

const SIZES = [...[1, 10, 20, 35].flatMap((pages) => bothJoiners(pages, 5_000)), ...bothJoiners(35, 60_000)];
/** The second pass runs backwards, so that no group always follows the same one. */
const twice = (groups: readonly ChannelGroup[]): ChannelGroup[] => [...groups, ...groups.toReversed()];

/**
 * Micro's documented pool is 2 (https://supabase.com/docs/guides/realtime/concepts); the local stack,
 * and so the fifth run, has 4.
 */
export const BLOCKS: readonly ChannelBlock[] = [
  { name: 'first pass', pool: 2, groups: SIZES },
  { name: 'fewer tables', pool: 2, groups: twice(bothJoiners(35, 5_000, FEW_TABLES)) },
  { name: 'second pass', pool: 2, groups: SIZES.toReversed() },
  { name: "the local stack's pool", pool: 4, groups: twice(bothJoiners(35, 5_000)) },
  { name: 'a larger pool', pool: 10, groups: twice(bothJoiners(35, 5_000)) },
];

export type ChannelEvent = {
  /** Since the page opened. */
  atMs: number;
  /** `refused`: Realtime reported an error; `interrupted`: the channel broke; `left`: the page gave it up. */
  kind: 'joined' | 'ready' | 'refused' | 'interrupted' | 'left';
  text?: string;
};

export type PageFacts = {
  readyMs: number | null;
  /** Every confirmation; more than one means that Realtime subscribed the page again. */
  confirmedAtMs: number[];
  joins: number;
  /** Within the first minute after opening. */
  withoutChangesMs: number;
  readyAtEnd: boolean;
  /** One per failure, in order. */
  reasons: string[];
};

export const GIVEN_UP = 'the page gave the channel up: joined, not confirmed in time';

export function pageFacts(events: readonly ChannelEvent[], windowMs = WINDOW_MS): PageFacts {
  let readySince: number | null = null;
  let withChangesMs = 0;
  const end = (atMs: number): void => {
    if (readySince !== null) withChangesMs += Math.max(0, Math.min(atMs, windowMs) - readySince);
    readySince = null;
  };
  const reasons: string[] = [];
  for (const [index, { kind, atMs, text }] of events.entries()) {
    if (kind === 'ready') readySince ??= atMs;
    else if (kind !== 'joined') end(atMs);
    if (kind === 'refused' || kind === 'interrupted') reasons.push(text ?? kind);
    // After an error the page leaves too; that is one failure, not two.
    if (kind === 'left' && events[index - 1]?.kind === 'joined') reasons.push(GIVEN_UP);
  }
  const readyAtEnd = readySince !== null;
  const confirmedAtMs = events.flatMap(({ kind, atMs }) => (kind === 'ready' ? [atMs] : []));
  end(windowMs);
  return {
    readyMs: confirmedAtMs[0] ?? null,
    confirmedAtMs,
    joins: events.filter(({ kind }) => kind === 'joined').length,
    withoutChangesMs: windowMs - withChangesMs,
    readyAtEnd,
    reasons,
  };
}

export function counted(texts: readonly string[]): [text: string, count: number][] {
  const counts = new Map<string, number>();
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
  return [...counts].sort((left, right) => right[1] - left[1]);
}

const LOG_LINE = /\[(warning|error|critical|notice)\]\s*(.+)$/;
/** Of the server's memory, not of a channel. */
const LOG_NOISE = /alarm_handler/;

/**
 * Realtime's warnings and errors without ids, numbers or a join's parameters, which hold a person's
 * claims.
 */
export function realtimeFailures(lines: readonly string[]): string[] {
  return lines.flatMap((line) => {
    const [, level, text = ''] = LOG_LINE.exec(line) ?? [];
    if (!level || LOG_NOISE.test(text)) return [];
    const short = text
      .replace(/(with params|parameters):.*$/, '$1')
      .replace(/[0-9a-f-]{20,}/g, '<id>')
      .replace(/#PID<[\d.]+>/g, '<process>')
      .replace(/\d+/g, 'n')
      .replaceAll('|', '/')
      .slice(0, 160);
    return [`${level}: ${short}`];
  });
}

/** Realtime's failures of these seconds; its log names the time of day in UTC. */
function loggedBetween(log: readonly string[], fromMs: number, toMs: number): string {
  const times = new Set<string>();
  for (let at = fromMs; at < toMs + 1_000; at += 1_000)
    times.add(new Date(Math.min(at, toMs)).toISOString().slice(11, 19));
  const near = realtimeFailures(log.filter((line) => times.has(line.trimStart().slice(0, 8))));
  return [...new Set(near)].join('; ') || 'no reason found';
}

/** Realtime waits 1 to 3 s before it subscribes a page again; the write itself takes its time too. */
const BEFORE_CONFIRMATION_MS = 10_000;

/** A confirmation of a page that was confirmed before, without a join, a failure or a leave between. */
export type Repeat = { page: number; atMs: number; afterMs: number; reason: string };

/**
 * Which pages were confirmed again on the same channel, and what Realtime logged in the seconds before
 * (werk-flow/werkflow-planning#1296). `openedAt` and the log are both in UTC.
 */
export function repeatedConfirmations(
  pages: readonly { openedAt: number; events: readonly ChannelEvent[] }[],
  log: readonly string[],
): Repeat[] {
  return pages.flatMap(({ openedAt, events }, index) =>
    events.flatMap((event, position) => {
      const before = events[position - 1];
      if (event.kind !== 'ready' || before?.kind !== 'ready') return [];
      const until = openedAt + event.atMs;
      const reason = loggedBetween(log, until - BEFORE_CONFIRMATION_MS, until);
      return [{ page: index + 1, atMs: event.atMs, afterMs: event.atMs - before.atMs, reason }];
    }),
  );
}

/** How long a page waits for a change before it counts as lost. */
export const CHANGE_LIMIT_MS = 30_000;

/** A change as a page got it; `mark` is the row's own time, which tells one change from another. */
export type ReceivedChange = { mark: number; committedAt: number; receivedAt: number };
/** One change of a row that every page listens to, and the pages that were confirmed as it was made. */
export type MadeChange = { mark: number; madeAt: number; confirmed: readonly number[] };
export type Delivery = {
  confirmed: number;
  /** From the commit to the page, for each page that got the change. */
  delaysMs: number[];
  lost: { page: number; reason: string }[];
};

const gotten = (changes: readonly ReceivedChange[], mark: number): ReceivedChange | undefined =>
  // The database counts microseconds, a date only milliseconds.
  changes.find((change) => Math.abs(change.mark - mark) <= 1);

export const allGotten = (
  pages: readonly { changes: readonly ReceivedChange[] }[],
  { mark, confirmed }: MadeChange,
): boolean => confirmed.every((index) => gotten(pages[index]?.changes ?? [], mark));

export function deliveryOf(
  pages: readonly { changes: readonly ReceivedChange[] }[],
  made: MadeChange,
  log: readonly string[],
): Delivery {
  const delaysMs: number[] = [];
  const lost: Delivery['lost'] = [];
  for (const index of made.confirmed) {
    const change = gotten(pages[index]?.changes ?? [], made.mark);
    if (change) delaysMs.push(change.receivedAt - change.committedAt);
    else
      lost.push({
        page: index + 1,
        reason: loggedBetween(log, made.madeAt - 1_000, made.madeAt + CHANGE_LIMIT_MS),
      });
  }
  return { confirmed: made.confirmed.length, delaysMs, lost };
}
