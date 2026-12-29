import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';

import {
  chainIsOnlyNotes,
  clockDeviceView,
  correctionOffered,
  correctionScope,
  deletionScope,
  withUnreadable,
} from '@werkflow/domain/time-outbox';
import {
  CLOCKED_OUT,
  SESSION_ID,
  WORKER,
  WORKING,
  capture,
  command,
  installTimeOutboxStorage,
  resetDevice,
  result,
  server,
} from '@/lib/testing/fixtures/time-outbox';
import { removeTimeEvents, settleFirstTimeEvent } from './time-outbox';
import { sessionReplacement } from './time-outbox-replacement';
import { sendTimeOutbox } from './time-outbox-send';
import { readTimeOutbox } from './time-outbox-store';

// The server answers `device_clock_wrong` when a send's `sentAt` is far from its receipt (decision
// record 0010, "a time event of a device whose clock is wrong is not recorded"). The phone keeps the
// event for the person's correction, but a slow connection must not look like a wrong clock.

installTimeOutboxStorage();
beforeEach(resetDevice);
/** Milliseconds a send has waited so far, on the clock that never jumps. */
let elapsed = 0;
beforeEach(() => {
  elapsed = 0;
  spyOn(performance, 'now').mockImplementation(() => elapsed);
});
afterEach(() => {
  mock.restore();
});

describe('a phone whose clock is wrong', () => {
  test('an event of a phone whose clock is wrong waits as a correction minutes after its tap', async () => {
    const start = command('start');
    await capture(WORKER, start, { at: '2026-11-11T08:58:00.000Z' });
    const { received, options } = server((envelope) =>
      result(envelope, { outcome: 'conflict', code: 'device_clock_wrong' }),
    );

    await sendTimeOutbox(WORKER, options);
    await sendTimeOutbox(WORKER, options);

    expect(received).toHaveLength(1);
    const view = clockDeviceView(await readTimeOutbox(WORKER), new Date('2026-11-11T09:00:00.000Z'));
    expect(view?.events).toEqual([
      expect.objectContaining({ operationId: start.operationId, status: 'correction' }),
    ]);
    expect(view && correctionOffered(view, CLOCKED_OUT)).toBe(true);
  });

  test('a send that waited in a dead spot is no wrong clock: the event stays pending and is sent again', async () => {
    await capture(WORKER, command('start'));
    const { received, options } = server((envelope, call) => {
      if (call > 1) return result(envelope, { outcome: 'accepted', code: 'accepted' });
      elapsed += 6 * 60_000;
      return result(envelope, { outcome: 'conflict', code: 'device_clock_wrong' });
    });

    await sendTimeOutbox(WORKER, options);
    const waiting = clockDeviceView(await readTimeOutbox(WORKER), new Date('2026-11-11T09:06:00.000Z'));
    expect(waiting?.status).toBe('pending');

    await sendTimeOutbox(WORKER, options);
    expect(received).toHaveLength(2);
    expect(received[1]?.sentAt).not.toBe(received[0]?.sentAt);
    expect((await readTimeOutbox(WORKER)).events).toEqual([]);
  });

  test('a phone that sets its clock right while it sends keeps the answer about the wrong clock', async () => {
    await capture(WORKER, command('start'));
    let now = new Date('2026-11-11T08:30:00.000Z');
    const { options } = server((envelope) => {
      now = new Date('2026-11-11T09:00:00.000Z');
      return result(envelope, { outcome: 'conflict', code: 'device_clock_wrong' });
    });

    await sendTimeOutbox(WORKER, { ...options, now: () => now });

    expect(clockDeviceView(await readTimeOutbox(WORKER), now)?.events[0]?.status).toBe('correction');
  });

  test('a late event stops as a correction on a slow connection too: its answer judges no clock', async () => {
    await capture(WORKER, command('start'));
    const { options } = server((envelope) => {
      elapsed += 6 * 60_000;
      return result(envelope, { outcome: 'conflict', code: 'correction_required' });
    });

    await sendTimeOutbox(WORKER, options);

    const view = clockDeviceView(await readTimeOutbox(WORKER), new Date('2026-11-12T10:00:00.000Z'));
    expect(view?.events[0]).toMatchObject({ status: 'correction', code: 'correction_required' });
  });
});

