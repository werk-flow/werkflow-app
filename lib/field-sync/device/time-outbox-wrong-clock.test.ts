import { beforeEach, describe, expect, spyOn, test } from 'bun:test';

import { clockDeviceView, correctionOffered } from '@werkflow/domain/time-outbox';
import {
  CLOCKED_OUT,
  WORKER,
  capture,
  command,
  installTimeOutboxStorage,
  resetDevice,
  result,
  server,
} from '@/lib/testing/fixtures/time-outbox';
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
