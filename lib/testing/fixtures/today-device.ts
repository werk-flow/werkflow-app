import { afterAll } from 'bun:test';
import { preserveTestProperties } from '../test-properties';

import type { FieldSyncToday } from '@/lib/field-sync/today-snapshot';
import type { TodayHolder } from '@/lib/field-sync/device/today-sync';

// What the today snapshot's unit tests share (lib/field-sync/device/today-*.test.ts): the origin's
// localStorage, the person and the day, and a server that answers each refresh. The phone keeps
// one snapshot of the current Berlin day for the signed-in person and organization (decision
// record 0010, "Device data"), in real IndexedDB semantics (fake-indexeddb).

/** localStorage, shared by every tab of an origin: the stand-in for another tab's wipe signal. */
class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length(): number {
    return this.values.size;
  }
  clear(): void {
    this.values.clear();
  }
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

/** Gives the test file an empty localStorage of its own, as every tab of one origin shares it. */
export function installMemoryLocalStorage(): void {
  afterAll(preserveTestProperties(globalThis, 'localStorage'));
  globalThis.localStorage = new MemoryStorage();
}

/** Lets every queued task and IndexedDB event run; no clock is involved. */
export async function letQueuedWorkRun(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

export const MORNING = new Date('2026-11-09T06:42:00.000Z'); // 07:42 in Berlin

export const holder: TodayHolder = {
  userId: '9a000000-0000-4000-8000-000000000001',
  organizationId: '9a000000-0000-4000-8000-0000000000a1',
};

export function snapshot(overrides: Partial<FieldSyncToday> = {}): FieldSyncToday {
  return {
    version: 'v1',
    berlinDate: '2026-11-09',
    validUntil: '2026-11-09T23:00:00.000Z',
    ...holder,
    assignments: [
      {
        jobId: '9a000000-0000-4000-8000-000000000021',
        jobNumber: 'AUF-2026-21',
        title: 'Heizung tauschen',
        requestedOutcome: null,
        plannedWorkingMinutes: null,
        visits: [{ startAt: '2026-11-09T07:00:00.000Z', endAt: '2026-11-09T09:00:00.000Z' }],
        customerName: 'Familie Muster',
        customerPhone: null,
        siteName: 'Wohnhaus',
        siteAddress: 'Musterweg 1, 10115 Berlin',
        accessNotes: null,
        contactName: null,
        contactRole: null,
        contactPhone: null,
        project: null,
        instructions: [],
      },
    ],
    ...overrides,
  };
}

export async function databaseNames(): Promise<string[]> {
  return (await indexedDB.databases()).flatMap((info) => (info.name ? [info.name] : []));
}

/** A fetch that answers once with the given response and records the request. */
export function answer(response: Response | Error) {
  const requests: Request[] = [];
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    requests.push(new Request(new URL(url, 'http://localhost'), init));
    if (response instanceof Error) throw response;
    return response;
  };
  return { send, requests };
}
