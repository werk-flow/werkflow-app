// Rule test: a new way to reach native storage needs its own golden records.
// check:changed scans apps/mobile/src/**
import { afterEach, beforeEach, expect, mock, setSystemTime, test } from 'bun:test';
import { join } from 'node:path';
import { anna, app, CONFIRMED, quiet } from '../outbox/fixtures';
import { JOB } from '../photos/fixtures';
import { createReportStore } from '../reports/report-store';
import { memoryVault, meOf, OTHER_ORGANIZATION } from '../session/fixtures';
import { createSessionStore } from '../session/session-store';
import { createDeviceStore } from './device-store';
import { memoryDatabase } from './fixtures';
import { sessions, storage } from './stored-records.golden.json';

// Only Expo needs a stand-in. Exercise the phone's file and key names and encodings too.
// The golden session is the JSON before encryption: every save uses a fresh nonce.
const keys = new Map<string, string>();
const files = new Map<string, Uint8Array>();
const bytes = Buffer.from(Array.from({ length: 32 }, (_, index) => index));
const { vault } = memoryVault();
const document = { uri: 'document/' };
let database = memoryDatabase();

mock.module('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (name: string) => keys.get(name) ?? null,
  setItemAsync: async (name: string, value: string) => void keys.set(name, value),
  deleteItemAsync: async (name: string) => void keys.delete(name),
}));
mock.module('expo-file-system', () => ({
  Paths: { document },
  // The photo tests in the same process replace these. A later mock cannot add a name.
  Directory: class {},
  UploadType: {},
  FileMode: {},
  File: class {
    constructor(
      directory: unknown,
      readonly name: string,
    ) {
      expect(directory).toBe(document);
    }
    get exists() {
      return files.has(this.name);
    }
    async bytes() {
      return files.get(this.name);
    }
    async write(data: Uint8Array) {
      files.set(this.name, data);
    }
  },
}));
mock.module('expo-crypto', () => ({
  getRandomBytesAsync: async (length: number) => {
    expect(length).toBe(bytes.length);
    return bytes;
  },
  AESEncryptionKey: {
    generate: async () => ({ encoded: (encoding: BufferEncoding) => bytes.toString(encoding) }),
    import: async (key: string, encoding: BufferEncoding) => Buffer.from(key, encoding).toString('base64'),
  },
  AESSealedData: { fromCombined: (data: Uint8Array) => data },
  aesEncryptAsync: async (data: Uint8Array, key: string) => ({
    combined: () => vault.encrypt(new TextDecoder().decode(data), key),
  }),
  aesDecryptAsync: async (data: Uint8Array, key: string) =>
    new TextEncoder().encode(await vault.decrypt(data, key)),
}));
mock.module('expo-sqlite', () => ({
  deleteDatabaseAsync: async () => {
    throw new Error('Unexpected database deletion.');
  },
  openDatabaseAsync: async (name: string, _options: unknown, directory: string) => {
    expect([name, directory]).toEqual([storage.database, document.uri]);
    const db = await database.parts.open();
    return {
      execAsync: db.exec,
      runAsync: db.run,
      getFirstAsync: db.first,
      getAllAsync: db.all,
      closeAsync: db.close,
    };
  },
}));

const { phoneVault } = await import('../session/phone-vault');
const { phoneDatabase } = await import('./phone-database');

beforeEach(() => {
  setSystemTime(CONFIRMED);
  keys.clear();
  files.clear();
  database = memoryDatabase();
});
afterEach(() => void setSystemTime());

test('a session from before or after organization choice and profile storage keeps all its facts', async () => {
  for (const session of [...sessions.legacy, ...sessions.current]) {
    const key = storage.keys['session-key'];
    keys.set('session-key', key);
    files.set(storage.session, await vault.encrypt(JSON.stringify(session), key));
    expect(await createSessionStore(phoneVault).load()).toEqual({
      organizationId: null,
      me: null,
      ...session,
    });
  }
});

test('sign-in and access confirmation write exactly the golden session records', async () => {
  const { session, client, server } = app({ database, vault: phoneVault });
  async function savedSession(): Promise<unknown> {
    await quiet();
    expect([...files.keys()]).toEqual([storage.session]);
    expect(Object.fromEntries(keys)).toEqual({ 'session-key': storage.keys['session-key'] });
    const file = files.get(storage.session);
    if (!file) throw new Error('No session file was written.');
    return JSON.parse(await vault.decrypt(file, storage.keys['session-key']));
  }
  await session.signIn('anna@example.test', 'x');
  const entering = await savedSession();
  await client.checkAccess();
  const confirmed = await savedSession();
  server.me = (userId) => Response.json({ ...meOf(userId, OTHER_ORGANIZATION), name: null });
  expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
  const chosen = await savedSession();
  expect(
    [entering, confirmed, chosen],
    'Append a new session sample and its digest. Never edit or remove an old sample. Keep the old reader.',
  ).toEqual(sessions.current);
});

test('an interrupted database creation leaves its unfinished key, then the next start finishes with that key', async () => {
  database.phone.meddle = (sql) => {
    if (sql === 'BEGIN IMMEDIATE') throw new Error('interrupted');
  };
  const open = () => createDeviceStore(phoneDatabase).use((db) => db.first('PRAGMA user_version'));
  await expect(open()).rejects.toThrow('interrupted');
  expect(Object.fromEntries(keys)).toEqual({ 'store-key': storage.unfinished });
  files.set(storage.database, new Uint8Array());
  database.phone.meddle = () => undefined;
  await open();
  expect(Object.fromEntries(keys)).toEqual({ 'store-key': storage.keys['store-key'] });
  await open();
});

