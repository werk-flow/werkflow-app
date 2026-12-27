import { expect, test } from 'bun:test';
import { CLOCKED_OUT, WORKER, WORKING } from './fixtures/clock-state';
import { outboxAfterAnswer, outboxWithClock, outboxWithEvent } from './time-outbox';
import type { TimeOutbox } from './time-outbox-record';
import { storedHolderClockSchema } from './time-outbox-schema';

const at = (minute: number): Date => new Date(Date.UTC(2026, 10, 11, 7, minute));
const EMPTY: TimeOutbox = { clock: null, events: [] };

/** A phone whose clock knew `WORKING` and took the tap „Erfassung beenden“ at 7:10. */
function tapped(): TimeOutbox {
  const outbox = outboxWithEvent(EMPTY, WORKER, {
    command: {
      operationId: 'end',
      action: 'end',
      selection: null,
      expectedSessionId: WORKING.sessionId,
      expectedVersion: 3,
    },
    base: WORKING,
    readAt: at(0),
    capturedAt: at(10),
    triedOnline: false,
    wipeGeneration: 'one',
  });
  if (!outbox) throw new Error('The outbox refused the tap.');
  return outbox;
}

test('the last confirmed clock is kept without names, and with the ids the server recorded', () => {
  const recorded = outboxAfterAnswer(
    tapped(),
    WORKER,
    'end',
    { kind: 'recorded', state: { sessionId: WORKING.sessionId, segmentId: null, version: 4 } },
    at(11),
  );
  const kept = outboxWithClock(recorded ?? EMPTY, WORKER, { state: WORKING, readAt: at(12) }, 'one');
  expect(kept?.clock).toMatchObject({ base: { status: 'working', activeJobInfo: null }, recorded: ['end'] });
  // What the server recorded before that read is in it, so the next tap expects the read's session.
  expect(kept?.clock?.after).toBeUndefined();
});

test('a tap kept across a settlement and newer reads expects the settlement but keeps the newest base', () => {
  const start = outboxWithEvent(EMPTY, WORKER, {
    command: {
      operationId: 'start',
      action: 'start',
      selection: WORKING.currentActivity,
      expectedSessionId: null,
      expectedVersion: null,
    },
    base: CLOCKED_OUT,
    readAt: at(0),
    capturedAt: at(1),
    triedOnline: false,
    wipeGeneration: 'one',
  });
  const recorded = outboxAfterAnswer(
    start ?? EMPTY,
    WORKER,
    'start',
    { kind: 'recorded', state: { sessionId: WORKING.sessionId, segmentId: null, version: 1 } },
    at(3),
  );
  const first = outboxWithClock(recorded ?? EMPTY, WORKER, { state: WORKING, readAt: at(4) }, 'one');
  const latest = outboxWithClock(first ?? EMPTY, WORKER, { state: WORKING, readAt: at(5) }, 'one');
  if (!latest) throw new Error('The confirmed clock was refused.');
  const stored = { clock: storedHolderClockSchema.parse(latest.clock), events: [] };
  const end = (readAt: Date | null, minute: number, base: typeof WORKING) =>
    outboxWithEvent(stored, WORKER, {
      command: {
        operationId: 'end',
        action: 'end',
        selection: null,
        expectedSessionId: base.sessionId,
        expectedVersion: base.sessionVersion,
      },
      base,
      readAt,
      capturedAt: at(minute),
      triedOnline: false,
      wipeGeneration: 'one',
    });
  const delayed = end(at(0), 2, CLOCKED_OUT);
  expect(delayed?.events[0]?.expected).toEqual({ sessionId: WORKING.sessionId, version: 1 });
  expect(delayed?.clock?.base?.sessionVersion).toBe(3);
  // A later tap, including one after an offline restart, stands on the read.
  for (const readAt of [at(5), null])
    expect(end(readAt, 6, WORKING)?.events[0]?.expected).toEqual({
      sessionId: WORKING.sessionId,
      version: 3,
    });
});

test('a read from before the last recorded event never replaces the clock that has it', () => {
  const recorded = outboxAfterAnswer(
    tapped(),
    WORKER,
    'end',
    { kind: 'recorded', state: { sessionId: null, segmentId: null, version: null } },
    at(11),
  );
  expect(recorded?.clock?.base?.status).toBe('clocked_out');
  expect(outboxWithClock(recorded ?? EMPTY, WORKER, { state: WORKING, readAt: at(9) }, 'one')).toBeNull();
});

test('events that wait keep the clock they stand on', () => {
  expect(outboxWithClock(tapped(), WORKER, { state: CLOCKED_OUT, readAt: at(20) }, 'one')).toBeNull();
});
