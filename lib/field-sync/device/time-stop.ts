'use client';

import { DEVICE_CLOCK_WRONG } from '@werkflow/domain/time-outbox';
import type { OutboxHolder, StoredTimeEvent } from '@werkflow/domain/time-outbox-record';
import { storedTimeEventSchema } from '@werkflow/domain/time-outbox-schema';

const PREFIX = 'werkflow:time-stop:';
const onThisPage = new Map<string, string>();
const stopSchema = storedTimeEventSchema.shape.verdict.unwrap().extend({
  userId: storedTimeEventSchema.shape.userId,
  organizationId: storedTimeEventSchema.shape.organizationId,
});

/** Keep only the holder and verdict when IndexedDB could not save the answer. */
export function keepTimeStop(
  { userId, organizationId }: OutboxHolder,
  operationId: string,
  { outcome, code }: NonNullable<StoredTimeEvent['verdict']>,
): void {
  const key = PREFIX + operationId;
  const value = JSON.stringify({ userId, organizationId, outcome, code });
  try {
    localStorage.setItem(key, value);
  } catch {
    // Both stores refused the stop. This page can still keep the chain from going out.
    onThisPage.set(key, value);
  }
}

function verdictFor(event: StoredTimeEvent, value: string): StoredTimeEvent['verdict'] {
  try {
    const { userId, organizationId, outcome, code } = stopSchema.parse(JSON.parse(value));
    return userId === event.userId && organizationId === event.organizationId ? { outcome, code } : null;
  } catch {
    // The operation has a stop we cannot read. Nothing may use its time.
    return { outcome: 'conflict', code: DEVICE_CLOCK_WRONG };
  }
}

/** Only a writer supplies cleanup, and it runs that cleanup only after its transaction commits. */
export function withTimeStops(stored: StoredTimeEvent[], afterCommit?: (() => void)[]): StoredTimeEvent[] {
  const storage = localStorage;
  return stored.map((event) => {
    const key = PREFIX + event.operationId;
    // A failure to read storage itself must abort the transaction.
    const saved = storage.getItem(key);
    const value = saved ?? onThisPage.get(key);
    if (value === undefined) return event;
    const verdict = verdictFor(event, value);
    if (!verdict) return event;
    afterCommit?.push(() => {
      if (saved === null) {
        if (onThisPage.get(key) === value) onThisPage.delete(key);
        return;
      }
      try {
        if (storage.getItem(key) === saved) storage.removeItem(key);
      } catch {
        // best-effort: a stop left after commit can only hold the event again.
      }
    });
    return event.verdict ? event : { ...event, verdict };
  });
}
