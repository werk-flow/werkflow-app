import type { RealtimeChangeEvent } from './events';

/**
 * The request header of a live-view read that only a join catch-up asked for
 * (hooks/use-live-view.ts). Its value is fixed and names no record, person or
 * organization. The server ignores it; the lab's duplicate-read guard
 * (tests/audit/support/lab-network.ts) lets such a read repeat the answer of
 * the read before it, because the catch-up covers writes between the server
 * render and database readiness that nothing else reports.
 */
export const READ_CAUSE_HEADER = 'x-werkflow-read';
export const JOIN_CATCH_UP = 'join-catch-up';

const joinCatchUps = new WeakSet<AbortSignal>();

/** The headers of a fetch for a live-view read with this signal: the join catch-up's mark, or none. */
export function readCauseHeaders(signal: AbortSignal | undefined): Record<string, string> {
  return signal && joinCatchUps.has(signal) ? { [READ_CAUSE_HEADER]: JOIN_CATCH_UP } : {};
}

export type ReadCauses = {
  /** An event scheduled a read. */
  scheduled: (event: RealtimeChangeEvent) => void;
  /**
   * A read starts with this signal and answers every event scheduled before it. It is a join
   * catch-up when only events asked for it and each of them was a join resync.
   */
  started: (signal: AbortSignal, onlyEvents: boolean) => void;
};

/** What asked for one live view's reads since its last read started. */
export function createReadCauses(): ReadCauses {
  let join = false;
  let other = false;
  return {
    scheduled: (event) => {
      if (event.cause === 'join') join = true;
      else other = true;
    },
    started: (signal, onlyEvents) => {
      if (onlyEvents && join && !other) joinCatchUps.add(signal);
      join = false;
      other = false;
    },
  };
}
