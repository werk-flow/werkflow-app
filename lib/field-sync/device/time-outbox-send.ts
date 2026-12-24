'use client';

import { FIELD_SYNC_OPERATIONS_PATH, TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import type { HeadAnswer } from '@werkflow/domain/time-outbox';
import { answerOf } from '@werkflow/domain/time-outbox-answer';
import type { OutboxHolder, StoredTimeEvent } from '@werkflow/domain/time-outbox-record';
import { settleFirstTimeEvent } from './time-outbox';
import { readTimeOutbox } from './time-outbox-store';

// Sends one person's unsent time events to `POST /api/field-sync/v1/operations`
// (decision record 0010): the first event of the chain, alone, and the next
// one only after the server recorded it, because each event names the session
// and version the one before it left. An event's envelope never changes
// between sends, so the server records it once whatever is resent.

export type TimeOutboxSendOptions = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now: () => Date;
  /** A clock that never jumps (`performance.now()`): how long an answer took. */
  elapsedMs: () => number;
  /**
   * The access token of the browser's session when that session is the holder's, else null. The
   * request carries it as its bearer token, so the server records the event for exactly the person
   * checked here, whatever another tab does to the shared cookies meanwhile. The envelope names no
   * person.
   */
  holdersToken: () => Promise<string | null>;
  /**
   * The tap time of a kept action this version cannot read (kept-clock-actions.ts): no event tapped
   * at or after it is sent, so nothing is recorded past an action the server never saw.
   */
  stopAt?: number | null;
};

function envelopeOf(event: StoredTimeEvent, sentAt: Date): Record<string, unknown> {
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

async function sendEvent(
  event: StoredTimeEvent,
  token: string,
  options: TimeOutboxSendOptions,
): Promise<HeadAnswer | null> {
  const startedMs = options.elapsedMs();
  let response: Response;
  try {
    response = await options.fetch(FIELD_SYNC_OPERATIONS_PATH, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ operations: [envelopeOf(event, options.now())] }),
    });
  } catch {
    // best-effort: without signal the event stays pending for the next trigger.
    return null;
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    // best-effort: a body that is no JSON says nothing about the event; it stays pending.
    return null;
  }
  return answerOf({ status: response.status, body, waitedMs: options.elapsedMs() - startedMs }, event);
}

/**
 * Sends the holder's chain from its first event until the server does not record one: without
 * signal, on a `retry`, or on an event that now waits for the person. Throws only when the device
 * storage fails. Callers serialize it (clock-device.ts): two passes at once would only resend.
 */
export async function sendTimeOutbox(holder: OutboxHolder, options: TimeOutboxSendOptions): Promise<void> {
  for (;;) {
    const [head] = (await readTimeOutbox(holder)).events;
    if (!head || head.verdict) return;
    if (Date.parse(head.capturedAt) >= (options.stopAt ?? Number.POSITIVE_INFINITY)) return;
    // Checked before every send: the session can end, or change its person, between two events.
    const token = await options.holdersToken();
    if (!token) return;
    const answer = await sendEvent(head, token, options);
    if (!answer) return;
    await settleFirstTimeEvent(holder, head.operationId, answer, options.now());
    if (answer.kind === 'stopped') return;
  }
}
