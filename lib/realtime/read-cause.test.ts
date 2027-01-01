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

describe('the tables still owed a committed read', () => {
  const start = (causes: ReturnType<typeof createReadCauses>, onlyEvents = true) =>
    causes.started(new AbortController().signal, onlyEvents);

  test('a failed or superseded read carries its tables into the next batch until it commits', () => {
    const causes = createReadCauses();
    causes.scheduled(rowChange);
    expect(start(causes)).toEqual(['jobs']);
    causes.scheduled({ ...rowChange, table: 'time_sessions' });
    causes.scheduled(rowChange);
    expect(start(causes)).toEqual(['jobs', 'time_sessions']);
    causes.scheduled({ ...rowChange, table: 'time_segments' });
    causes.committed();
    expect(start(causes)).toEqual(['time_segments']);
  });

  test('the same table changing again during the read belongs to the next read', () => {
    const causes = createReadCauses();
    causes.scheduled(rowChange);
    start(causes);
    causes.scheduled(rowChange);
    causes.committed();
    expect(start(causes)).toEqual(['jobs']);
  });

  for (const cause of ['join', 'focus', 'reconnect'] as const) {
    test(`a ${cause} resync still needs everything after an unsuccessful read`, () => {
      const causes = createReadCauses();
      causes.scheduled(resync(cause));
      expect(start(causes)).toBeNull();
      causes.scheduled({ ...rowChange, table: 'time_segments' });
      expect(start(causes)).toBeNull();
      causes.committed();
      causes.scheduled(rowChange);
      expect(start(causes)).toEqual(['jobs']);
    });
  }

  test('a reconnect and a row change in one batch need everything', () => {
    const causes = createReadCauses();
    causes.scheduled(resync('reconnect'));
    causes.scheduled({ ...rowChange, table: 'time_sessions' });
    expect(start(causes)).toBeNull();
  });

  test('a time change batched with database readiness still needs the whole view', () => {
    const causes = createReadCauses();
    causes.scheduled(resync('join'));
    causes.scheduled({ ...rowChange, table: 'time_sessions' });
    expect(start(causes)).toBeNull();
  });

  test('manual reads, empty batches and a suspension all require the full answer', () => {
    const causes = createReadCauses();
    expect(start(causes)).toBeNull();
    causes.committed();
    causes.scheduled(rowChange);
    expect(start(causes, false)).toBeNull();
    causes.committed();
    causes.scheduled(rowChange);
    causes.held();
    expect(start(causes)).toBeNull();
  });
});
