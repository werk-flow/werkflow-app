import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from './clock-state';

// What a phone keeps of one person's unsent clock events (decision record 0010, the time outbox's
// invariant 8): the records the chain rules of time-outbox.ts read and write. The schemas of
// time-outbox-schema.ts read them back; each client owns where they lie and the transaction around a rule.

/** The version of the stored formats this code writes. */
export const STORED_RECORD_VERSION = 1;

/** Whose events these are. The server never sees it: only this device keeps one person's events from another's session. */
export type OutboxHolder = { userId: string; organizationId: string };

/** The session and version an event expects on the server. */
type Expectation = { sessionId: string | null; version: number | null };

export type StoredTimeEvent = {
  /** The stored format's version. */
  version: typeof STORED_RECORD_VERSION;
  /** The idempotency key, created once when the person acted. It never changes on a resend. */
  operationId: string;
  userId: string;
  organizationId: string;
  /** The position in the person's queue; events are sent in this order, one after the other. */
  sequence: number;
  capturedAt: string;
  action: 'start' | 'switch' | 'end';
  selection: TimeActivitySelection | null;
  /**
   * The session and version this event expects on the server, fixed before its first send. Null
   * while the event before it has no answer yet: that answer names them.
   */
  expected: Expectation | null;
  /** The first send was the online clock call, under this same operation id. */
  triedOnline: boolean;
  /** The server's permanent answer, while the event waits for the person's decision. */
  verdict: { outcome: 'rejected' | 'conflict'; code: string } | null;
};

export type StoredClock = {
  /** The stored format's version. */
  version: typeof STORED_RECORD_VERSION;
  /** `userId:organizationId`, the record's key. */
  holder: string;
  userId: string;
  organizationId: string;
  /** The clock as the server last confirmed it, which the unsent events are applied to; null when unknown. */
  base: LiveClockState | null;
  /**
   * What the next event expects once the events before it were recorded: the session and version
   * the last answer left. An action a page kept behind them is taken in later and expects this.
   */
  after?: Expectation | undefined;
  /** When the device applied the answer that left `after`. */
  afterAt?: string | undefined;
  /** A later clock read supersedes this answer except for a tap still waiting to be saved. */
  beforeRead?: { after: Expectation; afterAt: string } | undefined;
  /** The operation ids the server recorded last, newest last: a kept copy that outlived its send is not taken in again. */
  recorded?: string[] | undefined;
  /** The wipe signal when the clock was last saved in the person's own session. */
  wipeGeneration: string;
};

/** One person's unsent time events in an organization, in the order they are sent, and their clock. */
export type TimeOutbox = { clock: StoredClock | null; events: StoredTimeEvent[] };

/** The key of a person and organization on the device. */
export function todayHolderKey(holder: { userId: string; organizationId: string }): string {
  return `${holder.userId}:${holder.organizationId}`;
}
