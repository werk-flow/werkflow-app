import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { deriveClockActions, selectionForPickedJob } from '@werkflow/copy/clock-actions';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { CLOCKED_OUT } from '@werkflow/domain/fixtures/clock-state';
import {
  type HeadAnswer,
  outboxAfterAnswer,
  outboxWithClock,
  outboxWithEvent,
} from '@werkflow/domain/time-outbox';
import { todayHolderKey } from '@werkflow/domain/time-outbox-record';
import { anna, annaElsewhere, ben, BREAK, clock, CONFIRMED } from '../outbox/fixtures';
import { NO_WIPE_SIGNAL } from '../outbox/outbox';
import { createOutboxStore } from '../outbox/outbox-store';
import { createDayStore, type Owner } from './day-store';
import { createDeviceStore, type DeviceStore } from './device-store';
import { keptOf, memoryDatabase, packOf, todayOf } from './fixtures';
import { createPackStore } from './pack-store';
import { expectWork, workWriters } from './stored-work.fixture';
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

const start = '2026-12-23T06:00:00.000Z';
const working = {
  ...clock.state,
  clockInTime: start,
  statusStartedAt: start,
  fetchedAt: CONFIRMED.toISOString(),
};
const idle = { ...CLOCKED_OUT, organizationId: anna.organizationId, fetchedAt: CONFIRMED.toISOString() };

