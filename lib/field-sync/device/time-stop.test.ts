import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { IDBObjectStore } from 'fake-indexeddb';
import { clockDeviceView, correctionScope, type ClockDeviceView } from '@werkflow/domain/time-outbox';
import {
  COLLEAGUE,
  OTHER_COMPANY,
  WORKER,
  accepting,
  capture,
  command,
  installTimeOutboxStorage,
  resetDevice,
  result,
  server,
  storage,
} from '@/lib/testing/fixtures/time-outbox';
import { preserveTestProperties } from '@/lib/testing/test-properties';
import { holdClock, outboxChanged } from './clock-device';
import { removeTimeEvents, retryFirstTimeEvent, settleFirstTimeEvent } from './time-outbox';
import { sendTimeOutbox } from './time-outbox-send';
import { changeTimeOutbox, readTimeOutbox, readWholeTimeOutbox } from './time-outbox-store';

installTimeOutboxStorage();
beforeEach(resetDevice);
afterEach(() => mock.restore());

const WRONG = { outcome: 'conflict', code: 'device_clock_wrong' } as const;
const REFUSED = { outcome: 'rejected', code: 'invalid' } as const;
const RIGHT_TIME = new Date('2026-11-11T09:00:00.000Z');

function full(): never {
  throw new DOMException('The quota is exceeded.', 'QuotaExceededError');
}

for (const [verdict, status] of [
  [WRONG, 'correction'],
  [REFUSED, 'failed'],
] as const) {
  test(`a full outbox keeps ${verdict.code} across reads and sends nothing when the clock is right`, async () => {
    const start = command('start');
    await capture(WORKER, start);
    const { received, options } = server((event, call) =>
      result(event, call === 1 ? verdict : { outcome: 'accepted', code: 'accepted' }),
    );
    spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(full);
    const [first] = await Promise.allSettled([
      sendTimeOutbox(WORKER, { ...options, now: () => new Date('2026-11-11T07:01:00.000Z') }),
    ]);
    await sendTimeOutbox(WORKER, { ...options, now: () => RIGHT_TIME });

    expect(received).toHaveLength(1);
    expect(first.status).toBe('fulfilled');
    expect(storage.get(`werkflow:time-stop:${start.operationId}`)).toBe(
      JSON.stringify({ ...WORKER, ...verdict }),
    );
    const view = clockDeviceView(await readTimeOutbox(WORKER), RIGHT_TIME);
    expect(view?.events[0]).toMatchObject({ status, code: verdict.code });
    expect((await readWholeTimeOutbox()).events[0]?.verdict).toEqual(verdict);
  });
}

test('this tab shows the correction as soon as the failed write settles', async () => {
  const restore = preserveTestProperties(globalThis, 'window');
  Object.assign(globalThis, { window: new EventTarget() });
  const views: (ClockDeviceView | null)[] = [];
  const start = command('start');
  try {
    await capture(WORKER, start);
    const release = await holdClock(WORKER, (view) => views.push(view), '');
    try {
      spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(full);
      const settled = await settleFirstTimeEvent(
        WORKER,
        start.operationId,
        { kind: 'stopped', verdict: WRONG },
        RIGHT_TIME,
      );
      expect(settled.deviceHoldsEvents).toBe(true);
      expect(settled.outbox.events[0]?.verdict).toEqual(WRONG);
      await outboxChanged();
      expect(views.at(-1)?.events[0]).toMatchObject({ status: 'correction', code: WRONG.code });
    } finally {
      release();
    }
  } finally {
    restore();
  }
});

/** A new page sees only the event in IndexedDB and the stop the previous page left. */
async function waitingStart(verdict: typeof WRONG | typeof REFUSED, holder = WORKER) {
  const start = command('start');
  await capture(holder, start);
  const key = `werkflow:time-stop:${start.operationId}`;
  storage.set(key, JSON.stringify({ ...holder, ...verdict }));
  return { key, operationId: start.operationId };
}

