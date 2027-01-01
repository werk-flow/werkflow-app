import type { RealtimeChangeEvent } from './events';
import { createSaveHolds } from './own-writes';

/**
 * The echo of a save that a read after its response already covers
 * (docs/technical/realtime-and-caching.md, client freshness contract, rule 8). A save
 * names its echo by one row it wrote and the version or stamp it returned. When that
 * event arrives, its commit timestamp names the save's transaction. Another
 * event is covered only when it carries that same commit timestamp and its row
 * is one the save wrote (`wrote`). Only equality covers: another writer's
 * transaction with an earlier commit timestamp can still become visible after
 * the covering read took its snapshot, so it always reads. An echo that never
 * arrives covers nothing.
 *
 * One registry belongs to the one view whose read follows the save; other
 * views of the same tables still read on the echo.
 */

/** How long a named echo and its transaction stay covered; the echo lands within about a second. */
const SAVE_ECHO_LIFETIME_MS = 60_000;

/** The one event only this save sends, and every row the save wrote. */
export type SaveEcho = {
  /** A row the save wrote, at the version or stamp the save returned for it. */
  names: (event: RealtimeChangeEvent) => boolean;
  wrote: (event: RealtimeChangeEvent) => boolean;
};

export type SaveEchoes = {
  /** Hold possible echoes until the save names its transaction or the shared deadline expires. */
  track: <Result>(
    table: RealtimeChangeEvent['table'],
    ids: readonly string[],
    save: Promise<Result>,
    identify: (result: Result) => SaveEcho | null,
  ) => Promise<Result>;
  heldForSave: ReturnType<typeof createSaveHolds>['heldForSave'];
  /** Call after the save's response, when a read that starts after it is certain to run. */
  expect: (echo: SaveEcho, now?: number) => void;
  /** True for the named echo and for every event of its transaction on a row the save wrote. */
  covers: (event: RealtimeChangeEvent, now?: number) => boolean;
};

export function createSaveEchoes(): SaveEchoes {
  const { begin, heldForSave } = createSaveHolds();
  let expected: Array<SaveEcho & { at: number }> = [];
  let transactions: Array<{ commitTimestamp: string; wrote: SaveEcho['wrote']; at: number }> = [];
  const prune = (now: number): void => {
    expected = expected.filter((echo) => now - echo.at <= SAVE_ECHO_LIFETIME_MS);
    transactions = transactions.filter((transaction) => now - transaction.at <= SAVE_ECHO_LIFETIME_MS);
  };
  const expectEcho: SaveEchoes['expect'] = (echo, now = Date.now()) => {
    prune(now);
    expected.push({ ...echo, at: now });
  };
  return {
    track: async (table, ids, save, identify) => {
      const rows = new Set(ids);
      const release = begin(
        (event) =>
          event.table === table &&
          event.commitTimestamp !== undefined &&
          typeof event.new?.id === 'string' &&
          rows.has(event.new.id),
      );
      try {
        const result = await save;
        const echo = identify(result);
        if (echo) expectEcho(echo);
        return result;
      } finally {
        release();
      }
    },
    heldForSave,
    expect: expectEcho,
    covers: (event, now = Date.now()) => {
      prune(now);
      const { commitTimestamp } = event;
      if (commitTimestamp === undefined) return false;
      const echo = expected.find((candidate) => candidate.names(event));
      if (echo) {
        expected = expected.filter((candidate) => candidate !== echo);
        transactions.push({ commitTimestamp, wrote: echo.wrote, at: now });
        return true;
      }
      return transactions.some(
        (transaction) => transaction.commitTimestamp === commitTimestamp && transaction.wrote(event),
      );
    },
  };
}