function outboxWriters(device: DeviceStore) {
  const store = createOutboxStore(device);
  const at = (minute: number) => new Date(CONFIRMED.getTime() + minute * 60_000);
  const keep = (owner: Owner, state: LiveClockState) =>
    store.change(owner, (current) =>
      outboxWithClock(current, owner, { state, readAt: CONFIRMED }, NO_WIPE_SIGNAL),
    );
  const answer = (owner: Owner, id: string, result: HeadAnswer, minute: number) =>
    store.change(owner, (current) => outboxAfterAnswer(current, owner, id, result, at(minute)));
  let sequence = 0;
  async function tap(
    owner: Owner,
    selection: TimeActivitySelection | null,
    base: LiveClockState | null = null,
  ) {
    const operationId = `50000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
    await store.change(owner, (current) =>
      outboxWithEvent(current, owner, {
        command: {
          operationId,
          action: !selection
            ? 'end'
            : base || (current.events.length && current.events.at(-1)?.action !== 'end')
              ? 'switch'
              : 'start',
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
  return { tap, answer, keep };
}

async function writeRows(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const { tap, answer, keep } = outboxWriters(device);
  await keep(anna, idle);
  for (const selection of Object.values(selections).flat()) await tap(anna, selection);
  await tap(anna, null);

  // The clock remembers an accepted tap even while the next one is stopped.
  const recorded = await tap(ben, BREAK, working);
  const stopped = await tap(ben, null, working);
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

function dayWithTimes() {
  const day = todayOf(ben.userId);
  const [assignment] = day.assignments;
  if (!assignment) throw new Error('The day needs an assignment.');
  return {
    ...day,
    version: '2',
    assignments: [
      {
        ...assignment,
        jobNumber: 'AUF-42',
        requestedOutcome: 'Filter erneuern',
        plannedWorkingMinutes: 75,
        visits: [{ startAt: '2026-12-23T08:00:00.000Z', endAt: '2026-12-23T09:15:00.000Z' }],
        customerName: 'Musterbetrieb',
        customerPhone: '00000 123',
        siteName: 'Werkstatt',
        siteAddress: 'Testweg 4, 00000 Musterstadt',
        accessNotes: 'Eingang am Hof',
        contactName: 'Alex Beispiel',
        contactRole: 'Hausmeister',
        contactPhone: '00000 456',
        instructions: assignment.instructions.map((instruction) => ({
          ...instruction,
          groupLabel: 'Wartung',
          notes: 'Ersatz liegt bereit',
          required: false,
          done: true,
        })),
      },
      { ...assignment, jobId: 'c0000000-0000-4000-8000-000000000002', project: null, instructions: [] },
    ],
  };
}

// A tap uses the phone's defaults. A resumed activity can carry the other qualifiers from the server.
function transitions(state: LiveClockState | null) {
  return deriveClockActions(state).flatMap((action) =>
    action.kind === 'transition' ? [action.selection] : [],
  );
}

function clockSamples() {
  const automatic = {
    breakMode: 'automatic',
    autoBreakThresholdMinutes: 330,
    autoBreakDurationMinutes: 25,
    secondStep: { thresholdMinutes: 540, durationMinutes: 45 },
  } as const;
  const legacy: LiveClockState = {
    ...working,
    captureModel: 'legacy',
    legacyOpen: true,
    sessionId: null,
    sessionVersion: null,
    currentActivity: null,
    resumeActivity: null,
    activeJobId: null,
    recoveryReason: 'unusually_long',
  };
  const travel = createActivitySelection('travel', job.jobId);
  const active: LiveClockState = {
    ...working,
    breakPolicy: automatic,
    currentActivity: travel,
    resumeActivity: travel,
    currentSegmentId: '60000000-0000-4000-8000-000000000001',
    statusStartedAt: '2026-12-23T10:00:00.000Z',
    todayMinutes: 240,
    workMinutes: 201,
    breakMinutes: 25,
    trackedBreakMinutes: 16,
    standbyMinutes: 37,
    uncountedStandbyMinutes: 14,
    standbyCountsAsWorkingTime: false,
    travelMinutes: 29,
    calloutMinutes: 11,
    internalMinutes: 8,
    timelineSegments: [
      { type: 'work', minutes: 100 },
      { type: 'break', minutes: 16 },
      { type: 'work', minutes: 124 },
    ],
  };
  return { legacy, active, automatic, travel };
}

async function writeOtherRows(device: DeviceStore) {
  await createDayStore(device).save({ day: dayWithTimes(), confirmedAt: CONFIRMED.toISOString() });
  const { keep, tap, answer } = outboxWriters(device);
  const { legacy, active, automatic, travel } = clockSamples();
  const other = { userId: ben.userId, organizationId: annaElsewhere.organizationId };
  // Only this legacy clock has no waiting tap. Read it first, before another owner's read clears it.
  await keep(ben, legacy);
  const extra: TimeActivitySelection[] = [
    ...transitions(working),
    ...transitions({ ...working, currentActivity: travel }),
    ...transitions({ ...working, currentActivity: BREAK, resumeActivity: travel }),
    selectionForPickedJob(working, job.jobId),
    { kind: 'travel', ...job, travelRoute: 'home_to_site', travelRole: 'passenger' },
    { kind: 'travel', ...job, travelRoute: 'site_to_site', travelRole: 'driver' },
    { kind: 'travel', ...unallocated, travelRoute: 'site_to_company', travelRole: 'driver' },
    createActivitySelection('standby'),
    { kind: 'standby', allocationKind: 'none', standbyContext: 'on_site' },
    createActivitySelection('internal_activity'),
    { kind: 'internal_activity', allocationKind: 'internal_activity', internalType: 'training' },
    { kind: 'internal_activity', allocationKind: 'internal_activity', internalType: 'other' },
  ];
  const distinct = new Map(extra.map((selection) => [JSON.stringify(selection), selection]));
  for (const selection of distinct.values()) await tap(anna, selection, active);
  await keep(other, { ...idle, organizationId: other.organizationId, dayBreakPolicy: automatic });
  for (const selection of transitions(null)) await tap(other, selection);
  // A tap without a confirmed clock stands alone. A recorded end resets both expectations.
  const firstTrip = transitions(null).find((selection) => selection.kind === 'travel');
  if (!firstTrip) throw new Error('The phone must offer travel before clock-in.');
  await tap(annaElsewhere, firstTrip);
  const previous = { ...anna, userId: 'e0000000-0000-4000-8000-000000000003' };
  const ended = await tap(previous, null, working);
  await tap(previous, createActivitySelection('work'));
  await answer(
    previous,
    ended,
    { kind: 'recorded', state: { sessionId: null, segmentId: null, version: null } },
    30,
  );
}

// A server read replaces the clock after a recorded end. It keeps what the end left, and where recovery starts.
async function writeRereadRows(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const { keep, tap, answer } = outboxWriters(device);
  const ended = await tap(anna, null, working);
  await answer(
    anna,
    ended,
    { kind: 'recorded', state: { sessionId: null, segmentId: null, version: null } },
    -1,
  );
  await keep(anna, {
    ...working,
    recoveryMeasuredFrom: '2026-12-22T17:00:00.000Z',
    recoveryReason: 'unusually_long',
  });
  await tap(anna, BREAK);
}

// A break keeps the job it interrupted once the server no longer names it.
async function writeWithheldBreakRows(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const { keep } = outboxWriters(device);
  const paused: LiveClockState = {
    ...working,
    status: 'on_break',
    isOnBreak: true,
    breakStartTime: '2026-12-23T10:00:00.000Z',
    statusStartedAt: '2026-12-23T10:00:00.000Z',
    sessionVersion: (working.sessionVersion ?? 0) + 1,
    currentSegmentId: '60000000-0000-4000-8000-000000000002',
    currentActivity: BREAK,
    resumeActivity: { kind: 'work', ...job },
    activeJobId: null,
    activeJobInfo: null,
  };
  await keep(anna, paused);
  await keep(anna, { ...paused, resumeActivity: { kind: 'work', ...unallocated } });
}

function fullPack(): ReturnType<typeof packOf> {
  const pack = packOf('c0000000-0000-4000-8000-000000000002', anna);
  const list = <Item>(item: Item) => ({ items: [item], overflow: false });
  return {
    ...pack,
    version: '2',
    job: {
      ...pack.job,
      jobNumber: 'AUF-42',
      sourceNumber: 'ALT-7',
      requestedOutcome: 'Filter erneuern',
      priority: 'hoch',
      plannedDate: '2026-12-23',
      plannedTime: '09:00',
      plannedWorkingMinutes: 75,
      customerName: 'Musterbetrieb',
      customerPhone: '00000 123',
      siteName: 'Werkstatt',
      siteAddress: 'Testweg 4, 00000 Musterstadt',
      accessNotes: 'Eingang am Hof',
      contactName: 'Alex Beispiel',
      contactRole: 'Hausmeister',
      contactPhone: '00000 456',
      project: { id: 'c1000000-0000-4000-8000-000000000001', name: 'Neubau', projectNumber: 'PRJ-1' },
    },
    executionState: 'in_progress',
    executionVersion: 3,
    nextAction: 'finish',
    instructions: list({
      id: 'd0000000-0000-4000-8000-000000000001',
      content: 'Filter wechseln',
      itemKind: 'instruction',
      groupLabel: 'Wartung',
      notes: 'Ersatz liegt bereit',
      requirementState: 'required',
      isCompleted: true,
      completionVersion: 2,
    }),
    evidence: list({
      id: 'd1000000-0000-4000-8000-000000000001',
      revisionId: 'd2000000-0000-4000-8000-000000000001',
      kind: 'work_report',
      status: 'submitted',
      title: 'Arbeitsnachweis',
    }),
    documents: list({ id: 'd3000000-0000-4000-8000-000000000001', name: 'Plan.pdf' }),
    materialLines: list({
      id: 'd4000000-0000-4000-8000-000000000001',
      itemId: 'd5000000-0000-4000-8000-000000000001',
      name: 'Filter',
      unit: 'Stk',
      plannedQuantity: 2.5,
      takenQuantity: 1,
      usedQuantity: 1,
      returnedQuantity: 0,
      jobTakenQuantity: 2,
      jobUsedQuantity: 1,
      jobReturnedQuantity: 1,
      preferredLocation: { id: 'd6000000-0000-4000-8000-000000000001', name: 'Hauptlager' },
    }),
    ownTime: list({
      id: 'd7000000-0000-4000-8000-000000000001',
      entryType: 'clock_in',
      timestamp: start,
      jobId: 'c0000000-0000-4000-8000-000000000002',
    }),
    blockers: list({
      id: 'd8000000-0000-4000-8000-000000000001',
      kind: 'material',
      reason: 'Filter fehlt',
      details: 'Lieferung am Montag',
      nextReviewDate: '2026-12-28',
    }),
  };
}

async function writePacks(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const store = createPackStore(device);
  await store.save(packOf('c0000000-0000-4000-8000-000000000001', anna), '1');
  await store.save(fullPack(), '1');
}

// The phone redacts a refused job at once: its pack loses its content, and the day keeps the ID.
async function writeRefusal(device: DeviceStore) {
  const day = dayWithTimes();
  const pack = packOf('c0000000-0000-4000-8000-000000000002', ben);
  const kept = { day, confirmedAt: CONFIRMED.toISOString() };
  const store = createDayStore(device);
  await store.save(kept);
  await createPackStore(device).save(pack, day.version);
  await store.refuseJob(ben, pack.job.id, kept, [pack.job.id]);
}

async function writeRefusalWithoutDay(device: DeviceStore) {
  const until = Date.parse(todayOf(ben.userId).validUntil);
  const jobId = 'c0000000-0000-4000-8000-000000000001';
  await createDayStore(device).refuseJob(ben, jobId, { until }, [jobId]);
}

function schema(sqlite: Database) {
  return sqlite
    .query("SELECT sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND sql IS NOT NULL ORDER BY rowid")
    .all();
}

function column(field: string, value: string | number | Uint8Array | null): unknown {
  if (value instanceof Uint8Array) return value.toBase64();
  if (
    [
      'snapshot',
      'record',
      'pack',
      'payload',
      'answer',
      'form',
      'booking',
      'articles',
      'gates',
      'draft',
    ].includes(field) &&
    typeof value === 'string'
  )
    return JSON.parse(value);
  return value;
}

function rows(sqlite: Database, table: string) {
  return sqlite
    .query<Record<string, string | number | Uint8Array | null>, []>(`SELECT * FROM ${table} ORDER BY rowid`)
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
    '12de9bd983bbe2f5a89a0091764ebe841583a45dc7631c0047a3d2751f61c005',
    '3b712cf5bafa0d56c8f5c63dcd3a00dfe43b7f9dfe6eb195519ade028bcb3b10',
    '0afbabc17a92bad58b8d1e095b8e6e58eac9e3cd6b53a7777db50c42efad7117',
    '62f4025999c9164b8da8fbeff7682b454641993610e89348e5e6bed94bd88459',
    '873fb2386b43c37fef98bfcc37fb685388683a2a089ce123af11c01ce15d89a8',
    'b261f56ba38c7bba5c61c04a9139a5bc74f4fe30ed1576c44bc2461e2dc4423b',
    '002c3250c397d31b78635af07aa2e315756dd55d274dc0d36478dacac1be1dfb',
  ]);
  expect(golden.records.map(digest)).toEqual([
    'dff799047b77f4dc60c2cb12ca31e3330dcae26e56508b541e65839343411ab6',
    'd9641c13cd02314483150b9d7dbc5dccde38d3e90fae9247f351d553b7215f8a',
    'e00b1700926ad756288eef0fc68b0e3e71cf655d9aacd229954af825fe33fdb0',
    'aa280a122e4332d7841e79ecf416a21858cc4d1cfcd8e5880bbb8403cc158663',
    '2c448088fcadd07f194d60d6b96240937d7de8e31cd2e2de4801cdc98fdfda27',
    '9a613d7d91a069928672dc29168d0971300771dfd1c3ac74ecb22be9a43a8a4b',
    '25695c8e5167f0ec1371a620ca9c39ff5c2cf595631097fda92110dd3fb55dca',
    'e97d6074b8715a7af68c029fb9d82742026c3844128452d246702d4046a1e485',
    '3333f22a9dc9f673e94370232cb3109aa529b55c5d4de16568a074a3293c3d74',
    '0e3a3a55b4f743d6bded4162f05d5bb1617ce14639de2ebdde2587558750fd30',
    '0fcee46d44975dbeef8ac2a78c0ef390ef98a60e010fdb365bb5235a9149e6db',
    '0e02c145b7cb3a955a9e1894448fe930bea5af8312ed1132c6b92c298a5674cc',
    '221814c1e92a8f7f35d9d42bd5d0a3008e5046f57fc67b6e4ec9391fe349905c',
    'c6f33e178081ca0d64f4d09530f65032d308fb91c40f402a94b0a8d482bf3700',
    '70a9da8c353c079bffe394ccef709c3f857c1f210fb2cd912ee0de8f4a68a1bd',
    'edaf3032e4de28912bfd5d0c3c2a4cb2a365c13fd2d2f1e1fbc7dcbc3cb23c78',
    'a2ec59baef59e74e88f3df1804ac3a02c365519d81648b6c9c3ab2c8712ec83b',
  ]);
  expect([...golden.sessions.legacy, ...golden.sessions.current].map(digest)).toEqual([
    '4a4d669d2242fdbfb920a84adfd12f24a6921bbe0896236d97fb36db7253154f',
    '1ed164abc9d751e6abbb2c1afabb2d6f8abf2232faa5fc9576d389e7816f35da',
    '50044d291cd3c50a5a46b9f823a7ca89f25084b95a8b8097d50dbf7e83474ae4',
    '08de0c5189cc6a399691b7a8d6d3607f9acf05e2d0e1cb48dc35f75f743146a5',
    '12f5ed565411d9c7d56a8f7baf790db5b06a18138e735d8b56c083def8ec48dc',
    '3f1dbab1e1bbded2ec282175fd20bdf95005ce4bab6e520ba80709117b9aa65b',
  ]);
  expect(digest(golden.storage)).toBe('f468d0bafb2f2525f8008aaa6adc912af5346d76099c6b29a12bd1b94c0668f9');
});

const latest = { user_version: golden.schemas.length };
test('a fresh installation matches the latest golden schema and user_version', async () => {
  const { phone, parts } = memoryDatabase();
  const version = await createDeviceStore(parts).use((db) => db.first('PRAGMA user_version'));
  expect(version, 'Append a schema for the new user_version.').toEqual(latest);
  const sqlite = phone.file?.sqlite;
  if (!sqlite) throw new Error('No database was created.');
  expect(schema(sqlite)).toEqual<unknown>(golden.schemas.at(-1)?.structure);
});

async function writtenBy(write: typeof writeRows) {
  const { phone, parts } = memoryDatabase();
  await write(createDeviceStore(parts));
  const sqlite = phone.file?.sqlite;
  if (!sqlite) throw new Error('No database was written.');
  const query = "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*'";
  const tables = sqlite.query<{ name: string }, []>(query).all();
  return tables.map(({ name }) => ({ table: name, rows: rows(sqlite, name) }));
}

test('every table and every row written today has a matching golden record', async () => {
  const written = (
    await Promise.all(
      [
        writeRows,
        writeOtherRows,
        writeRereadRows,
        writeWithheldBreakRows,
        writePacks,
        writeRefusal,
        writeRefusalWithoutDay,
        ...workWriters,
      ].map(writtenBy),
    )
  ).flat();
  for (const { table } of written)
    expect(
      written.some((entry) => entry.table === table && entry.rows.length > 0),
      `Exercise the writer for ${table}.`,
    ).toBe(true);
  const known = golden.records.flatMap((records) =>
    Object.entries<unknown[]>(records).flatMap(([table, entries]) => entries.map((row) => ({ table, row }))),
  );
  for (const sample of written.flatMap(({ table, rows }) => rows.map((row) => ({ table, row }))))
    expect<unknown[]>(
      known,
      'Append a new sample and its digest. Keep earlier records and their readers.',
    ).toContainEqual(sample);
});

type Records = (typeof golden.records)[number];

function restoreRows(sqlite: Database, records: Records) {
  for (const [table, entries] of Object.entries(records)) {
    const columns = sqlite
      .query<{ name: string }, [string]>('SELECT name FROM pragma_table_info(?)')
      .all(table)
      .map(({ name }) => name);
    if (columns.length === 0) continue;
    for (const sample of entries) {
      // A later version added the others.
      const entry = Object.fromEntries(Object.entries(sample).filter(([field]) => columns.includes(field)));
      const fields = Object.keys(entry);
      // A redacted pack is the text "null". Every other null is an empty column.
      const values = Object.entries(entry).map(([field, value]) =>
        field === 'png' && typeof value === 'string'
          ? Uint8Array.fromBase64(value)
          : typeof value === 'string' || typeof value === 'number' || (value === null && field !== 'pack')
            ? value
            : JSON.stringify(value),
      );
      sqlite
        .query(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`)
        .run(...values);
    }
  }
}

