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
  end(windowMs);
  return {
    readyMs: events.find(({ kind }) => kind === 'ready')?.atMs ?? null,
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
