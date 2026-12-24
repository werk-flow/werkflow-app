import { expect, test } from 'bun:test';
import { createDayStore } from '../store/day-store';
import { createDeviceStore, type DatabaseParts } from '../store/device-store';
import { failureOf, keptOf } from '../store/fixtures';
import { ANNA } from '../session/fixtures';
import { anna, annaElsewhere, app, ben, BREAK, newPhone, quiet } from './fixtures';
import { createOutboxStore } from './outbox-store';

const sqliteOf = (phone: ReturnType<typeof newPhone>) => {
  const file = phone.database.phone.file;
  if (!file) throw new Error('The phone has no store yet.');
  return file.sqlite;
};

/** A phone as part 1 of the store left it: the day alone, schema version 1. */
async function phoneOfTheFirstVersion() {
  const phone = newPhone();
  await createDayStore(createDeviceStore(phone.database.parts)).save(keptOf(ANNA));
  const sqlite = sqliteOf(phone);
  // Every table that a later entry brought.
  for (const name of sqlite
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'day_snapshots'",
    )
    .all()
    .map((table) => table.name))
    sqlite.run(`DROP TABLE ${name}`);
  sqlite.run('PRAGMA user_version = 1');
  return phone;
}
const dayCount = (phone: ReturnType<typeof newPhone>) =>
  sqliteOf(phone).query('SELECT count(*) AS count FROM day_snapshots').get();

test('the upgrade that brings the outbox keeps the day, and one that breaks off is repeated whole', async () => {
  const phone = await phoneOfTheFirstVersion();
  const open = async (parts: DatabaseParts) =>
    (await createOutboxStore(createDeviceStore(parts)).read(anna)).outbox.events;
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('PRAGMA user_version = ')) throw new Error('ended');
  };
  expect(await failureOf(open(phone.database.parts))).toEqual(new Error('ended'));
  expect(sqliteOf(phone).query("SELECT name FROM sqlite_master WHERE name LIKE 'time_%'").all()).toEqual([]);
  phone.database.phone.meddle = () => undefined;
  expect(await open(phone.database.parts)).toEqual([]);
  expect(dayCount(phone)).toEqual({ count: 1 });
});

test('a record of a newer app version stops what was tapped after it, and is neither sent nor changed nor deleted', async () => {
  const { phone, server, store, signIn, press, outbox, operationsOf } = app();
  server.reply = () => 'cut';
  await signIn('anna');
  const [newer, later] = [press('switch', BREAK), press('end')];
  await outbox.save(newer);
  await outbox.save(later);
  await quiet();
  const sqlite = sqliteOf(phone);
  sqlite
    .query("UPDATE time_events SET record = json_set(record, '$.version', 2) WHERE operation_id = ?")
    .run(newer.operationId);
  const rows = () => sqlite.query('SELECT * FROM time_events ORDER BY position').all();
  const before = rows();
  server.sent.length = 0;
  await outbox.send();
  expect(server.sent).toEqual([]);
  expect(rows()).toEqual(before);
  expect(await store.read(anna)).toMatchObject({
    unreadable: [{ operationId: newer.operationId, capturedAt: newer.capturedAt.toISOString() }],
    next: undefined,
  });
  // A tap behind it is kept, and waits as well.
  const last = press('end');
  await outbox.save(last);
  await quiet();
  expect(server.sent).toEqual([]);
  expect(await operationsOf()).toEqual([later.operationId, last.operationId]);
  expect(rows().slice(0, 2)).toEqual(before);
});

test('a clock of a newer app version is an unknown one, and the events are still sent', async () => {
  const { phone, server, store, signIn, press, outbox } = app();
  server.reply = () => 'cut';
  await signIn('anna');
  await outbox.save(press('end'));
  await quiet();
  sqliteOf(phone).run("UPDATE time_clocks SET record = json_set(record, '$.version', 2)");
  const { outbox: kept, next } = await store.read(anna);
  expect([kept.clock, next?.operationId]).toEqual([null, kept.events[0]?.operationId]);
});

test('the end of a session wipes the day and never the unsent time', async () => {
  const { phone, server, session, signIn, press, outbox, work, operationsOf } = app();
  server.reply = () => 'cut';
  await signIn('anna');
  await createDayStore(createDeviceStore(phone.database.parts)).save(keptOf(ANNA));
  await outbox.save(press('end'));
  await quiet();
  const kept = await operationsOf();
  session.signOutHere();
  await quiet();
  expect(dayCount(phone)).toEqual({ count: 0 });
  expect(await operationsOf()).toEqual(kept);
  expect(await work.held()).toEqual(['time']);
});

test('a read gets the rows of its person in its organization, and nobody else’s', async () => {
  const { server, signIn, press, outbox, store, operationsOf } = app();
  server.reply = () => 'cut';
  await signIn('anna');
  await outbox.save(press('end'));
  expect(await operationsOf(anna)).toHaveLength(1);
  for (const other of [ben, annaElsewhere])
    expect(await store.read(other)).toEqual({
      outbox: { clock: null, events: [] },
      unreadable: [],
      next: undefined,
    });
});
