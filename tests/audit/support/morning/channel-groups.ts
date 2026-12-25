import { expect } from '@playwright/test';

import {
  allGotten,
  CHANGE_LIMIT_MS,
  deliveryOf,
  pageFacts,
  realtimeFailures,
  repeatedConfirmations,
  tablesOf,
  WINDOW_MS,
  type ChannelEvent,
  type ChannelGroup,
  type Delivery,
  type MadeChange,
  type PageFacts,
  type Repeat,
} from '../../../../lib/testing/load/live-channel-plan';
import { arrivals } from '../../../../lib/testing/load/replay-plan';
import { openChannelPage, type ChannelPage } from './channel-page';
import type { MachineReport } from './machine';
import { logInstant, nowMs, pace } from './pace';
import { sideValue, type Side } from './side-values';

// One group of pages that open their live channel together, from the first page to a quiet Realtime.

type JoinStatements = {
  calls: number;
  meanMs: number | null;
  maxMs: number | null;
  totalMs: number | null;
};

/** What stands around the pages; the check before a paid run gives a stand-in. */
export type ChannelMachine = {
  watch: () => Promise<() => Promise<MachineReport>>;
  /** The statements that write a page's tables into Realtime's list, since `watch`. */
  joinStatements: () => Promise<JoinStatements>;
  realtimeLog: (since: string) => Promise<string[]>;
  /** One change of a row every page listens to; returns the row's new time. */
  change: (organizationId: string) => Promise<number>;
  /** Realtime's list is empty and its pool rests. */
  isQuiet: () => Promise<boolean>;
};

export type GroupResult = {
  block: string;
  pool: number;
  group: ChannelGroup;
  pages: { facts: PageFacts; events: ChannelEvent[] }[];
  machine: Side<MachineReport>;
  joins: Side<JoinStatements>;
  log: Side<string[]>;
  /** A change right after the last confirmation, and one some seconds later. */
  deliveries: Side<Delivery>[];
  /** Pages confirmed again on the same channel (werk-flow/werkflow-planning#1296). */
  repeats: Side<Repeat[]>;
  closed: Side<unknown>;
  quietAfter: Side<unknown>;
};

/** Beyond the last confirmation: a second one came 4 and 9 s after the first (werk-flow/werkflow-planning#1296). */
const HOLD_MS = 12_000;
/** Realtime refuses every join while the last 30 s hold as many timeouts as its pool has connections. */
const FORGOTTEN_MS = 33_000;
const QUIET_LIMIT_MS = 45_000;
const SECOND_CHANGE_MS = 5_000;

/** Waits for at most `limitMs`; a state that never comes is a result. */
const becomesTrue = (state: () => boolean | Promise<boolean>, limitMs: number): Promise<Side<unknown>> =>
  // eslint-disable-next-line playwright-spec/bounded-timeout -- the wait's length is the page's measured minute, or Realtime's pause between two groups
  sideValue(() => expect.poll(state, { timeout: limitMs, intervals: [200] }).toBe(true), limitMs);

/** A log that could not be read must not cost the delays. */
const logged = (side: Side<string[]>): string[] => ('value' in side ? side.value : []);

function there<Value>(side: Side<Value>): Value {
  if ('missing' in side) throw new Error(side.missing);
  return side.value;
}

/** Makes both changes and waits until every page confirmed at the time has them, or the limit. */
async function makeChanges(
  pages: readonly ChannelPage[],
  change: () => Promise<number>,
): Promise<Side<MadeChange>[]> {
  const make = () =>
    sideValue(async (): Promise<MadeChange> => {
      const confirmed = pages.flatMap((page, index) => (page.isReady() ? [index] : []));
      const madeAt = nowMs();
      return { mark: await change(), madeAt, confirmed };
    }, 5_000);
  const first = await make();
  await pace(SECOND_CHANGE_MS);
  const made = [first, await make()];
  await becomesTrue(() => {
    const received = pages.map((page) => ({ changes: page.changes() }));
    return made.every((side) => 'missing' in side || allGotten(received, side.value));
  }, CHANGE_LIMIT_MS);
  return made;
}

export async function measureGroup(input: {
  block: string;
  pool: number;
  group: ChannelGroup;
  tokens: readonly string[];
  organizationId: string;
  machine: ChannelMachine;
}): Promise<GroupResult> {
  const { block, pool, group, tokens, organizationId, machine } = input;
  const watched = await sideValue(machine.watch);
  const since = logInstant();
  const pages = await Promise.all(
    arrivals(group.pages, group.withinMs).map(async (offset, index) => {
      await pace(offset);
      const token = tokens[index];
      if (!token) throw new Error(`Page ${index + 1} has no signed-in person.`);
      return openChannelPage({
        ...{ joiner: group.joiner, token, organizationId },
        tables: tablesOf(group.tables),
      });
    }),
  );
  // From the last page's opening everybody has a whole window; it ends early once all are confirmed.
  await becomesTrue(() => pages.every((page) => page.isReady()), WINDOW_MS);
  const confirmedAt = nowMs();
  const made = await makeChanges(pages, () => machine.change(organizationId));
  await pace(Math.max(0, confirmedAt + HOLD_MS - nowMs()));
  const received = pages.map((page) => ({ changes: page.changes() }));
  const told = pages.map((page) => page.events());
  const joins = await sideValue(machine.joinStatements);
  const report: Side<MachineReport> =
    'missing' in watched ? watched : await sideValue(async () => watched.value(), 15_000);
  const closed = await sideValue(() => Promise.all(pages.map((page) => page.close())), 15_000);
  const closedAt = nowMs();
  const lines = await sideValue(() => machine.realtimeLog(since));
  const log = await sideValue(async () => realtimeFailures(there(lines)));
  const repeats = await sideValue(async () =>
    repeatedConfirmations(
      pages.map(({ openedAt }, index) => ({ openedAt, events: told[index] ?? [] })),
      there(lines),
    ),
  );
  const deliveries = await Promise.all(
    made.map((side) => sideValue(async () => deliveryOf(received, there(side), logged(lines)))),
  );
  const quietAfter = await becomesTrue(machine.isQuiet, QUIET_LIMIT_MS);
  const facts = told.map((events) => ({ facts: pageFacts(events), events }));
  if (facts.some((page) => page.facts.reasons.length > 0))
    await pace(Math.max(0, closedAt + FORGOTTEN_MS - nowMs()));
  return {
    block,
    pool,
    group,
    pages: facts,
    machine: report,
    joins,
    log,
    deliveries,
    repeats,
    closed,
    quietAfter,
  };
}
