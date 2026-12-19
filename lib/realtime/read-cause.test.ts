import { describe, expect, test } from 'bun:test';

import type { RealtimeChangeEvent, RealtimeResyncCause } from './events';
import { createReadCauses, readCauseHeaders } from './read-cause';

const resync = (cause: RealtimeResyncCause): RealtimeChangeEvent => ({
  table: 'jobs',
  eventType: 'UPDATE',
  new: null,
  old: null,
  cause,
});
const rowChange: RealtimeChangeEvent = { table: 'jobs', eventType: 'UPDATE', new: { id: 'a' }, old: null };

function startRead(causes: ReturnType<typeof createReadCauses>, onlyEvents = true): Record<string, string> {
  const signal = new AbortController().signal;
  causes.started(signal, onlyEvents);
  return readCauseHeaders(signal);
}

describe('the read cause of a live-view read', () => {
  test('a read only join catch-ups asked for says so with the fixed value', () => {
    const causes = createReadCauses();
    causes.scheduled(resync('join'));
    causes.scheduled(resync('join'));
    expect(startRead(causes)).toEqual({ 'x-werkflow-read': 'join-catch-up' });
  });

  test('any other cause, or a caller waiting for the read, leaves it untagged', () => {
    const causes = createReadCauses();
    expect(startRead(causes)).toEqual({});
    for (const other of [resync('focus'), resync('reconnect'), rowChange]) {
      causes.scheduled(resync('join'));
      causes.scheduled(other);
      expect(startRead(causes)).toEqual({});
    }
    causes.scheduled(resync('join'));
    expect(startRead(causes, false)).toEqual({});
  });

  test('a read answers the events before it; later events belong to the next read', () => {
    const causes = createReadCauses();
    causes.scheduled(rowChange);
    expect(startRead(causes)).toEqual({});
    causes.scheduled(resync('join'));
    expect(startRead(causes)).toEqual({ 'x-werkflow-read': 'join-catch-up' });
    expect(startRead(causes)).toEqual({});
    expect(readCauseHeaders(undefined)).toEqual({});
  });
});
