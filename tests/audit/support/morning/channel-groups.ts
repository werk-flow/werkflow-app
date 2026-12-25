import { expect } from '@playwright/test';

import {
  pageFacts,
  realtimeFailures,
  tablesOf,
  WINDOW_MS,
  type ChannelEvent,
  type ChannelGroup,
  type PageFacts,
} from '../../../../lib/testing/load/live-channel-plan';
import { arrivals } from '../../../../lib/testing/load/replay-plan';
import { openChannelPage } from './channel-page';
import type { MachineReport } from './machine';
import { logInstant, pace } from './pace';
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
  closed: Side<unknown>;
  quietAfter: Side<unknown>;
};

/** A moment beyond the last confirmation: a channel that breaks at once shows. */
const HOLD_MS = 3_000;
/** Realtime refuses every join while the last 30 s hold as many timeouts as its pool has connections. */
const FORGOTTEN_MS = 33_000;
const QUIET_LIMIT_MS = 45_000;

/** Waits for at most `limitMs`; a state that never comes is a result. */
const becomesTrue = (state: () => boolean | Promise<boolean>, limitMs: number): Promise<Side<unknown>> =>
  // eslint-disable-next-line playwright-spec/bounded-timeout -- the wait's length is the page's measured minute, or Realtime's pause between two groups
  sideValue(() => expect.poll(state, { timeout: limitMs, intervals: [200] }).toBe(true), limitMs);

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
  await pace(HOLD_MS);
  const told = pages.map((page) => page.events());
  const joins = await sideValue(machine.joinStatements);
  const report: Side<MachineReport> =
    'missing' in watched ? watched : await sideValue(async () => watched.value(), 15_000);
  const closed = await sideValue(() => Promise.all(pages.map((page) => page.close())), 15_000);
  const log = await sideValue(async () => realtimeFailures(await machine.realtimeLog(since)));
  const quietAfter = await becomesTrue(machine.isQuiet, QUIET_LIMIT_MS);
  const facts = told.map((events) => ({ facts: pageFacts(events), events }));
  if (facts.some((page) => page.facts.reasons.length > 0)) await pace(FORGOTTEN_MS);
  return { block, pool, group, pages: facts, machine: report, joins, log, closed, quietAfter };
}
