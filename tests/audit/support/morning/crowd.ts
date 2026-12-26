import { expect } from '@playwright/test';

import {
  pageFacts,
  WINDOW_MS,
  type ChannelEvent,
  type PageFacts,
} from '../../../../lib/testing/load/live-channel-plan';
import { nowMs, pace } from './pace';
import type { Journey, Replay } from './replay';
import { sideValue, type Side } from './side-values';

// Several people who open the app, clock in and open their job, with the live channel of each page.

/** Which page, when it opened its live channel, and everything the channel said, with times. */
export type ChannelResult = { person: number; openedAt: number; facts: PageFacts; events: ChannelEvent[] };
export type Crowd = {
  journeys: Side<Journey>[];
  channels: ChannelResult[];
  /** People whose page opened no channel at all. */
  withoutChannel: number;
};

/** Beyond the last confirmation: Realtime's restarts confirm a page again 4 to 12 s later. */
const HOLD_MS = 12_000;
/** The last answers of a page that was closed while it still read. */
const FINISH_LIMIT_MS = 30_000;

/**
 * Everybody's journey, or why it gave no numbers: one person's trouble never costs the others'. Every
 * page stays open until all have their live channel or had a minute to get it.
 */
export async function playCrowd(input: {
  offsets: readonly number[];
  /** Starts the journey of the person at this position. */
  start: (person: number) => Replay;
  journeyLimitMs: number;
}): Promise<Crowd> {
  const { offsets, start, journeyLimitMs } = input;
  const replays: (Replay | null)[] = offsets.map(() => null);
  const walked = await Promise.all(
    offsets.map((offset, person) =>
      sideValue(async () => {
        await pace(offset);
        const replay = start(person);
        replays[person] = replay;
        await replay.walked;
      }, journeyLimitMs),
    ),
  );
  const isSettled = (replay: Replay | null): boolean => {
    const channel = replay?.channel();
    return !channel || channel.isReady() || nowMs() - channel.openedAt >= WINDOW_MS;
  };
  await sideValue(
    // eslint-disable-next-line playwright-spec/bounded-timeout -- the wait's length is the page's measured minute
    () => expect.poll(() => replays.every(isSettled), { timeout: WINDOW_MS, intervals: [200] }).toBe(true),
    WINDOW_MS + 1_000,
  );
  const lastConfirmedAt = Math.max(
    0,
    ...replays.map((replay) => {
      const channel = replay?.channel();
      const last = channel?.events().findLast(({ kind }) => kind === 'ready');
      return channel && last ? channel.openedAt + last.atMs : 0;
    }),
  );
  await pace(Math.max(0, lastConfirmedAt + HOLD_MS - nowMs()));

  const channels = replays.flatMap((replay, person): ChannelResult[] => {
    const channel = replay?.channel();
    if (!channel) return [];
    const events = channel.events();
    return [{ person: person + 1, openedAt: channel.openedAt, facts: pageFacts(events), events }];
  });
  const journeys = await Promise.all(
    walked.map(async (side, person): Promise<Side<Journey>> => {
      const finished = await sideValue(async () => {
        const replay = replays[person];
        if (!replay) throw new Error('the journey never began');
        return replay.finish();
      }, FINISH_LIMIT_MS);
      return 'missing' in side ? side : finished;
    }),
  );
  return { journeys, channels, withoutChannel: offsets.length - channels.length };
}

/** One after another, each with their own page that closes before the next one opens. */
export async function playInTurn(input: {
  people: number;
  start: (person: number) => Replay;
  journeyLimitMs: number;
}): Promise<Crowd> {
  const { people, start, journeyLimitMs } = input;
  const crowds: Crowd[] = [];
  for (let person = 0; person < people; person += 1)
    crowds.push(await playCrowd({ offsets: [0], start: () => start(person), journeyLimitMs }));
  return {
    journeys: crowds.flatMap((crowd) => crowd.journeys),
    channels: crowds.flatMap((crowd, person) =>
      crowd.channels.map((channel) => ({ ...channel, person: person + 1 })),
    ),
    withoutChannel: crowds.reduce((sum, crowd) => sum + crowd.withoutChannel, 0),
  };
}
