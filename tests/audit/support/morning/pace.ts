// eslint-disable-next-line test-hygiene/no-wall-clock-wait -- a load generator keeps time: people arrive spread over a minute, and a page asks for the next thing a measured gap after the last arrived
import { setTimeout as timer } from 'node:timers/promises';

// The one clock of the morning clock-in measurement. Nothing here waits for a state: that is what
// `expect` does.

/** Passes the time between two acts of the load, or up to the limit of a side value. */
export const pace = (ms: number, signal?: AbortSignal): Promise<void> => timer(ms, undefined, { signal });

/** Milliseconds of the same clock, to tell how long the machine has been in use. */
export const nowMs = (): number => Date.now();

/** The instant from which the machine's own logs are read. */
export const logInstant = (): string => new Date().toISOString();
