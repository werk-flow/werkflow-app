import { expect, test } from 'bun:test';
import { CLOCKED_OUT, WORKER, WORKING } from './fixtures/clock-state';
import { outboxAfterAnswer, outboxWithClock, outboxWithEvent } from './time-outbox';
import type { TimeOutbox } from './time-outbox-record';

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

test('an answer applied while the phone’s clock was ahead does not refuse the reads after it was set right', () => {
  const end = { kind: 'recorded', state: { sessionId: null, segmentId: null, version: null } } as const;
  const ahead = outboxAfterAnswer(tapped(), WORKER, 'end', end, at(300)) ?? EMPTY;
  const fresh = { state: WORKING, readAt: at(12) };
  expect(outboxWithClock(ahead, WORKER, fresh, 'one', at(12))?.clock?.base?.status).toBe('working');
  const next = outboxWithEvent(
    ahead,
    WORKER,
    {
      command: {
        operationId: 'break',
        action: 'switch',
        selection: { kind: 'break', allocationKind: 'none' },
        expectedSessionId: WORKING.sessionId,
        expectedVersion: 5,
      },
      base: WORKING,
      readAt: at(12),
      capturedAt: at(13),
      triedOnline: false,
      wipeGeneration: 'one',
    },
    at(13),
  );
  expect(next?.events[0]?.expected).toEqual({ sessionId: WORKING.sessionId, version: 5 });
});

test('events that wait keep the clock they stand on', () => {
  expect(outboxWithClock(tapped(), WORKER, { state: CLOCKED_OUT, readAt: at(20) }, 'one')).toBeNull();
});