describe('a chain that is only notes', () => {
  /** What the phone holds once the server named its clock wrong at the chain's first event. */
  async function notesOf(actions: Parameters<typeof command>[], base = CLOCKED_OUT) {
    for (const [index, action] of actions.entries())
      await capture(WORKER, command(...action), { base, at: `2026-11-11T0${index + 1}:00:00.000Z` });
    const sends = server((envelope) => result(envelope, { outcome: 'conflict', code: 'device_clock_wrong' }));
    await sendTimeOutbox(WORKER, sends.options);
    return { sends, view: await shown() };
  }
  async function shown() {
    const view = clockDeviceView(await readTimeOutbox(WORKER), new Date('2026-11-11T09:00:00.000Z'));
    if (!view) throw new Error('the chain is shown');
    return view;
  }
  const ON_SERVER = { expectedSessionId: SESSION_ID, expectedVersion: 3 };

  test('no request covers a note, so none leaves the phone with one: neither a break nor a second session', async () => {
    const { view } = await notesOf([['start'], ['switch'], ['switch'], ['end'], ['start'], ['end']]);
    expect(chainIsOnlyNotes(view)).toBe(true);
    expect(correctionScope(view)).toEqual([]);
    expect(correctionOffered(view, CLOCKED_OUT)).toBe(true);
  });

  test('a tap behind the notes is a note too and is never sent', async () => {
    const { sends } = await notesOf([['start']]);
    await capture(WORKER, command('end'), { at: '2026-11-11T08:00:00.000Z' });
    await sendTimeOutbox(WORKER, sends.options);

    const view = await shown();
    expect(sends.received).toHaveLength(1);
    expect(view.events.map(({ status }) => status)).toEqual(['correction', 'held']);
    expect(correctionScope(view)).toEqual([]);
  });

  test('replaces no recorded end: its time says nothing about which end that is', async () => {
    const { view } = await notesOf([['end', ON_SERVER]], WORKING);
    expect(sessionReplacement(view, WORKING)).toBeNull();
    expect(sessionReplacement(view, CLOCKED_OUT)).toBeNull();
  });

  test('offers no addition for a session the server holds, running or ended', async () => {
    const { view } = await notesOf([['end', ON_SERVER]], WORKING);
    expect(correctionOffered(view, WORKING)).toBe(false);
    expect(correctionOffered(view, CLOCKED_OUT)).toBe(false);
  });

  test('a request whose form opened before the chain became notes removes none; the person’s deletion does', async () => {
    for (const [index, action] of ['start', 'end', 'start', 'end'].entries())
      await capture(WORKER, command(action), { at: `2026-11-01T0${index + 1}:00:00.000Z` });
    const opened = await shown();
    expect(opened.events[0]).toMatchObject({ status: 'failed', code: 'expired' });
    const covered = correctionScope(opened).map(({ operationId }) => operationId);
    expect(covered).toHaveLength(2);

    const wrong = server((envelope) => result(envelope, { outcome: 'conflict', code: 'device_clock_wrong' }));
    await sendTimeOutbox(WORKER, wrong.options);
    await removeTimeEvents(WORKER, covered, CLOCKED_OUT, 'filed', null);
    const right = server((envelope) => result(envelope, { outcome: 'accepted', code: 'accepted' }));
    await sendTimeOutbox(WORKER, right.options);
    expect(right.received).toEqual([]);
    const view = await shown();
    expect(view.events.map(({ status }) => status)).toEqual(['correction', 'held', 'held', 'held']);

    await removeTimeEvents(
      WORKER,
      view.events.map(({ operationId }) => operationId),
      CLOCKED_OUT,
      'deleted',
      null,
    );
    expect((await readTimeOutbox(WORKER)).events).toEqual([]);
  });

  test('a later answer to a note, as from another tab’s overlapping send, changes nothing', async () => {
    const { view } = await notesOf([['start'], ['end']]);
    const head = view.events[0]?.operationId ?? '';
    const at = new Date('2026-11-11T09:00:00.000Z');
    await settleFirstTimeEvent(
      WORKER,
      head,
      { kind: 'recorded', state: { sessionId: SESSION_ID, segmentId: null, version: 1 } },
      at,
    );
    await settleFirstTimeEvent(
      WORKER,
      head,
      { kind: 'stopped', verdict: { outcome: 'conflict', code: 'version_conflict' } },
      at,
    );
    expect(chainIsOnlyNotes(await shown())).toBe(true);
    expect((await shown()).events).toHaveLength(2);
  });

  describe('with a record this version cannot read', () => {
    /** A note of a fast clock at 10:00, then a tap at 09:10 once the clock was right: the stored order. */
    async function noteThenEarlierTap() {
      await capture(WORKER, command('start'), { at: '2026-11-11T10:00:00.000Z' });
      const wrong = server((envelope) =>
        result(envelope, { outcome: 'conflict', code: 'device_clock_wrong' }),
      );
      await sendTimeOutbox(WORKER, wrong.options);
      await capture(WORKER, command('end'), { at: '2026-11-11T09:10:00.000Z' });
      return shown();
    }
    const record = (capturedAt: string, setAside: boolean) => ({ key: 'unreadable', capturedAt, setAside });
    function shownWith(view: Awaited<ReturnType<typeof shown>>, ...records: ReturnType<typeof record>[]) {
      const marked = withUnreadable(view, records);
      if (!marked) throw new Error('the chain is shown');
      return marked;
    }
    const orderOf = (view: Awaited<ReturnType<typeof shown>>) =>
      view.events.map(({ action, status }) => (status === 'unreadable' ? status : `${action} ${status}`));

    test('one set aside leaves the stored order: the note stays the first event', async () => {
      const view = shownWith(await noteThenEarlierTap(), record('2026-11-11T08:00:00.000Z', true));
      expect(orderOf(view)).toEqual(['start correction', 'end held']);
      expect(view.status).toBe('stopped');
      expect(chainIsOnlyNotes(view)).toBe(true);
      expect(correctionScope(view)).toEqual([]);
    });

    test('a stop stands in front of the notes whatever its time, and is settled before them', async () => {
      const notes = await noteThenEarlierTap();
      expect(deletionScope(notes)).toEqual(notes.events);
      for (const at of ['2026-11-11T09:30:00.000Z', '2026-11-11T11:00:00.000Z']) {
        const view = shownWith(notes, record(at, false));
        expect(orderOf(view)).toEqual(['unreadable', 'start correction', 'end held']);
        expect(chainIsOnlyNotes(view)).toBe(true);
        expect(correctionScope(view)).toEqual([]);
        expect(correctionOffered(view, CLOCKED_OUT)).toBe(false);
        expect(deletionScope(view).map(({ operationId }) => operationId)).toEqual(['unreadable']);
      }
    });

    test('a request covers no record, also one between the taps of its session', async () => {
      const taps = [
        ['start', '06:00'],
        ['switch', '09:00'],
        ['end', '07:00'],
      ] as const;
      for (const [action, at] of taps)
        await capture(WORKER, command(action), { at: `2026-11-11T${at}:00.000Z` });
      const view = shownWith(await shown(), record('2026-11-11T08:00:00.000Z', false));
      expect(orderOf(view)).toEqual(['start pending', 'unreadable', 'switch held', 'end held']);
      expect(correctionScope(view).map(({ action }) => action)).toEqual(['start', 'switch', 'end']);
      expect(deletionScope(view)).toEqual(view.events);
    });

    test('a stop stands in front of the first event the sender holds back for it', async () => {
      const taps = ['2026-11-11T07:00:00.000Z', '2026-11-11T08:00:00.000Z', '2026-11-11T06:30:00.000Z'];
      for (const at of taps) await capture(WORKER, command('switch'), { at });
      const stop = '2026-11-11T07:30:00.000Z';
      const view = shownWith(await shown(), record(stop, false));
      expect(orderOf(view)).toEqual(['switch pending', 'unreadable', 'switch held', 'switch held']);

      const { received, options } = server((envelope) =>
        result(envelope, { outcome: 'accepted', code: 'accepted' }),
      );
      await sendTimeOutbox(WORKER, { ...options, stopAt: Date.parse(stop) });
      expect(received.map(({ capturedAt }) => capturedAt)).toEqual(taps.slice(0, 1));
    });
  });
});
