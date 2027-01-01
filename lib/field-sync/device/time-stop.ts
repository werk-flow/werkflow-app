'use client';

import type { OutboxHolder, StoredTimeEvent } from '@werkflow/domain/time-outbox-record';

const PREFIX = 'werkflow:time-stop:';
const onThisPage = new Map<string, string>();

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
