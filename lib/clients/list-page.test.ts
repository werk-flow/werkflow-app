import { setImmediate } from 'node:timers/promises';
import { expect, jest, spyOn, test } from 'bun:test';
import { resolve } from 'node:path';
import { preserveTestProperties } from '@/lib/testing/test-properties';
import { fetchCustomerPage } from './list-page';

test('customer page GET exercises current authorization and the shared bounded reader', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/customer-page-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});

test('customer page transport retains cancellation and rejects malformed or foreign rows', async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const organizationId = '10000000-0000-4000-8000-000000000001';
  let body: unknown = { clients: [], total: 61 };
  globalThis.fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const params = new URL(String(input), 'http://localhost').searchParams;
      expect(params.get('search')).toBe('Kontakt & Ort');
      expect(params.get('view')).toBe('archiviert');
      expect(init?.signal).toBe(controller.signal);
      expect(init?.cache).toBe('no-store');
      return Response.json(body);
    },
    { preconnect: originalFetch.preconnect },
  );
  try {
    const input = { organizationId, page: 2, search: 'Kontakt & Ort', view: 'archiviert' as const };
    expect(await fetchCustomerPage(input, controller.signal)).toEqual({ clients: [], total: 61 });
    body = { clients: [], total: -1 };
    await expect(fetchCustomerPage(input, controller.signal)).rejects.toThrow();
    body = {
      clients: [
        {
          id: organizationId,
          organizationId: '10000000-0000-4000-8000-000000000002',
          name: 'Foreign',
          clientType: 'privat',
          customerNumber: null,
          email: null,
          phone: null,
          address: null,
          notes: null,
          createdAt: '',
          updatedAt: '',
          matchedSites: [],
          matchedSiteTotal: 0,
        },
      ],
      total: 1,
    };
    await expect(fetchCustomerPage(input, controller.signal)).rejects.toThrow('customer_page_scope_changed');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a customer page read is sent once more when its connection broke', async () => {
  const restoreOnline = preserveTestProperties(globalThis.navigator, 'onLine');
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
  const fetchMock = spyOn(globalThis, 'fetch')
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(Response.json({ clients: [], total: 61 }));
  jest.useFakeTimers();
  try {
    // Settled, so a read that fails before the timers run is reported by the assertion below.
    const read = Promise.allSettled([
      fetchCustomerPage(
        { organizationId: '10000000-0000-4000-8000-000000000001', page: 1, search: '', view: 'aktiv' },
        new AbortController().signal,
      ),
    ]);
    await setImmediate();
    jest.runAllTimers();
    expect(await read).toEqual([{ status: 'fulfilled', value: { clients: [], total: 61 } }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
    fetchMock.mockRestore();
    restoreOnline();
  }
});
