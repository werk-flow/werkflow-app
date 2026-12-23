import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { withQueueTicket } from '../runner/heavy-slot';

import {
  BoatError,
  type BoatClient,
  type Sandbox,
  type StartDeadline,
  MachineLimitChanged,
} from './boat-api';
import { evictIdleMachine, IDLE_RECORDS } from './machine-eviction';

// Allow the first extra-start band so a rolling daily window cannot stop verification for a day.
const MAX_START_DOLLARS = 0.03;
const HEAD_WAIT_MS = 30 * 60_000;
const POLL_MS = 5_000;

type Wait = { reason: string; milliseconds: number };

export type StartQueue = {
  signal: AbortSignal;
  log: (line: string) => void;
  /** A test's isolated machine records and clock. */
  records?: string;
  now?: () => number;
  wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
};

function retryRefusal(error: unknown, limits: number): Wait & { limits: number } {
  if (!(error instanceof BoatError)) throw error;
  const { status, code, retryAfterSeconds } = error;
  const limit = status === 429 && (code === 'member_limit_reached' || code === 'limit_reached');
  const shortage = status === 503 && (code === 'no_ready_machine' || code === 'out_of_capacity');
  if (limit) {
    if (++limits >= 3) throw error;
  } else if (!shortage && !(status === 429 && code === 'rate_limited')) throw error;
  const seconds = Math.max(limit ? 60 : 5, retryAfterSeconds);
  return {
    limits,
    reason: `Boat answered ${status} ${code}, retry in ${seconds} s`,
    milliseconds: seconds * 1000,
  };
}

// Boat says when the window frees, but the next start may reach our price band sooner.
function priceWait({
  nextStartDollars: price,
  startWindowFull,
}: Awaited<ReturnType<BoatClient['limits']>>): Wait | undefined {
  if (price !== null && price <= MAX_START_DOLLARS) return undefined;
  const freesAt = Date.parse(startWindowFull?.freesAt ?? '');
  const window = Number.isFinite(freesAt) ? `, window frees at ${new Date(freesAt).toISOString()}` : '';
  const reason =
    price === null ? 'Boat cannot start a machine' : `a start costs $${price}, above $${MAX_START_DOLLARS}`;
  return { reason: reason + window, milliseconds: POLL_MS };
}

/** Only the first live waiter asks Boat. Release the ticket as soon as Boat accepts the start. */
export function queuedStart(
  client: BoatClient,
  options: StartQueue,
  start: (deadline: StartDeadline) => Promise<string>,
): Promise<string> {
  const { signal, log, records = IDLE_RECORDS, now = Date.now } = options;
  const wait = options.wait ?? ((ms, stop) => delay(ms, undefined, { signal: stop }));
  client.withinBudget();
  return withQueueTicket(join(records, 'starts', 'queue'), signal, async (position) => {
    let last = '';
    const explain = (place: number, reason: string) => {
      const line = `Boat start queue, place ${place}: ${reason}.`;
      if (line !== last) log(line);
      last = line;
    };
    for (let ahead = position(); ahead > 0; ahead = position()) {
      explain(ahead + 1, 'waiting for earlier starts on this workstation');
      await wait(POLL_MS, signal);
      signal.throwIfAborted();
    }
    const deadline = now() + HEAD_WAIT_MS;
    const stop = AbortSignal.any([signal, AbortSignal.timeout(HEAD_WAIT_MS)]);
    const check = () => {
      signal.throwIfAborted();
      if (stop.aborted || now() >= deadline)
        throw new Error(`Waited 30 minutes at the front of the Boat start queue. ${last}`);
    };
    let limits = 0;
    let evicting: string | undefined;
    let quoted = 0;
    for (;;) {
      check();
      client.withinBudget();
      let pause: Wait | undefined;
      let full: Sandbox[] | undefined;
      try {
        // The cap follows the creator across API keys, including machines with no verification labels.
        // Count an older response without access conservatively, but never stop such a machine elsewhere.
        const listed = (await client.list({}, stop)).filter(({ access }) => !access || access === 'owner');
        const price = await client.limits(stop);
        const { machineLimit } = client.withinBudget();
        check();
        pause = priceWait(price);
        if (!pause && listed.length >= machineLimit) {
          full = listed;
          pause = { reason: 'all Boat machine places are taken', milliseconds: POLL_MS };
        }
        if (!pause) {
          if (price.nextStartDollars && quoted !== price.nextStartDollars)
            log(`Boat quotes $${price.nextStartDollars} for this start.`);
          quoted = price.nextStartDollars ?? 0;
          const id = await start({ signal: stop, check, live: listed.length });
          if (last) explain(1, 'start accepted');
          return id;
        }
      } catch (error) {
        check();
        if (error instanceof MachineLimitChanged) continue;
        const refusal = retryRefusal(error, limits);
        limits = refusal.limits;
        pause = refusal;
      }
      // A stop is asynchronous. Leave the other machines alone while the claimed one is still listed.
      if (full && !full.some(({ id }) => id === evicting)) {
        evicting = await evictIdleMachine(client, full, records, stop, log);
        if (evicting) continue;
      }
      explain(1, pause.reason);
      await wait(Math.min(pause.milliseconds, deadline - now()), signal);
    }
  });
}