test('lost access that the database could not take yet waits under its golden name and form', async () => {
  const { userId, organizationId } = anna;
  const since = CONFIRMED.toISOString();
  const owner = { userId, organizationId };
  const reports = createReportStore(createDeviceStore(phoneDatabase));
  await reports.write(owner, { reportId: 'report', jobId: JOB, form: null });
  database.phone.meddle = (sql) => {
    if (sql.startsWith('UPDATE reports')) throw new Error('full');
  };
  await expect(reports.revoke(owner, 'photo')).rejects.toThrow('full');
  expect(keys.get('report-refusals')).toBe(
    JSON.stringify([{ userId, organizationId, documentId: 'photo', since }]),
  );
  database.phone.meddle = () => undefined;

  // The next version finds it, also one that names no photo and one of every organization.
  keys.set(
    'report-refusals',
    JSON.stringify([
      { userId, organizationId, since },
      { userId, organizationId: null, since },
    ]),
  );
  files.set(storage.database, new Uint8Array());
  const [report] = await createReportStore(createDeviceStore(phoneDatabase)).read(owner);
  expect(report).toMatchObject({ state: 'stopped', reason: 'forbidden', since });
  expect(keys.has('report-refusals')).toBe(false);

  // Since material a refused booking stands beside them.
  const device = createDeviceStore(phoneDatabase);
  database.phone.meddle = (sql) => {
    if (sql.startsWith('UPDATE material_bookings')) throw new Error('full');
  };
  const refusal = { userId, organizationId, bookingId: 'booking', code: 'office_changed' };
  await expect(device.rememberRefusal(refusal)).rejects.toThrow('full');
  expect(keys.get('report-refusals')).toBe(JSON.stringify([refusal]));

  // Since the visit's outcome a refused one stands there too, with what the server named.
  const outcome = {
    userId,
    organizationId,
    outcomeId: 'outcome',
    code: 'completion_blocked',
    gates: ['running_clock'],
    since,
  };
  await expect(device.rememberRefusal(outcome)).rejects.toThrow('full');
  expect(keys.get('report-refusals')).toBe(JSON.stringify([refusal, outcome]));

  // Since the customer's decision a refused draft stands there too.
  const draft = { userId, organizationId, draftOperationId: 'draft', since };
  await expect(device.rememberRefusal(draft)).rejects.toThrow('full');
  expect(keys.get('report-refusals')).toBe(JSON.stringify([refusal, outcome, draft]));

  // Since the decision goes to the server its own refusal stands there too.
  const decision = { userId, organizationId, decisionId: 'decision', reason: 'office_changed', since };
  await expect(device.rememberRefusal(decision)).rejects.toThrow('full');
  expect(keys.get('report-refusals')).toBe(JSON.stringify([refusal, outcome, draft, decision]));
});

test('a stopped time that the database could not take yet waits under its own golden name and form', async () => {
  const { userId, organizationId } = anna;
  const older = JSON.stringify([{ userId, organizationId, bookingId: 'booking', code: 'office_changed' }]);
  keys.set('report-refusals', older);
  const { store, outbox, signIn, press, server } = app(
    { database, vault: memoryVault().vault },
    phoneDatabase,
  );
  server.reply = () => 'cut';
  await signIn('anna');
  const tap = press('end');
  await outbox.save(tap);
  await quiet();
  database.phone.meddle = (sql) => {
    if (/^(INSERT INTO|UPDATE) time_events/.test(sql)) throw new Error('full');
  };
  server.reply = () => ({ outcome: 'conflict', code: 'device_clock_wrong' });
  await outbox.send();
  // An app version from before it reads the other list alone, so it still opens there.
  expect(Object.fromEntries(keys)).toEqual({
    'store-key': storage.keys['store-key'],
    'report-refusals': older,
    'time-stops': JSON.stringify([
      {
        userId,
        organizationId,
        timeEventId: tap.operationId,
        outcome: 'conflict',
        code: 'device_clock_wrong',
      },
    ]),
  });
  database.phone.meddle = () => undefined;
  await store.read(anna);
  expect(keys.has('time-stops')).toBe(false);
});

// A separate adapter would escape both the SQLite table check and the calls to the two adapters above.
test('every native storage adapter is exercised by the golden files and keys', async () => {
  const sources = join(import.meta.dir, '..');
  const adapters: string[] = [];
  for (const file of new Bun.Glob('**/*.{ts,tsx}').scanSync(sources)) {
    if (file.includes('.test.')) continue;
    const source = await Bun.file(join(sources, file)).text();
    if (!source.includes('expo-')) continue;
    const transpiler = new Bun.Transpiler({ loader: file.endsWith('.tsx') ? 'tsx' : 'ts' });
    const imports = transpiler.scanImports(source);
    if (imports.some(({ path }) => /^expo-(secure-store|file-system|sqlite)(\/|$)/.test(path)))
      adapters.push(file);
  }
  // The first one's path is pinned in src/photos/stored-photo-files.golden.test.ts.
  expect(adapters.sort()).toEqual([
    'photos/phone-photo-files.ts',
    'session/phone-vault.ts',
    'store/phone-database.ts',
  ]);
});
