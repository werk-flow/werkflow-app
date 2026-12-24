import { beforeEach, describe, expect, spyOn, test } from 'bun:test';

import {
  chainIsOnlyNotes,
  clockDeviceView,
  correctionOffered,
  correctionScope,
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
import { sessionReplacement } from './time-outbox-replacement';
import { sendTimeOutbox } from './time-outbox-send';
import { readTimeOutbox } from './time-outbox-store';

// The server answers `device_clock_wrong` when a send's `sentAt` is far from its receipt (decision
// record 0010, "a time event of a device whose clock is wrong is not recorded"). The phone keeps the
// event for the person's correction, but a slow connection must not look like a wrong clock.

installTimeOutboxStorage();
beforeEach(resetDevice);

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
    let elapsed = 0;
    using waited = spyOn(performance, 'now');
    waited.mockImplementation(() => elapsed);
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
    let elapsed = 0;
    using waited = spyOn(performance, 'now');
    waited.mockImplementation(() => elapsed);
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
});
