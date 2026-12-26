import { describe, expect, test } from 'bun:test';
import { z } from '@werkflow/contracts/zod';
import { createDeviceStore, type Database, type DatabaseParts } from './device-store';
import { DAMAGES, failureOf, memoryDatabase } from './fixtures';

type Phone = ReturnType<typeof memoryDatabase>['phone'];
const NOTE = "INSERT INTO notes (text) VALUES ('kept')";
const FIRST = ['CREATE TABLE notes (text TEXT NOT NULL)'];
const SECOND = [...FIRST, 'CREATE TABLE more (id INTEGER); ALTER TABLE notes ADD COLUMN author TEXT'];
const notes = (database: Database) => database.first('SELECT count(*) AS count FROM notes');
const versionOf = (database: Database) => database.first('PRAGMA user_version');
const refused = (reason: string) => expect.objectContaining({ reason });

/** A phone whose store was made and holds one note. */
async function phoneWithNote() {
  const made = memoryDatabase();
  await createDeviceStore(made.parts, FIRST).use((database) => database.exec(NOTE));
  return made;
}

test('a database without SQLCipher is refused before anything is written, and no tap changes that', async () => {
  const { phone, parts } = memoryDatabase();
  phone.cipher = false;
  const store = createDeviceStore(parts);
  expect(await failureOf(store.use(notes))).toEqual(refused('unencrypted'));
  expect(await failureOf(store.replace())).toEqual(refused('unencrypted'));
  expect(phone.file?.sqlite.query('SELECT name FROM sqlite_master').all()).toEqual([]);
  expect(phone.connections).toBe(0);
});

test('a build without SQLCipher never calls an encrypted store unreadable, and deletes nothing of it', async () => {
  const { phone, parts } = await phoneWithNote();
  phone.cipher = false;
  const before = { key: phone.key, file: phone.file };
  const store = createDeviceStore(parts, FIRST);
  const wipe = store.wipe((database) => database.exec('DELETE FROM notes'));
  for (const work of [store.use(notes), wipe, store.replace()])
    expect(await failureOf(work)).toEqual(refused('unencrypted'));
  expect(phone.key).toBe(before.key);
  expect(phone.file).toBe(before.file);
  phone.cipher = true;
  expect(await createDeviceStore(parts, FIRST).use(notes)).toEqual({ count: 1 });
});

describe('a store nobody can read', () => {
  const damages: Record<string, (phone: Phone) => void> = {
    'a restored backup has no key': (phone) => (phone.key = null),
    'a reinstall left the key without its file': (phone) => (phone.file = null),
    'the key is another one': (phone) => (phone.key = 'ab'.repeat(32)),
    'the key is none': (phone) => (phone.key = 'x'),
    'something emptied the file': (phone) =>
      void phone.file?.sqlite.run('DROP TABLE notes; PRAGMA user_version = 0'),
  };
  for (const [name, damage] of Object.entries(damages))
    test(`${name}: it says so at each start and stays as it is until the person starts a new one`, async () => {
      const { phone, parts } = await phoneWithNote();
      damage(phone);
      const before = { key: phone.key, file: phone.file };
      for (let start = 0; start < 2; start += 1)
        expect(await failureOf(createDeviceStore(parts, FIRST).use(notes))).toEqual(refused('unreadable'));
      expect(phone.key).toBe(before.key);
      expect(phone.file).toBe(before.file);
      const store = createDeviceStore(parts, FIRST);
      await store.replace();
      expect(await store.use(notes)).toEqual({ count: 0 });
    });

  test('a readable store is never replaced', async () => {
    const { parts } = await phoneWithNote();
    for (const opened of [false, true]) {
      const store = createDeviceStore(parts, FIRST);
      if (opened) await store.use(notes);
      await store.replace();
      expect(await store.use(notes)).toEqual({ count: 1 });
    }
  });

  test('a replacement that breaks off halfway leaves it unreadable, and the person can ask again', async () => {
    const { phone, parts } = await phoneWithNote();
    phone.key = 'ab'.repeat(32);
    const stuck: DatabaseParts = { ...parts, deleteKey: () => Promise.reject(new Error('busy')) };
    expect(await failureOf(createDeviceStore(stuck, FIRST).replace())).toEqual(new Error('busy'));
    const later = createDeviceStore(parts, FIRST);
    expect(await failureOf(later.use(notes))).toEqual(refused('unreadable'));
    await later.replace();
    expect(await later.use(notes)).toEqual({ count: 0 });
  });
});

describe('a file that is damaged behind its first page', () => {
  /** Reads as the day's store does. */
  const read = async (database: Database): Promise<void> => {
    const row = z
      .object({ snapshot: z.string() })
      .parse(await database.first('SELECT text AS snapshot FROM notes'));
    JSON.parse(row.snapshot);
  };
  for (const damage of DAMAGES)
    test(`${damage}: it opens, the first read says unreadable, and a tap starts a new one`, async () => {
      const { phone, parts } = await phoneWithNote();
      if (phone.file) phone.file.damage = damage;
      const store = createDeviceStore(parts, FIRST);
      const { connections } = phone;
      for (let time = 0; time < 2; time += 1)
        expect(await failureOf(store.use(read))).toEqual(refused('unreadable'));
      expect(phone.connections).toBe(connections);
      expect(phone.file).not.toBeNull();
      // Also after a restart, when nothing has read a damaged page yet.
      await createDeviceStore(parts, FIRST).replace();
      expect(await createDeviceStore(parts, FIRST).use(notes)).toEqual({ count: 0 });
    });

  test('a failure that says nothing about the file keeps the connection and its own words', async () => {
    const { phone, parts } = await phoneWithNote();
    const store = createDeviceStore(parts, FIRST);
    const missing = await failureOf(store.use((database) => database.first('SELECT * FROM missing')));
    expect(missing).toEqual(expect.objectContaining({ message: 'no such table: missing' }));
    expect(await store.use(notes)).toEqual({ count: 1 });
    expect(phone.connections).toBe(2);
  });
});

