import { TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import type { HeadAnswer } from './time-outbox';
import { answerOf, type TimeEventResponse } from './time-outbox-answer';
import type { StoredTimeEvent } from './time-outbox-record';

// How one person's chain leaves a phone (decision record 0010, "One chain"): the first event alone,
// and the next one only after the server recorded it, because each event names the session and
// version the one before it left. An event's envelope never changes between sends, so the server
// records it once whatever is resent.

/** The operation of one event. Only `sentAt` is new on each send. */
export function timeEventEnvelope(event: StoredTimeEvent, sentAt: Date): Record<string, unknown> {
  return {
    operationId: event.operationId,
    kind: TIME_TRANSITION_KIND,
    capturedAt: event.capturedAt,
    sentAt: sentAt.toISOString(),
    organizationId: event.organizationId,
    actorUserId: event.userId,
    payload: {
      action: event.action,
      expectedSessionId: event.expected?.sessionId ?? null,
      expectedVersion: event.expected?.version ?? null,
      selection: event.selection,
      acknowledgeLong: false,
    },
  };
}

/** What sending a chain needs of its client. */
type ChainClient = {
  /** The chain's first event as the device holds it now. */
  head: () => Promise<StoredTimeEvent | undefined>;
  /** Sends one event for its person; null without an answer, or while the session is not that person's. */
  send: (event: StoredTimeEvent) => Promise<TimeEventResponse | null>;
  /** Applies the server's answer to the event in the device's store. */
  settle: (event: StoredTimeEvent, answer: HeadAnswer) => Promise<unknown>;
  /** No event tapped at or after this time is sent; null or absent for none. */
  stopAt?: number | null | undefined;
};

/**
 * Sends a chain from its first event until the server does not record one: without signal, on a
 * `retry`, or on an event that now waits for the person. Throws only when the device's store fails.
 * Callers serialize it: two passes at once would only resend.
 */
export async function sendTimeChain({ head, send, settle, stopAt }: ChainClient): Promise<void> {
  for (;;) {
    const event = await head();
    if (!event || event.verdict) return;
    if (Date.parse(event.capturedAt) >= (stopAt ?? Number.POSITIVE_INFINITY)) return;
    const response = await send(event);
    const answer = response && answerOf(response, event);
    if (!answer) return;
    await settle(event, answer);
    if (answer.kind === 'stopped') return;
  }
}