test('a later tap stays behind the notes and the successful transaction saves the stop in IndexedDB', async () => {
  const { key, operationId } = await waitingStart(WRONG);
  const end = command('end');
  await capture(WORKER, end, { at: '2026-11-11T06:00:00.000Z' });
  expect(storage.has(key)).toBe(false);
  const view = clockDeviceView(await readTimeOutbox(WORKER), RIGHT_TIME);
  expect(view?.events.map((event) => [event.operationId, event.status])).toEqual([
    [operationId, 'correction'],
    [end.operationId, 'held'],
  ]);
  expect(view && correctionScope(view)).toEqual([]);
  const { received, options } = accepting();
  await sendTimeOutbox(WORKER, options);
  expect(received).toEqual([]);
});

test('deleting a stopped head removes its key and leaves the tap behind it as a note', async () => {
  const start = command('start');
  await capture(WORKER, start);
  const end = command('end');
  await capture(WORKER, end);
  const key = `werkflow:time-stop:${start.operationId}`;
  storage.set(key, JSON.stringify({ ...WORKER, ...WRONG }));
  await removeTimeEvents(WORKER, [start.operationId], null, 'deleted', null);
  expect(storage.has(key)).toBe(false);
  expect((await readTimeOutbox(WORKER)).events).toEqual([
    expect.objectContaining({ operationId: end.operationId, verdict: WRONG }),
  ]);
});

test('a failed retry keeps the refusal until a successful retry lets the same event through once', async () => {
  const { key, operationId } = await waitingStart(REFUSED);
  spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(full);
  await expect(retryFirstTimeEvent(WORKER)).rejects.toThrow();
  expect(storage.has(key)).toBe(true);
  const { received, options } = accepting();
  await sendTimeOutbox(WORKER, options);
  expect(received).toEqual([]);
  await retryFirstTimeEvent(WORKER);
  expect(storage.has(key)).toBe(false);
  await sendTimeOutbox(WORKER, options);
  expect(received.map((event) => event.operationId)).toEqual([operationId]);
});

test('cleanup preserves a replacement from another tab and the committed verdict wins', async () => {
  const { key } = await waitingStart(WRONG);
  const replacement = JSON.stringify({ ...WORKER, ...REFUSED });
  await changeTimeOutbox(WORKER, () => {
    storage.set(key, replacement);
    return null;
  });
  expect(storage.get(key)).toBe(replacement);
  expect((await readTimeOutbox(WORKER)).events[0]?.verdict).toEqual(WRONG);
  await changeTimeOutbox(WORKER, () => null);
  expect(storage.has(key)).toBe(false);
});

test('the worker sends only their own chain and leaves both other holders stopped', async () => {
  const colleague = await waitingStart(WRONG, COLLEAGUE);
  const other = await waitingStart(REFUSED, OTHER_COMPANY);
  const start = command('start');
  await capture(WORKER, start);
  const { received, options } = accepting();
  for (const holder of [WORKER, COLLEAGUE, OTHER_COMPANY]) await sendTimeOutbox(holder, options);
  expect(received.map((event) => event.operationId)).toEqual([start.operationId]);
  expect(storage.has(colleague.key)).toBe(true);
  expect(storage.has(other.key)).toBe(true);
});

test('a matching operation id alone cannot apply or clear another holder’s stop', async () => {
  for (const holder of [COLLEAGUE, OTHER_COMPANY]) {
    const { key } = await waitingStart(WRONG);
    storage.set(key, JSON.stringify({ ...holder, ...WRONG }));
    const { received, options } = accepting();
    await sendTimeOutbox(WORKER, options);
    expect(received).toHaveLength(1);
    expect(storage.has(key)).toBe(true);
  }
});

test('when both writes fail the open page holds the stop until IndexedDB can take it', async () => {
  const start = command('start');
  await capture(WORKER, start);
  spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(full);
  spyOn(localStorage, 'setItem').mockImplementationOnce(full);
  const { received, options } = server((event) => result(event, WRONG));
  await sendTimeOutbox(WORKER, options);
  expect(storage.size).toBe(0);
  await sendTimeOutbox(WORKER, options);
  expect(received).toHaveLength(1);
  const key = `werkflow:time-stop:${start.operationId}`;
  await changeTimeOutbox(WORKER, () => {
    // The transaction saw only the in-memory stop. Another tab has since saved its own.
    storage.set(key, JSON.stringify({ ...WORKER, ...WRONG }));
    return null;
  });
  expect(storage.has(key)).toBe(true);
  storage.delete(key);
  expect((await readTimeOutbox(WORKER)).events[0]?.verdict).toEqual(WRONG);
});

