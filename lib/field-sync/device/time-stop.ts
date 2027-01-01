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

/** What a stored stop says to `holder`: null when it belongs to someone else. */
export function stopVerdict(holder: OutboxHolder, value: string): StoredTimeEvent['verdict'] {
  try {
    const { userId, organizationId, outcome, code } = stopSchema.parse(JSON.parse(value));
    return userId === holder.userId && organizationId === holder.organizationId ? { outcome, code } : null;
  } catch {
    // The operation has a stop we cannot read. Nothing may use its time.
    return { outcome: 'conflict', code: DEVICE_CLOCK_WRONG };
  }
}

function clockIsWrong(holder: OutboxHolder, operationId: string): boolean {
  try {
    return readTimeStops(operationId).some(
      ({ value }) => stopVerdict(holder, value)?.code === DEVICE_CLOCK_WRONG,
    );
  } catch {
    // No stop can be read, so the answer at hand is the only one to keep.
    return false;
  }
}

/**
 * Keep only the holder and verdict when IndexedDB could not save the answer. A later answer never
 * replaces a wrong clock: the event stays a note that nobody can retry.
 */
export function keepTimeStop(
  holder: OutboxHolder,
  operationId: string,
  { outcome, code }: NonNullable<StoredTimeEvent['verdict']>,
): void {
  if (clockIsWrong(holder, operationId)) return;
  const { userId, organizationId } = holder;
  const key = PREFIX + operationId;
  const value = JSON.stringify({ userId, organizationId, outcome, code });
  try {
    localStorage.setItem(key, value);
  } catch {
    // Both stores refused the stop. This page can still keep the chain from going out.
    onThisPage.set(key, value);
  }
}

/**
 * Every copy of the operation's stop: the browser's, and this page's when a write was refused. A storage
 * read failure reaches the transaction. After commit, clear only the copies it read.
 */
export function readTimeStops(operationId: string): { value: string; clear: () => void }[] {
  const key = PREFIX + operationId;
  const stops: { value: string; clear: () => void }[] = [];
  const saved = localStorage.getItem(key);
  if (saved !== null)
    stops.push({
      value: saved,
      clear() {
        try {
          if (localStorage.getItem(key) === saved) localStorage.removeItem(key);
        } catch {
          // best-effort: a stop left after commit can only hold the event again.
        }
      },
    });
  const held = onThisPage.get(key);
  if (held !== undefined)
    stops.push({
      value: held,
      clear() {
        if (onThisPage.get(key) === held) onThisPage.delete(key);
      },
    });
  return stops;
}
