'use client';

import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import type { TimeEventResponse } from '@werkflow/domain/time-outbox-answer';
import type { OutboxHolder, StoredTimeEvent } from '@werkflow/domain/time-outbox-record';
import { sendTimeChain, timeEventEnvelope } from '@werkflow/domain/time-outbox-send';
import { settleFirstTimeEvent } from './time-outbox';
import { readTimeOutbox } from './time-outbox-store';

// Sends one person's unsent time events to `POST /api/field-sync/v1/operations` from the browser.
// @werkflow/domain/time-outbox-send owns the order and the envelope.

export type TimeOutboxSendOptions = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now: () => Date;
  /**
   * The access token of the browser's session when that session is the holder's, else null. The
   * request carries it as its bearer token, so the server records the event for exactly the person
   * checked here, whatever another tab does to the shared cookies meanwhile.
   */
  holdersToken: () => Promise<string | null>;
  /**
   * The tap time of a kept action this version cannot read (kept-clock-actions.ts): no event tapped
   * at or after it is sent, so nothing is recorded past an action the server never saw.
   */
  stopAt?: number | null;
};

async function sendEvent(
  event: StoredTimeEvent,
  options: TimeOutboxSendOptions,
): Promise<TimeEventResponse | null> {
  // Checked before every send: the session can end, or change its person, between two events.
  const token = await options.holdersToken();
  if (!token) return null;
  const startedMs = performance.now();
  let response: Response;
  try {
    response = await options.fetch(FIELD_SYNC_OPERATIONS_PATH, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ operations: [timeEventEnvelope(event, options.now())] }),
    });
  } catch {
    // best-effort: without signal the event stays pending for the next trigger.
    return null;
  }
  try {
    const body: unknown = await response.json();
    return { status: response.status, body, waitedMs: performance.now() - startedMs };
  } catch {
    // best-effort: a body that is no JSON says nothing about the event; it stays pending.
    return null;
  }
}

/** Sends the holder's chain as far as the server records it now. Callers serialize it (clock-device.ts). */
export function sendTimeOutbox(holder: OutboxHolder, options: TimeOutboxSendOptions): Promise<void> {
  return sendTimeChain({
    head: async () => (await readTimeOutbox(holder)).events[0],
    send: (event) => sendEvent(event, options),
    settle: (event, answer) => settleFirstTimeEvent(holder, event.operationId, answer, options.now()),
    stopAt: options.stopAt,
  });
}