test('a wipe takes a store it cannot read along while the key is there, and makes none', async () => {
  const wipe = (parts: DatabaseParts) =>
    createDeviceStore(parts, FIRST).wipe((database) => database.exec('DELETE FROM notes'));
  for (const spoil of [
    (phone: Phone) => phone.file && (phone.file.damage = DAMAGES[1]),
    (phone: Phone) => (phone.key = 'ab'.repeat(32)),
  ]) {
    const { phone, parts } = await phoneWithNote();
    spoil(phone);
    await wipe(parts);
    expect([phone.key, phone.file]).toEqual([null, null]);
  }
  // Nobody can read a file without its key, so the person still hears of it.
  const { phone, parts } = await phoneWithNote();
  phone.key = null;
  await wipe(parts);
  expect(phone.file).not.toBeNull();
  const empty = memoryDatabase();
  await wipe(empty.parts);
  expect([empty.phone.key, empty.phone.file]).toEqual([null, null]);
});

test('a locked key store or a busy file passes: not unreadable, nothing replaced, and the next try opens', async () => {
  const { parts } = await phoneWithNote();
  const locked = new Error('User interaction is not allowed.');
  for (const part of ['readKey', 'fileExists', 'open'] as const) {
    let fails = true;
    const failing = { [part]: () => (fails ? Promise.reject(locked) : parts[part]()) };
    const store = createDeviceStore({ ...parts, ...failing }, FIRST);
    expect(await failureOf(store.use(notes)), part).toBe(locked);
    expect(await failureOf(store.replace()), part).toBe(locked);
    fails = false;
    expect(await store.use(notes), part).toEqual({ count: 1 });
  }
});

test('wherever the very first start ends, the next one finishes the store and reports no loss', async () => {
  const ended = new Error('ended');
  const stops: Record<string, (parts: DatabaseParts, phone: Phone) => DatabaseParts> = {
    'behind the key, before the file': (parts) => ({ ...parts, open: () => Promise.reject(ended) }),
    'behind the file, before its tables': (parts, phone) => {
      phone.meddle = (sql) => {
        if (sql.startsWith('PRAGMA user_version =')) throw ended;
      };
      return parts;
    },
    'behind the tables, before the key counts': (parts) => ({
      ...parts,
      writeKey: (key) => (key.startsWith('new:') ? parts.writeKey(key) : Promise.reject(ended)),
    }),
  };
  for (const [name, stop] of Object.entries(stops)) {
    const { phone, parts } = memoryDatabase();
    expect(await failureOf(createDeviceStore(stop(parts, phone), FIRST).use(notes)), name).toBe(ended);
    phone.meddle = () => undefined;
    expect(await createDeviceStore(parts, FIRST).use(notes), name).toEqual({ count: 0 });
    // From here on a missing file is a loss.
    phone.file = null;
    expect(await failureOf(createDeviceStore(parts, FIRST).use(notes)), name).toEqual(refused('unreadable'));
  }
});

describe('the schema version', () => {
  test('an upgrade keeps what is stored, and the older code still reads and writes it', async () => {
    const { parts } = await phoneWithNote();
    const upgraded = createDeviceStore(parts, SECOND);
    expect(await upgraded.use(notes)).toEqual({ count: 1 });
    expect(await upgraded.use(versionOf)).toEqual({ user_version: 2 });
    const older = createDeviceStore(parts, FIRST);
    await older.use((database) => database.exec(NOTE));
    expect(await older.use(notes)).toEqual({ count: 2 });
    expect(await older.use(versionOf)).toEqual({ user_version: 2 });
  });

  test('an upgrade that breaks off leaves the old schema whole, and the next start repeats it', async () => {
    const { phone, parts } = await phoneWithNote();
    phone.meddle = (sql) => {
      if (sql === 'PRAGMA user_version = 2') throw new Error('ended');
    };
    expect(await failureOf(createDeviceStore(parts, SECOND).use(notes))).toEqual(new Error('ended'));
    phone.meddle = () => undefined;
    expect(phone.file?.sqlite.query('PRAGMA user_version').get()).toEqual({ user_version: 1 });
    expect(phone.file?.sqlite.query("SELECT name FROM sqlite_master WHERE name = 'more'").all()).toEqual([]);
    const next = createDeviceStore(parts, SECOND);
    expect(await next.use(versionOf)).toEqual({ user_version: 2 });
    expect(await next.use(notes)).toEqual({ count: 1 });
  });
});

test('the key is 32 bytes of this phone alone, and opens its file', async () => {
  const [one, other] = [await phoneWithNote(), await phoneWithNote()];
  expect(one.phone.key).toMatch(/^[0-9a-f]{64}$/);
  expect(one.phone.file?.key).toBe(one.phone.key);
  expect(one.phone.key).not.toBe(other.phone.key);
});

test('work runs one after the other, also behind work that failed', async () => {
  const store = createDeviceStore(memoryDatabase().parts);
  const steps: string[] = [];
  const work = (name: string) =>
    store.use(async () => {
      steps.push(`${name} starts`);
      await Promise.resolve();
      steps.push(`${name} ends`);
      throw new Error(name);
    });
  await Promise.allSettled([work('one'), work('two')]);
  expect(steps).toEqual(['one starts', 'one ends', 'two starts', 'two ends']);
});
