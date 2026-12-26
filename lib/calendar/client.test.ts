import { setImmediate } from 'node:timers/promises';
import { expect, jest, spyOn, test } from 'bun:test';
import { preserveTestProperties } from '@/lib/testing/test-properties';
import { getCalendarBoard, fetchCalendarWindow } from './client';

test('one calendar owner signal cancels both private fetch transports', async () => {
  const controller = new AbortController();
  const observed: Array<AbortSignal | null | undefined> = [];
  const cancelableFetch = Object.assign(
    (_request: Parameters<typeof fetch>[0], options?: RequestInit): Promise<Response> =>
      new Promise<Response>((_resolve, reject) => {
        observed.push(options?.signal);
        options?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Cancelled', 'AbortError')),
          { once: true },
        );
      }),
    { preconnect: globalThis.fetch.preconnect },
  );
  const fetchMock = spyOn(globalThis, 'fetch').mockImplementation(cancelableFetch);
  try {
    const dates = { organizationId: 'contract-org', fromDate: '2026-09-08', toDate: '2026-09-09' };
    const reads = [
      fetchCalendarWindow(
        { ...dates, from: '2026-09-07T22:00:00Z', to: '2026-09-09T21:59:59Z' },
        controller.signal,
      ),
      getCalendarBoard(dates, controller.signal),
    ];
    expect(observed).toEqual([controller.signal, controller.signal]);
    controller.abort();
    expect(await Promise.all(reads)).toEqual([
      { success: false, error: 'calendar_read_failed' },
      { success: false, error: 'calendar_read_failed' },
    ]);
  } finally {
    controller.abort();
    fetchMock.mockRestore();
  }
});

test('both calendar reads are sent once more when their connection broke', async () => {
  const restoreOnline = preserveTestProperties(globalThis.navigator, 'onLine');
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
  const addresses: string[] = [];
  const breaksOnce = Object.assign(
    async (request: Parameters<typeof fetch>[0]): Promise<Response> => {
      const address = String(request);
      addresses.push(address);
      if (addresses.indexOf(address) === addresses.length - 1) throw new TypeError('Failed to fetch');
      return Response.json({ success: false, error: 'organization_changed' }, { status: 403 });
    },
    { preconnect: globalThis.fetch.preconnect },
  );
  const fetchMock = spyOn(globalThis, 'fetch').mockImplementation(breaksOnce);
  jest.useFakeTimers();
  try {
    const dates = { organizationId: 'contract-org', fromDate: '2026-09-08', toDate: '2026-09-09' };
    const reads = [
      fetchCalendarWindow({ ...dates, from: '2026-09-07T22:00:00Z', to: '2026-09-09T21:59:59Z' }),
      getCalendarBoard(dates),
    ];
    await setImmediate();
    jest.runAllTimers();
    // The answer of the second request arrives, not the failure of the first.
    expect(await Promise.all(reads)).toEqual([
      { success: false, error: 'organization_changed' },
      { success: false, error: 'organization_changed' },
    ]);
    expect(addresses).toHaveLength(4);
  } finally {
    jest.useRealTimers();
    fetchMock.mockRestore();
    restoreOnline();
  }
});
