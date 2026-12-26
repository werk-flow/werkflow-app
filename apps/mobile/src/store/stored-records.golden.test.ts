import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { CLOCKED_OUT } from '@werkflow/domain/fixtures/clock-state';
import {
  type HeadAnswer,
  outboxAfterAnswer,
  outboxWithClock,
  outboxWithEvent,
} from '@werkflow/domain/time-outbox';
import { anna, annaElsewhere, ben, BREAK, clock, CONFIRMED } from '../outbox/fixtures';
import { NO_WIPE_SIGNAL } from '../outbox/outbox';
import { createOutboxStore } from '../outbox/outbox-store';
import { createDayStore } from './day-store';
import { createDeviceStore, type DeviceStore } from './device-store';
import { memoryDatabase, todayOf } from './fixtures';
import golden from './stored-records.golden.json';

// Append a sample for a new format. Never refresh an old one: a phone can still hold it.
beforeEach(() => void setSystemTime(CONFIRMED));
afterEach(() => void setSystemTime());

const job = { allocationKind: 'job', jobId: '30000000-0000-4000-8000-000000000001' } as const;
const unallocated = { allocationKind: 'unallocated', jobId: null } as const;
const selections = {
  work: [
    { kind: 'work', ...job },
    { kind: 'work', ...unallocated },
  ],
  travel: [
    { kind: 'travel', ...job, travelRoute: 'company_to_site', travelRole: 'driver' },
    { kind: 'travel', ...unallocated, travelRoute: 'other', travelRole: 'passenger' },
  ],
  break: [BREAK],
  standby: [{ kind: 'standby', allocationKind: 'none', standbyContext: 'remote' }],
  callout: [
    { kind: 'callout', ...job },
    { kind: 'callout', ...unallocated },
  ],
  internal_activity: [
    { kind: 'internal_activity', allocationKind: 'internal_activity', internalType: 'meeting' },
  ],
} satisfies Record<TimeActivitySelection['kind'], TimeActivitySelection[]>;

