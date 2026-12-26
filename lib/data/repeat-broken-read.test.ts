import { setImmediate } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';

import { CLOCK_ORGANIZATION_ID, RUNNING_CLOCK_STATE } from '../../tests/ui-contracts/clock-state-fixture';
import { fetchCurrentClockState } from '@/lib/time-tracking/state-client';
import { preserveTestProperties } from '@/lib/testing/test-properties';
import { readInBackground } from './background-read-client';

const PAUSE_MS = 1_000;

/** The two background transports: each sends through repeatBrokenRead and turns a failure into its own code. */
const transports = [
  {
    name: 'a registered background read',
    read: (signal?: AbortSignal) => readInBackground('own-vacation-overview', {}, signal),
    answer: { success: true, overview: null },
    failure: { success: false, error: 'background_read_failed' },
  },
  {
    name: "the clock's read",
    read: (signal?: AbortSignal) => fetchCurrentClockState(CLOCK_ORGANIZATION_ID, signal),
    answer: { success: true, state: RUNNING_CLOCK_STATE },
    failure: { success: false, error: 'time_state_read_failed' },
  },
];

const restoreGlobals = preserveTestProperties(globalThis, 'fetch', 'window');
const restoreOnline = preserveTestProperties(globalThis.navigator, 'onLine');
let requests: { url: string; init: RequestInit | undefined }[] = [];

function setOnline(online: boolean): void {
  Object.defineProperty(globalThis.navigator, 'onLine', { value: online, configurable: true });
}

/** Answers the requests in order; one past the end never settles, except by its signal. */
function network(...answers: (() => Promise<Response>)[]): void {
  const send = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const answer = answers[requests.length];
    requests.push({ url: String(input), init });
    if (answer) return answer();
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });
  };
  Object.defineProperty(globalThis, 'fetch', { value: send, configurable: true, writable: true });
}

const broken = (): Promise<Response> => Promise.reject(new TypeError('Failed to fetch'));

/** What the read answered so far, or 'waiting', once every pending promise has run. */
async function soFar(read: Promise<unknown>): Promise<unknown> {
  let result: unknown = 'waiting';
  void read.then((value) => {
    result = value;
  });
  await setImmediate();
  return result;
}

beforeEach(() => {
  jest.useFakeTimers();
  requests = [];
  setOnline(true);
  Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
});
afterEach(() => {
  jest.useRealTimers();
  restoreGlobals();
  restoreOnline();
});

describe.each(transports)('$name', ({ read, answer, failure }) => {
  test('repeats a read whose connection broke once, after the pause', async () => {
    network(broken, async () => Response.json(answer));
    const result = read();
    expect(await soFar(result)).toBe('waiting');
    jest.advanceTimersByTime(PAUSE_MS - 1);
    expect(await soFar(result)).toBe('waiting');
    expect(requests).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(await soFar(result)).toMatchObject(answer);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
  });

  test('counts as failed when the repeat breaks too', async () => {
    network(broken, broken);
    const result = read();
    await soFar(result);
    jest.advanceTimersByTime(PAUSE_MS);
    expect(await soFar(result)).toEqual(failure);
    jest.runAllTimers();
    await setImmediate();
    expect(requests).toHaveLength(2);
  });

  test.each([
    ['a refusal', () => Response.json({ success: false, error: 'not_authorized' }, { status: 403 })],
    ['a server error', () => Response.json({ success: false, error: 'unexpected_error' }, { status: 500 })],
    ['an unreadable body', () => new Response('upstream detail', { status: 502 })],
  ])('never repeats %s of the server', async (_name, respond) => {
    network(async () => respond());
    expect(await soFar(read())).toMatchObject({ success: false });
    jest.runAllTimers();
    await setImmediate();
    expect(requests).toHaveLength(1);
  });

  test('fails at once without network', async () => {
    setOnline(false);
    network(broken);
    expect(await soFar(read())).toEqual(failure);
    jest.runAllTimers();
    await setImmediate();
    expect(requests).toHaveLength(1);
  });

  test('still repeats when the network goes and returns in the pause', async () => {
    network(broken, async () => Response.json(answer));
    const result = read();
    await soFar(result);
    setOnline(false);
    window.dispatchEvent(new Event('offline'));
    expect(await soFar(result)).toBe('waiting');
    setOnline(true);
    jest.advanceTimersByTime(PAUSE_MS);
    expect(await soFar(result)).toMatchObject(answer);
  });

  test('never repeats a read its caller aborted', async () => {
    network();
    const caller = new AbortController();
    const result = read(caller.signal);
    caller.abort();
    expect(await soFar(result)).toEqual(failure);
    jest.runAllTimers();
    await setImmediate();
    expect(requests).toHaveLength(1);
  });

  test('ends at once when its caller aborts in the pause, and sends no second request', async () => {
    network(broken);
    const caller = new AbortController();
    const result = read(caller.signal);
    expect(await soFar(result)).toBe('waiting');
    caller.abort();
    expect(await soFar(result)).toEqual(failure);
    jest.runAllTimers();
    await setImmediate();
    expect(requests).toHaveLength(1);
  });
});
