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

/** Let a storage read failure reach the transaction. After commit, clear only the copy it read. */
export function readTimeStop(operationId: string): { value: string; clear: () => void } | null {
  const key = PREFIX + operationId;
  const saved = localStorage.getItem(key);
  const value = saved ?? onThisPage.get(key);
  if (value === undefined) return null;
  return {
    value,
    clear() {
      if (saved === null) {
        if (onThisPage.get(key) === value) onThisPage.delete(key);
        return;
      }
      try {
        if (localStorage.getItem(key) === saved) localStorage.removeItem(key);
      } catch {
        // best-effort: a stop left after commit can only hold the event again.
      }
    },
  };
}
