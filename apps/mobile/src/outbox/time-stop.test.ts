import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { deletionScope } from '@werkflow/domain/time-outbox';
import { ANNA, meOf, OTHER_ORGANIZATION } from '../session/fixtures';
import { createDayStore } from '../store/day-store';
import { accepted, anna, annaElsewhere, app, ben, BREAK, clockOf, quiet } from './fixtures';

// Decision 0010, "a time event of a device whose clock is wrong is not recorded": the stop holds also when
// the phone's storage is too full for it.
const NOW = new Date('2026-12-23T08:00:00.000Z');
beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

const WRONG_CLOCK = { outcome: 'conflict', code: 'device_clock_wrong' };
type Phone = ReturnType<typeof app>['phone'];

function fill({ database }: Phone): void {
  database.phone.meddle = (sql) => {
    if (/^(INSERT INTO|UPDATE) time_events/.test(sql)) throw new Error('database or disk is full');
  };
}
function empty({ database }: Phone): void {
  database.phone.meddle = () => undefined;
}
/** Whether the secure store fails to read and to write. */
function lock({ database: { parts } }: Phone): () => void {
  const { readTimeStops, writeTimeStops } = parts;
  const locked = (): Promise<never> => Promise.reject(new Error('locked'));
  Object.assign(parts, { readTimeStops: locked, writeTimeStops: locked });
  return () => void Object.assign(parts, { readTimeStops, writeTimeStops });
}
const storedVerdicts = ({ database }: Phone) =>
  database.phone.file?.sqlite
    .query<{ verdict: string | null }, []>(
      "SELECT json_extract(record, '$.verdict.code') AS verdict FROM time_events ORDER BY position",
    )
    .all()
    .map(({ verdict }) => verdict);
const shown = ({ unsent }: ReturnType<typeof app>) =>
  unsent.state().view?.events.map(({ status, code }) => [status, code]);

/** Anna's break and end, whose first one the server stopped while the phone's storage was full. The server records everything from now on. */
async function stoppedWhileFull(verdict = WRONG_CLOCK, locked = false) {
  const running = app();
  running.server.reply = () => 'cut';
  await running.signIn('anna');
  const taps = [running.press('switch', BREAK), running.press('end')];
  for (const tap of taps) await running.outbox.save(tap);
  await quiet();
  fill(running.phone);
  const unlock = locked ? lock(running.phone) : () => undefined;
  running.server.reply = () => verdict;
  await running.outbox.send();
  await quiet();
  expect(storedVerdicts(running.phone)).toEqual([null, null]);
  running.server.sent.length = 0;
  running.server.reply = (_, count) => accepted(3 + count);
  return { ...running, unlock, ids: taps.map(({ operationId }) => operationId) };
}
async function restart(phone: Phone) {
  const running = app(phone);
  await running.session.restore();
  await quiet();
  return running;
}
/** Lets a newer app version have written the event, so this one cannot read it. */
const rewriteNewer = ({ database }: Phone, operationId?: string) =>
  database.phone.file?.sqlite.run(
    "UPDATE time_events SET record = json_set(record, '$.version', 2) WHERE operation_id = ?",
    [String(operationId)],
  );
const HELD = ['held', null];

