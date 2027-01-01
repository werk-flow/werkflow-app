import type { RealtimeChangeEvent } from './events';
import type { RealtimeTable } from './tables';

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
  started: (signal: AbortSignal, onlyEvents: boolean) => readonly RealtimeTable[] | null;
  /** A catch-up after a suspension always needs the whole view. */
  held: () => void;
  /** Only a successful commit answers the causes present at its start. */
  committed: () => void;
};

/**
 * Join headers describe one request. Table hints cover every unanswered request.
 * Keep arrivals during the read separate, even a second change to the same table.
 * A null cause requires the whole view until that read succeeds.
 */
export function createReadCauses(): ReadCauses {
  let join = false;
  let other = false;
  const queued = new Set<RealtimeTable | null>();
  const unanswered = new Set<RealtimeTable | null>();
  return {
    scheduled: (event) => {
      if (event.cause === 'join') join = true;
      else other = true;
      queued.add(event.cause || (!event.new && !event.old) ? null : event.table);
    },
    started: (signal, onlyEvents) => {
      if (onlyEvents && join && !other) joinCatchUps.add(signal);
      join = false;
      other = false;
      if (!onlyEvents || !queued.size) unanswered.add(null);
      for (const table of queued) unanswered.add(table);
      queued.clear();
      return unanswered.has(null) ? null : [...unanswered].filter((table) => table !== null);
    },
    held: () => {
      queued.add(null);
    },
    committed: () => {
      unanswered.clear();
    },
  };
}