async function expectTime(device: DeviceStore, records: Records) {
  const store = createOutboxStore(device);
  const owners = new Map(
    [...records.time_clocks, ...records.time_events].map(({ record }) => [todayHolderKey(record), record]),
  );
  for (const { userId, organizationId } of owners.values()) {
    const matches = (row: { user_id: string; organization_id: string }) =>
      row.user_id === userId && row.organization_id === organizationId;
    const record = records.time_clocks.find(matches)?.record;
    const base = record?.base;
    const taps = records.time_events.filter(matches);
    const events = taps.map((row) => row.record);
    const kept = await store.read({ userId, organizationId });
    expect(kept).toEqual<unknown>({
      readable: true,
      unreadable: [],
      next: events[0],
      outbox: {
        events,
        clock: record
          ? { ...record, base: base && { ...base, activeJobInfo: null, resumeJobInfo: null } }
          : null,
      },
    });

    // A newer event still identifies its time and operation through the columns outside the JSON.
    await device.use((db) =>
      db.run("UPDATE time_events SET record = '{}' WHERE user_id = ? AND organization_id = ?", [
        userId,
        organizationId,
      ]),
    );
    expect((await store.read({ userId, organizationId })).unreadable).toEqual(
      taps.map((row, index) => ({
        operationId: row.operation_id,
        capturedAt: row.captured_at,
        first: index === 0,
      })),
    );
  }
}