for (const [onPage, inBrowser] of [
  [WRONG, REFUSED],
  [REFUSED, WRONG],
] as const) {
  test(`with ${onPage.code} on the page and ${inBrowser.code} from another tab, the clock is wrong until one committed change clears both`, async () => {
    const start = command('start');
    await capture(WORKER, start);
    spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(full);
    spyOn(localStorage, 'setItem').mockImplementationOnce(full);
    await settleFirstTimeEvent(WORKER, start.operationId, { kind: 'stopped', verdict: onPage }, RIGHT_TIME);
    storage.set(`werkflow:time-stop:${start.operationId}`, JSON.stringify({ ...WORKER, ...inBrowser }));
    const outbox = await readTimeOutbox(WORKER);
    expect(outbox.events[0]?.verdict).toEqual(WRONG);
    const view = clockDeviceView(outbox, RIGHT_TIME);
    expect(view && correctionScope(view)).toEqual([]);
    await changeTimeOutbox(WORKER, ({ clock, events }) => ({
      clock,
      events: events.map((event) => ({ ...event, verdict: null })),
    }));
    expect(storage.size).toBe(0);
    expect((await readTimeOutbox(WORKER)).events[0]?.verdict).toBeNull();
  });
}

for (const [first, next] of [
  [WRONG, REFUSED],
  [REFUSED, WRONG],
] as const) {
  test(`when no write fits, ${next.code} after ${first.code} leaves the clock wrong`, async () => {
    const start = command('start');
    await capture(WORKER, start);
    spyOn(IDBObjectStore.prototype, 'put').mockImplementation(full);
    for (const verdict of [first, next])
      await settleFirstTimeEvent(WORKER, start.operationId, { kind: 'stopped', verdict }, RIGHT_TIME);
    expect((await readTimeOutbox(WORKER)).events[0]?.verdict).toEqual(WRONG);
  });
}

test('when localStorage cannot be read, no event leaves and no change commits', async () => {
  await capture(WORKER, command('start'));
  const { received, options } = accepting();
  spyOn(localStorage, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage unavailable', 'SecurityError');
  });
  await expect(sendTimeOutbox(WORKER, options)).rejects.toThrow();
  expect(received).toEqual([]);
  await expect(readWholeTimeOutbox()).rejects.toThrow();
  await expect(capture(WORKER, command('end'))).rejects.toThrow();
});

test('an unreadable stop makes the event a note that can neither send nor prefill a correction', async () => {
  const { key } = await waitingStart(REFUSED);
  const { received, options } = accepting();
  for (const value of ['{', JSON.stringify({ ...WORKER, outcome: 'unknown', code: 'invalid' })]) {
    storage.set(key, value);
    await sendTimeOutbox(WORKER, options);
    expect(received).toEqual([]);
    const outbox = await readTimeOutbox(WORKER);
    expect(outbox.events[0]?.verdict).toEqual(WRONG);
    const view = clockDeviceView(outbox, RIGHT_TIME);
    expect(view && correctionScope(view)).toEqual([]);
  }
});

test('a failed commit of a recorded event still needs the server’s replay', async () => {
  const start = command('start');
  await capture(WORKER, start);
  const { received, options } = server((event, call) => {
    const outcome = call === 1 ? 'accepted' : 'replayed';
    return result(event, { outcome, code: outcome });
  });
  spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(full);
  await expect(sendTimeOutbox(WORKER, options)).rejects.toThrow();
  expect(storage.size).toBe(0);
  await sendTimeOutbox(WORKER, options);
  expect(received.map((event) => event.operationId)).toEqual([start.operationId, start.operationId]);
  expect((await readTimeOutbox(WORKER)).events).toEqual([]);
});