async function writeRows(device: DeviceStore) {
  await createDayStore(device).save(todayOf(anna.userId));
  const store = createOutboxStore(device);
  const start = '2026-12-23T06:00:00.000Z';
  const working = {
    ...clock.state,
    clockInTime: start,
    statusStartedAt: start,
    fetchedAt: CONFIRMED.toISOString(),
  };
  const idle = { ...CLOCKED_OUT, organizationId: anna.organizationId, fetchedAt: CONFIRMED.toISOString() };
  await store.change(anna, (current) =>
    outboxWithClock(current, anna, { state: idle, readAt: CONFIRMED }, NO_WIPE_SIGNAL),
  );
  const at = (minute: number) => new Date(CONFIRMED.getTime() + minute * 60_000);
  let sequence = 0;
  async function tap(owner: typeof anna, selection: TimeActivitySelection | null) {
    const base = owner === ben ? working : null;
    const operationId = `50000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
    await store.change(owner, (current) =>
      outboxWithEvent(current, owner, {
        command: {
          operationId,
          action: !selection ? 'end' : current.events.length || base ? 'switch' : 'start',
          selection,
          expectedSessionId: base?.sessionId ?? null,
          expectedVersion: base?.sessionVersion ?? null,
        },
        base,
        readAt: CONFIRMED,
        capturedAt: at(sequence),
        triedOnline: false,
        wipeGeneration: NO_WIPE_SIGNAL,
      }),
    );
    return operationId;
  }
  for (const selection of Object.values(selections).flat()) await tap(anna, selection);
  await tap(anna, null);

  // The clock remembers an accepted tap even while the next one is stopped.
  const answer = (owner: typeof anna, id: string, result: HeadAnswer, minute: number) =>
    store.change(owner, (current) => outboxAfterAnswer(current, owner, id, result, at(minute)));
  const recorded = await tap(ben, BREAK);
  const stopped = await tap(ben, null);
  await answer(
    ben,
    recorded,
    { kind: 'recorded', state: { sessionId: working.sessionId, segmentId: null, version: 4 } },
    15,
  );
  await answer(
    ben,
    stopped,
    { kind: 'stopped', verdict: { outcome: 'conflict', code: 'version_conflict' } },
    16,
  );

  // With no confirmed clock the answer leaves a null base, still needed by the next tap.
  const started = await tap(annaElsewhere, { kind: 'work', ...unallocated });
  const rejected = await tap(annaElsewhere, null);
  await answer(
    annaElsewhere,
    started,
    {
      kind: 'recorded',
      state: { sessionId: '40000000-0000-4000-8000-000000000002', segmentId: null, version: 1 },
    },
    17,
  );
  await answer(
    annaElsewhere,
    rejected,
    { kind: 'stopped', verdict: { outcome: 'rejected', code: 'invalid' } },
    18,
  );
}

function schema(sqlite: Database) {
  return sqlite
    .query("SELECT sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND sql IS NOT NULL ORDER BY rowid")
    .all();
}

function column(field: string, value: string | number): unknown {
  if ((field === 'snapshot' || field === 'record') && typeof value === 'string') return JSON.parse(value);
  return value;
}

function rows(sqlite: Database, table: string) {
  return sqlite
    .query<Record<string, string | number>, []>(`SELECT * FROM ${table} ORDER BY rowid`)
    .all()
    .map((row) =>
      Object.fromEntries(Object.entries(row).map(([field, value]) => [field, column(field, value)])),
    );
}

// A reader can ignore an added field, and a writer can move on. Keep even those old fields pinned.
test('earlier phone records and schemas are immutable: append new samples and their digests', () => {
  const digest = (entry: unknown) => Bun.CryptoHasher.hash('sha256', JSON.stringify(entry), 'hex');
  expect(golden.schemas.map(digest)).toEqual([
    'f3427b2374ff11bb21b1e211ae7a1d7f165641ade7a2cff42c1199bf9f7b154a',
    'd0d62ebf74227b090295ace7524dbc5a08103fcb429bbae8f3b1f26a0154a277',
  ]);
  expect(golden.records.map(digest)).toEqual([
    'dff799047b77f4dc60c2cb12ca31e3330dcae26e56508b541e65839343411ab6',
  ]);
  expect(golden.sessions.map(digest)).toEqual([
    '4a4d669d2242fdbfb920a84adfd12f24a6921bbe0896236d97fb36db7253154f',
    '1ed164abc9d751e6abbb2c1afabb2d6f8abf2232faa5fc9576d389e7816f35da',
    '08de0c5189cc6a399691b7a8d6d3607f9acf05e2d0e1cb48dc35f75f743146a5',
    '12f5ed565411d9c7d56a8f7baf790db5b06a18138e735d8b56c083def8ec48dc',
  ]);
  expect(digest(golden.storage)).toBe('f468d0bafb2f2525f8008aaa6adc912af5346d76099c6b29a12bd1b94c0668f9');
});

const latest = { user_version: golden.schemas.length };
test('each migration has a golden schema at its user_version', async () => {
  const { phone, parts } = memoryDatabase();
  // migrate runs one exec per migration in a single transaction. Look before the next exec,
  // including the final PRAGMA, to see even the versions a fresh installation skips over.
  const schemas: unknown[] = [];
  let started = false;
  phone.meddle = (sql) => {
    const sqlite = phone.file?.sqlite;
    if (!sqlite?.inTransaction || sql === 'COMMIT') return;
    if (started) schemas.push({ user_version: schemas.length + 1, structure: schema(sqlite) });
    started = true;
  };
  const version = await createDeviceStore(parts).use((db) => db.first('PRAGMA user_version'));
  expect(version, 'Append a schema for the new user_version.').toEqual(latest);
  expect(schemas).toEqual(golden.schemas);
});

test('every table and every row written today has a matching golden record', async () => {
  const { phone, parts } = memoryDatabase();
  await writeRows(createDeviceStore(parts));
  const sqlite = phone.file?.sqlite;
  if (!sqlite) throw new Error('No database was written.');
  const query = "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*'";
  const tables = sqlite.query<{ name: string }, []>(query).all();
  const written: unknown = Object.fromEntries(
    tables.map(({ name }) => {
      const samples = rows(sqlite, name);
      expect(samples.length, `Exercise the writer for ${name}.`).toBeGreaterThan(0);
      return [name, samples];
    }),
  );
  expect(written, 'Add a golden sample of the new stored shape.').toEqual(golden.records.at(-1));
});

type Records = (typeof golden.records)[number];

function restoreRows(sqlite: Database, records: Records) {
  for (const [table, entries] of Object.entries(records)) {
    if (!sqlite.query('SELECT 1 FROM sqlite_schema WHERE name = ?').get(table)) continue;
    for (const entry of entries) {
      const fields = Object.keys(entry);
      const values = Object.values(entry).map((value) =>
        typeof value === 'object' ? JSON.stringify(value) : value,
      );
      sqlite
        .query(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`)
        .run(...values);
    }
  }
}

async function expectTime(device: DeviceStore, records: Records) {
  const store = createOutboxStore(device);
  for (const { record } of records.time_clocks) {
    const { userId, organizationId, base } = record;
    const events = records.time_events
      .filter((row) => row.user_id === userId && row.organization_id === organizationId)
      .map((row) => row.record);
    const kept = await store.read({ userId, organizationId });
    expect(kept).toEqual<unknown>({
      readable: true,
      unreadable: [],
      next: events[0],
      outbox: {
        events,
        clock: { ...record, base: base && { ...base, activeJobInfo: null, resumeJobInfo: null } },
      },
    });
  }
}

for (const { user_version, structure } of golden.schemas)
  for (const [index, records] of golden.records.entries())
    test(`today's readers recover sample ${index + 1} from a user_version ${user_version} file`, async () => {
      const directory = mkdtempSync(join(tmpdir(), 'werkflow-records-'));
      try {
        const path = join(directory, golden.storage.database);
        {
          using sqlite = new Database(path);
          for (const { sql } of structure) sqlite.run(sql);
          sqlite.run(`PRAGMA user_version = ${user_version}`);
          restoreRows(sqlite, records);
        }
        using sqlite = new Database(path, { readonly: false, create: false });
        const { phone, parts } = memoryDatabase();
        phone.key = golden.storage.keys['store-key'];
        phone.file = { sqlite, key: phone.key };
        const device = createDeviceStore(parts);
        expect(await createDayStore(device).read(anna)).toEqual(todayOf(anna.userId));
        expect(sqlite.query('PRAGMA user_version').get()).toEqual(latest);
        expect(golden.schemas.at(-1)?.structure).toEqual<unknown>(schema(sqlite));
        if (user_version >= 2) await expectTime(device, records);
      } finally {
        rmSync(directory, { recursive: true });
      }
    });