describe('a stop the database could not take', () => {
  for (const [verdict, status] of [
    [WRONG_CLOCK, 'correction'],
    // A time still to come: recorded wrongly once it has passed.
    [{ outcome: 'rejected', code: 'invalid' }, 'failed'],
  ] as const)
    test(`${verdict.code} holds the chain and shows, also after a restart, and is stored once there is space`, async () => {
      const running = await stoppedWhileFull(verdict);
      const { phone, server, outbox } = running;
      await outbox.send();
      expect(server.sent).toEqual([]);
      expect(shown(running)).toEqual([[status, verdict.code], HELD]);

      const next = await restart(phone);
      await next.outbox.send();
      expect(next.server.sent).toEqual([]);
      expect(shown(next)).toEqual([[status, verdict.code], HELD]);
      expect(await next.store.isStopped(ANNA, null)).toBe(true);

      empty(phone);
      await next.outbox.send();
      expect(storedVerdicts(phone)).toEqual([verdict.code, null]);
      expect(await phone.database.parts.readTimeStops()).toBeNull();
      const last = await restart(phone);
      expect(last.server.sent).toEqual([]);
      expect(shown(last)).toEqual([[status, verdict.code], HELD]);
    });

  test('holds the open app when the secure store fails too, and a restart once that store takes it', async () => {
    const { phone, server, outbox, unlock } = await stoppedWhileFull(WRONG_CLOCK, true);
    await outbox.send();
    expect(server.sent).toEqual([]);
    unlock();
    await outbox.send();
    const next = await restart(phone);
    expect(next.server.sent).toEqual([]);
    expect(shown(next)).toEqual([['correction', 'device_clock_wrong'], HELD]);
  });

  test('sends nothing after a restart while the secure store cannot be read', async () => {
    const { phone, ids } = await stoppedWhileFull();
    empty(phone);
    const unlock = lock(phone);
    const next = await restart(phone);
    expect(next.server.sent).toEqual([]);
    // Without the stop the phone cannot tell that what stays behind a deleted event is a note.
    expect(await next.unsent.remove((next.unsent.state().view?.events ?? []).slice(0, 1))).toBe(false);
    // A new tap is still kept.
    expect(await next.outbox.save(next.press('end'))).toBe('on_device');
    expect((await next.operationsOf()).slice(0, 2)).toEqual(ids);
    unlock();
    await next.outbox.send();
    expect(next.server.sent).toEqual([]);
    expect(storedVerdicts(phone)).toEqual(['device_clock_wrong', null, null]);
  });

  test('shows once the secure store can be read again, and then tells nobody twice', async () => {
    const { phone } = await stoppedWhileFull();
    empty(phone);
    const unlock = lock(phone);
    const next = await restart(phone);
    // A send cannot help before that, so nobody is offered one when they leave.
    expect(await next.store.isStopped(ANNA, null)).toBe(true);
    expect(shown(next)).toEqual([
      ['pending', null],
      ['pending', null],
    ]);
    unlock();
    await next.outbox.send();
    await quiet();
    expect(shown(next)).toEqual([['correction', 'device_clock_wrong'], HELD]);
    let told = 0;
    next.store.subscribe(() => void (told += 1));
    await next.outbox.send();
    await quiet();
    expect(told).toBe(0);
  });

  test('keeps an event this version cannot read behind it while the secure store cannot be read', async () => {
    const { phone, ids } = await stoppedWhileFull();
    empty(phone);
    rewriteNewer(phone, ids[1]);
    lock(phone);
    const next = await restart(phone);
    const events = next.unsent.state().view?.events ?? [];
    expect(await next.unsent.remove(events.filter(({ operationId }) => operationId === ids[0]))).toBe(false);
    expect(storedVerdicts(phone)).toEqual([null, null]);
    expect(await next.unsent.remove(events)).toBe(true);
    expect(storedVerdicts(phone)).toEqual([]);
  });

  test('lets the person delete an event this version cannot read behind a stored note while the secure store cannot be read', async () => {
    const { phone, outbox, ids } = await stoppedWhileFull();
    empty(phone);
    await outbox.send();
    expect(storedVerdicts(phone)).toEqual(['device_clock_wrong', null]);
    rewriteNewer(phone, ids[1]);
    lock(phone);
    const next = await restart(phone);
    const offered = () => {
      const { view } = next.unsent.state();
      return view ? deletionScope(view) : [];
    };
    expect(offered().map(({ operationId }) => operationId)).toEqual(ids.slice(1));
    expect(await next.unsent.remove(offered())).toBe(true);
    await next.outbox.send();
    expect(next.server.sent).toEqual([]);
    expect(shown(next)).toEqual([['correction', 'device_clock_wrong']]);
    expect(await next.unsent.remove(offered())).toBe(true);
    expect(storedVerdicts(phone)).toEqual([]);
  });

  test('makes a note of the tap behind it, also when its event cannot be read and is deleted', async () => {
    const { phone, ids } = await stoppedWhileFull();
    empty(phone);
    rewriteNewer(phone, ids[0]);
    const next = await restart(phone);
    expect(await next.unsent.remove((next.unsent.state().view?.events ?? []).slice(0, 1))).toBe(true);
    await next.outbox.send();
    expect(next.server.sent).toEqual([]);
    expect(shown(next)).toEqual([['correction', 'device_clock_wrong']]);
    expect(storedVerdicts(phone)).toEqual(['device_clock_wrong']);
  });

  test('of another kind lets an event this version cannot read go, and the tap behind it out', async () => {
    const { phone, ids } = await stoppedWhileFull({ outcome: 'rejected', code: 'closed_period' });
    empty(phone);
    rewriteNewer(phone, ids[0]);
    const next = await restart(phone);
    next.server.clock = (...asked) => clockOf(...asked, 12);
    await next.client.checkAccess();
    await next.clock.refresh();
    expect(await next.unsent.remove((next.unsent.state().view?.events ?? []).slice(0, 1))).toBe(true);
    await next.outbox.send();
    // It goes on from the clock the server confirmed.
    expect(
      next.server.sent.map(({ operationId, payload }) => [String(operationId), payload.expectedVersion]),
    ).toEqual([[String(ids[1]), 12]]);
  });

  test('leaves a deleted event deleted and holds nothing tapped after it', async () => {
    const { phone, server, unsent, outbox, press, operationsOf } = await stoppedWhileFull();
    expect(await unsent.remove(unsent.state().view?.events ?? [])).toBe(true);
    expect(await operationsOf()).toEqual([]);
    empty(phone);
    const tap = press('end');
    await outbox.save(tap);
    await quiet();
    expect(server.sent.map(({ operationId }) => String(operationId))).toEqual([tap.operationId]);
    expect(await phone.database.parts.readTimeStops()).toBeNull();
  });

  test('stays with the note tapped behind it when only the first event is deleted', async () => {
    const { phone, server, unsent, outbox, operationsOf, ids } = await stoppedWhileFull();
    empty(phone);
    expect(await unsent.remove((unsent.state().view?.events ?? []).slice(0, 1))).toBe(true);
    await outbox.send();
    expect(server.sent).toEqual([]);
    expect(await operationsOf()).toEqual(ids.slice(1));
    expect(storedVerdicts(phone)).toEqual(['device_clock_wrong']);
  });

  test('lives as long as its event: a sign-out and a wipe take neither', async () => {
    const running = await stoppedWhileFull();
    const { phone, server, session, signIn, device } = running;
    session.signOutHere();
    await quiet();
    await createDayStore(device).wipe();
    expect(await phone.database.parts.readTimeStops()).toContain('device_clock_wrong');
    empty(phone);
    await signIn('anna');
    await quiet();
    expect(server.sent).toEqual([]);
    expect(shown(running)).toEqual([['correction', 'device_clock_wrong'], HELD]);
  });

  test('is dropped once the database opens without its event, as after a reinstall on the iPhone', async () => {
    const { phone } = await stoppedWhileFull();
    // The Keychain outlives the app there, the database does not.
    phone.database.phone.file = null;
    empty(phone);
    const next = await restart(phone);
    expect(await phone.database.parts.readTimeStops()).toContain('device_clock_wrong');
    await next.device.replace();
    const tap = next.press('end');
    await next.outbox.save(tap);
    await quiet();
    expect(next.server.sent.map(({ operationId }) => String(operationId))).toEqual([tap.operationId]);
    expect(await phone.database.parts.readTimeStops()).toBeNull();
  });

  test('ends when the person sends a refused event again', async () => {
    const { phone, server, unsent, operationsOf, ids } = await stoppedWhileFull({
      outcome: 'rejected',
      code: 'closed_period',
    });
    empty(phone);
    expect(await unsent.resend()).toBe(true);
    await quiet();
    expect(server.sent.map(({ operationId }) => String(operationId))).toEqual(ids);
    expect(await operationsOf()).toEqual([]);
  });

  test('holds back no other person and no other organization', async () => {
    for (const other of [ben, annaElsewhere]) {
      const running = await stoppedWhileFull();
      const { phone, server, session, outbox, press, signIn, operationsOf, ids } = running;
      // The stop still waits while the other one's tap is stored and sent.
      phone.database.phone.meddle = (sql) => {
        if (sql.startsWith('UPDATE time_events')) throw new Error('database or disk is full');
      };
      if (other === ben) {
        session.signOutHere();
        await signIn('ben');
      } else {
        const binding = session.binding();
        if (!binding) throw new Error('Nobody is signed in.');
        session.choose(binding, meOf(ANNA, OTHER_ORGANIZATION));
      }
      const tap = press('end');
      await outbox.save(tap);
      await quiet();
      expect(server.sent.map(({ operationId }) => String(operationId))).toEqual([tap.operationId]);
      expect(await operationsOf(other)).toEqual([]);
      expect(await operationsOf(anna)).toEqual(ids);
      expect(await phone.database.parts.readTimeStops()).toContain(String(ids[0]));
    }
  });

  test('waits for an event a newer app version wrote until this one can read it', async () => {
    const { phone } = await stoppedWhileFull();
    empty(phone);
    const setVersion = (version: number) =>
      phone.database.phone.file?.sqlite.run(
        `UPDATE time_events SET record = json_set(record, '$.version', ${version})`,
      );
    setVersion(2);
    const older = await restart(phone);
    expect(older.server.sent).toEqual([]);
    expect(storedVerdicts(phone)).toEqual([null, null]);
    setVersion(1);
    const updated = await restart(phone);
    expect(updated.server.sent).toEqual([]);
    expect(storedVerdicts(phone)).toEqual(['device_clock_wrong', null]);
  });
});