async function expectPacks(device: DeviceStore, { work_packs: packs = [] }: Records) {
  const store = createPackStore(device);
  for (const row of packs) {
    const owner = { userId: row.user_id, organizationId: row.organization_id };
    expect(await store.read(owner, row.job_id)).toEqual<unknown>(row.pack);
    const kept = {
      jobId: row.job_id,
      validUntil: row.valid_until,
      savedAt: row.saved_at,
      dayVersion: row.day_version,
    };
    // A refused job's pack is redacted and no longer kept.
    if (row.pack) expect(await store.kept(owner)).toContainEqual(kept);
    else expect(await store.kept(owner)).not.toContainEqual(expect.objectContaining({ jobId: row.job_id }));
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
        const [row] = records.day_snapshots;
        if (!row) throw new Error('Missing golden day.');
        const owner = { userId: row.user_id, organizationId: row.organization_id };
        const days = createDayStore(device);
        // The first versions kept no time of confirmation and no refused jobs.
        const {
          confirmedAt = null,
          refusedJobs = [],
          ...day
        } = { confirmedAt: undefined, refusedJobs: undefined, ...row.snapshot };
        const kept = 'assignments' in day ? { day, confirmedAt } : null;
        expect(await days.read(owner)).toEqual<unknown>(kept);
        expect(await days.refusals(owner)).toEqual(refusedJobs);
        expect(sqlite.query('PRAGMA user_version').get()).toEqual(latest);
        expect(golden.schemas.at(-1)?.structure).toEqual<unknown>(schema(sqlite));
        if (user_version >= 2) await expectTime(device, records);
        if (user_version >= 3) await expectPacks(device, records);
        if (user_version >= 4) await expectWork(device, records, user_version);
        setSystemTime(row.valid_until);
        expect(await days.read(owner)).toBeNull();
        expect(await days.refusals(owner)).toEqual([]);
      } finally {
        rmSync(directory, { recursive: true });
      }
    });
