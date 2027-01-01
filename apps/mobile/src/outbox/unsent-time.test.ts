import { afterEach, beforeEach, describe, expect, jest, setSystemTime, test } from 'bun:test';
import { chainIsOnlyNotes, deletionScope } from '@werkflow/domain/time-outbox';
import { accepted, anna, annaElsewhere, app, ben, BREAK, clockOf, quiet, type Reply } from './fixtures';

const NOW = new Date('2026-12-23T08:00:00.000Z');
beforeEach(() => void setSystemTime(NOW));
afterEach(() => {
  jest.useRealTimers();
  setSystemTime();
});

const REFUSED = { outcome: 'rejected', code: 'closed_period' };
const WRONG_CLOCK = { outcome: 'conflict', code: 'device_clock_wrong' };

/** Anna's phone after `count` taps, whose first the server answered with `reply`. */
async function stoppedBy(reply: Reply, count = 2) {
  const phone = app();
  phone.server.reply = () => reply;
  await phone.signIn('anna');
  const tap = async (action: 'switch' | 'end'): Promise<string> => {
    const pressed = phone.press(action, action === 'end' ? null : BREAK);
    expect(await phone.outbox.save(pressed)).toBe('on_device');
    await quiet();
    return pressed.operationId;
  };
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) ids.push(await tap(index % 2 === 0 ? 'switch' : 'end'));
  phone.server.sent.length = 0;
  phone.server.reply = (_, sent) => accepted(6 + sent);
  const shown = () => phone.unsent.state().view?.events ?? [];
  const statuses = () => shown().map(({ operationId, status }) => [operationId, status]);
  const sentIds = () => phone.server.sent.map(({ operationId }) => operationId);
  /** Version 2 is a newer app's, which this one cannot read. */
  const setVersion = (version: number, operationId = '') =>
    phone.phone.database.phone.file?.sqlite
      .query("UPDATE time_events SET record = json_set(record, '$.version', ?) WHERE operation_id = ?")
      .run(version, operationId);
  const damage = (operationId = '') =>
    phone.phone.database.phone.file?.sqlite
      .query('UPDATE time_events SET record = substr(record, 1, 20) WHERE operation_id = ?')
      .run(operationId);
  /** The person leaves the app and comes back, so what may go out is sent. */
  const reopen = async () => {
    phone.session.setForeground(false);
    phone.session.setForeground(true);
    await quiet();
  };
  return { ...phone, tap, ids, shown, statuses, sentIds, setVersion, damage, reopen };
}

describe('what the clock shows', () => {
  test('nothing without unsent time, a stop as it happens, and nothing once the session is over', async () => {
    const { unsent, session, statuses, ids, signIn } = await stoppedBy(REFUSED);
    expect(statuses()).toEqual(ids.map((id, index) => [id, index === 0 ? 'failed' : 'held']));
    session.signOutHere();
    expect(unsent.state()).toEqual({
      view: null,
      failed: false,
      change: null,
      answeredAt: null,
      elsewhere: false,
      kept: null,
      recordedAt: null,
    });
    await signIn('ben');
    await quiet();
    expect(unsent.state().view).toBeNull();
  });

  test('an event that passed its seven days while the app was closed is a stop at the return', async () => {
    const { session, server, statuses, ids, outbox, press } = await stoppedBy(REFUSED, 0);
    server.reply = () => 'cut';
    const tap = press('end');
    await outbox.save(tap);
    await quiet();
    expect(ids).toEqual([]);
    expect(statuses()).toEqual([[tap.operationId, 'pending']]);
    session.setForeground(false);
    setSystemTime(new Date(NOW.getTime() + 8 * 24 * 60 * 60_000));
    session.setForeground(true);
    await quiet();
    expect(statuses()).toEqual([[tap.operationId, 'failed']]);
  });

  test('behind a record of a newer app version every time is held, also one tapped before it', async () => {
    const { phone, server, unsent, session, statuses, tap, sentIds } = await stoppedBy(REFUSED, 0);
    server.reply = () => 'cut';
    const [first, second] = [await tap('switch'), await tap('end')];
    expect(statuses()).toEqual([
      [first, 'pending'],
      [second, 'pending'],
    ]);
    const setVersion = (table: string, version: number, where = '') =>
      phone.database.phone.file?.sqlite.run(
        `UPDATE ${table} SET record = json_set(record, '$.version', ${version}) ${where}`,
      );
    const reopen = async () => {
      session.setForeground(false);
      server.sent.length = 0;
      session.setForeground(true);
      await quiet();
    };
    setVersion('time_events', 2, `WHERE operation_id = '${second}'`);
    await reopen();
    expect(statuses()).toEqual([
      [second, 'unreadable'],
      [first, 'held'],
    ]);
    expect([unsent.state().view?.status, sentIds()]).toEqual(['stopped', []]);

    // The clock's record alone: no event is the stop, and none may look as if it went out.
    setVersion('time_events', 1);
    setVersion('time_clocks', 2);
    await reopen();
    expect(statuses()).toEqual([
      [first, 'held'],
      [second, 'held'],
    ]);
    expect([unsent.state().view?.status, sentIds()]).toEqual(['stopped', []]);
  });

  test('a store that does not answer keeps what was shown and says so, and changes nothing', async () => {
    const { phone, unsent, statuses, ids, operationsOf, shown, session, sentIds } = await stoppedBy(REFUSED);
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('time_events')) throw new Error('disk I/O error');
    };
    expect(await unsent.remove(shown())).toBe(false);
    expect(await unsent.resend()).toBe(false);
    session.setForeground(false);
    session.setForeground(true);
    await quiet();
    expect(unsent.state().failed).toBe(true);
    expect(statuses().map(([id]) => id)).toEqual(ids);
    phone.database.phone.meddle = () => undefined;
    expect(await operationsOf()).toEqual(ids);
    expect(sentIds()).toEqual([]);
  });
});

describe('a record behind the first event that turns unreadable', () => {
  test('during its request never costs the verdict: a wrong time is not sent again once all is readable', async () => {
    const { server, session, unsent, ids, tap, setVersion, sentIds } = await stoppedBy(REFUSED, 0);
    server.reply = () => 'cut';
    ids.push(await tap('switch'), await tap('end'));
    server.reply = () => {
      setVersion(2, ids[1]);
      return WRONG_CLOCK;
    };
    await unsent.refresh();
    session.setForeground(false);
    session.setForeground(true);
    await quiet();
    // The app was updated, and the phone's clock is right again.
    setVersion(1, ids[1]);
    server.sent.length = 0;
    server.reply = () => accepted(7);
    session.setForeground(false);
    session.setForeground(true);
    await quiet();
    expect(sentIds()).toEqual([]);
    const view = unsent.state().view;
    expect(view && chainIsOnlyNotes(view)).toBe(true);
  });

  test('does not swallow „Erneut senden“: the event goes out once all is readable', async () => {
    const { session, unsent, ids, setVersion, sentIds } = await stoppedBy(REFUSED);
    setVersion(2, ids[1]);
    expect(await unsent.resend()).toBe(true);
    await quiet();
    expect(sentIds()).toEqual([]);
    setVersion(1, ids[1]);
    session.setForeground(false);
    session.setForeground(true);
    await quiet();
    expect(sentIds()).toEqual(ids);
  });
});

describe('„Erneut senden“', () => {
  test('sends the refused event again unchanged, and the ones behind it follow', async () => {
    const { unsent, ids, sentIds, operationsOf } = await stoppedBy(REFUSED);
    expect(await unsent.resend()).toBe(true);
    await quiet();
    expect(sentIds()).toEqual(ids);
    expect(await operationsOf()).toEqual([]);
    expect(unsent.state().view).toBeNull();
  });

  test('never sends what a wrong clock or a conflict stopped', async () => {
    for (const code of ['device_clock_wrong', 'correction_required', 'version_conflict']) {
      const { unsent, ids, sentIds, operationsOf } = await stoppedBy({ outcome: 'conflict', code });
      await unsent.resend();
      await quiet();
      expect(sentIds()).toEqual([]);
      expect(await operationsOf()).toEqual(ids);
    }
  });
});

for (const action of ['resend', 'remove'] as const)
  test(`${action} stops waiting after three seconds and a late write counts once`, async () => {
    const { store, unsent, shown, sentIds, ids, operationsOf } = await stoppedBy(REFUSED);
    const gate = Promise.withResolvers<void>();
    let writes = 0;
    const { change, remove } = store;
    const asked = shown();
    const run = () => (action === 'resend' ? unsent.resend() : unsent.remove(asked));
    if (action === 'resend') {
      store.change = async (...args) => {
        if (args[2]) {
          writes += 1;
          await gate.promise;
        }
        return change(...args);
      };
    } else {
      store.remove = async (...args) => {
        writes += 1;
        await gate.promise;
        return remove(...args);
      };
    }
    jest.useFakeTimers({ now: NOW });
    const results: Awaited<ReturnType<typeof unsent.remove>>[] = [];
    void run().then((result) => results.push(result));
    await quiet();
    jest.advanceTimersByTime(2999);
    await quiet();
    expect(results).toEqual([]);
    jest.advanceTimersByTime(1);
    await quiet();
    expect(results).toEqual(['pending']);
    expect(unsent.state().change).toBe('pending');
    await unsent.refresh();
    expect(unsent.state().change).toBe('pending');
    expect(await run()).toBe('pending');
    expect(writes).toBe(1);
    expect(await operationsOf()).toEqual(ids);
    gate.resolve();
    await quiet();
    expect(writes).toBe(1);
    expect(sentIds()).toEqual(action === 'resend' ? ids : []);
    expect(shown()).toEqual([]);
    expect(unsent.state().change).toBeNull();
  });

test('a late deletion failure stays visible across reads until the person tries again', async () => {
  const { store, unsent, shown, ids, operationsOf } = await stoppedBy(REFUSED);
  const gate = Promise.withResolvers<void>();
  const { remove } = store;
  store.remove = () => gate.promise;
  jest.useFakeTimers({ now: NOW });
  const result = unsent.remove(shown());
  await quiet();
  jest.advanceTimersByTime(3000);
  expect(await result).toBe('pending');
  gate.reject(new Error('disk I/O error'));
  await quiet();
  await unsent.refresh();
  expect(unsent.state().change).toBe('failed');
  expect(await operationsOf()).toEqual(ids);
  store.remove = remove;
  expect(await unsent.remove(shown())).toBe(true);
  await quiet();
  expect(unsent.state().change).toBeNull();
  expect(shown()).toEqual([]);
});

describe('„Löschen“', () => {
  test('deletes what the question showed; a tap made meanwhile goes out on the server’s clock', async () => {
    const { unsent, clock, tap, shown, server, operationsOf } = await stoppedBy(REFUSED);
    const asked = shown();
    const late = await tap('end');
    server.clock = (...asked) => clockOf(...asked, 12);
    await clock.refresh();
    expect(await unsent.remove(asked)).toBe(true);
    await quiet();
    expect(server.sent.map(({ operationId, payload }) => [operationId, payload.expectedVersion])).toEqual([
      [late, 12],
    ]);
    expect(await operationsOf()).toEqual([]);
  });

  /** Two taps past their seven days: the person may delete them, and the app still sends the first. */
  async function sendInFlight() {
    const phone = await stoppedBy(REFUSED, 0);
    const reply = Promise.withResolvers<Reply>();
    phone.server.reply = () => reply.promise;
    const capturedAt = new Date(NOW.getTime() - 8 * 24 * 60 * 60_000);
    const [first, second] = [phone.press('switch', BREAK), phone.press('end')];
    for (const tap of [first, second]) await phone.outbox.save({ ...tap, capturedAt });
    await quiet();
    expect(phone.sentIds()).toEqual([first.operationId]);
    expect(phone.statuses()[0]).toEqual([first.operationId, 'failed']);
    let removed: Awaited<ReturnType<typeof phone.unsent.remove>> | undefined;
    const removal = phone.unsent.remove(phone.shown()).then((answer) => (removed = answer));
    await quiet();
    expect(removed).toBeUndefined();
    return { ...phone, reply, removal, first: first.operationId, second: second.operationId };
  }

  test('stops waiting for a send after fifteen seconds and respects a later sign-out', async () => {
    const { store, session, unsent, shown, operationsOf, ids, outbox, server } = await stoppedBy(REFUSED);
    const gate = Promise.withResolvers<void>();
    const { read } = store;
    store.read = async (...args) => {
      await gate.promise;
      return read(...args);
    };
    jest.useFakeTimers({ now: NOW });
    const pass = outbox.send();
    await quiet();
    const results: Awaited<ReturnType<typeof unsent.remove>>[] = [];
    void unsent.remove(shown()).then((result) => results.push(result));
    await quiet();
    jest.advanceTimersByTime(14999);
    await quiet();
    expect(results).toEqual([]);
    jest.advanceTimersByTime(1);
    await quiet();
    expect(results).toEqual(['pending']);
    session.signOutHere();
    gate.resolve();
    await pass;
    await quiet();
    expect(await operationsOf()).toEqual(ids);
    expect(server.sent).toEqual([]);
  });

  test('waits for a send in flight, and nothing it names is sent after it', async () => {
    const { reply, removal, first, sentIds, operationsOf } = await sendInFlight();
    reply.resolve(accepted(4));
    expect(await removal).toBe(true);
    await quiet();
    expect(sentIds()).toEqual([first]);
    expect(await operationsOf()).toEqual([]);
  });

  test('that fails after its wait says so, and what stayed is sent', async () => {
    const { phone, reply, removal, first, second, sentIds } = await sendInFlight();
    let deletions = 0;
    phone.database.phone.meddle = (sql) => {
      if (!sql.startsWith('DELETE FROM time_events')) return;
      deletions += 1;
      if (deletions === 2) throw new Error('disk I/O error');
    };
    reply.resolve(accepted(4));
    expect(await removal).toBe(false);
    await quiet();
    expect(sentIds()).toEqual([first, second]);
  });

  test('deletes nothing once the session ended in its wait', async () => {
    const { session, removal, first, second, operationsOf } = await sendInFlight();
    session.signOutHere();
    expect(await removal).toBe(false);
    expect(await operationsOf()).toEqual([first, second]);
  });

  test('what stays goes on from the last recorded tap, not from a clock the server answered before it', async () => {
    const { unsent, server, clock, shown, outbox, press, tap, sentIds } = await stoppedBy(REFUSED, 0);
    await clock.refresh();
    setSystemTime(new Date(NOW.getTime() + 60_000));
    server.clock = () => new Response('', { status: 503 });
    const refused = press('end');
    server.reply = ({ operationId }) => (operationId === refused.operationId ? REFUSED : accepted(4));
    await tap('switch');
    await outbox.save(refused);
    await quiet();
    const late = await tap('switch');
    server.sent.length = 0;
    expect(await unsent.remove(shown().slice(0, 1))).toBe(true);
    await quiet();
    expect(sentIds()).toEqual([late]);
    expect(server.sent[0]?.payload.expectedVersion).toBe(4);
  });

  test('the notes of a wrong clock, a later tap included, go together and none is ever sent', async () => {
    const { unsent, ids, tap, shown, session, sentIds, operationsOf } = await stoppedBy(WRONG_CLOCK);
    const later = await tap('switch');
    const view = unsent.state().view;
    expect(view && chainIsOnlyNotes(view)).toBe(true);
    expect(shown().map(({ operationId }) => operationId)).toEqual([...ids, later]);
    // The person sets the clock right and comes back.
    session.setForeground(false);
    session.setForeground(true);
    await quiet();
    expect(sentIds()).toEqual([]);
    await unsent.remove(shown());
    await quiet();
    expect(sentIds()).toEqual([]);
    expect(await operationsOf()).toEqual([]);
  });

  test('a tap made while the question about notes is open stays a note', async () => {
    const { unsent, tap, shown, statuses, sentIds } = await stoppedBy(WRONG_CLOCK);
    const asked = shown();
    const late = await tap('switch');
    await unsent.remove(asked);
    await quiet();
    expect(statuses()).toEqual([[late, 'correction']]);
    expect(sentIds()).toEqual([]);
  });

  test('a record of a newer app version among notes goes first, and the notes stay notes', async () => {
    const { phone, unsent, statuses, shown, ids, session, sentIds } = await stoppedBy(WRONG_CLOCK, 3);
    const [first = '', newer = '', last = ''] = ids;
    phone.database.phone.file?.sqlite.run(
      `UPDATE time_events SET record = json_set(record, '$.version', 2) WHERE operation_id = '${newer}'`,
    );
    session.setForeground(false);
    session.setForeground(true);
    await quiet();
    expect(statuses().map(([id]) => id)).toEqual([newer, first, last]);
    const view = unsent.state().view;
    const asked = view ? deletionScope(view) : [];
    expect(asked.map(({ operationId }) => operationId)).toEqual([newer]);
    await unsent.remove(asked);
    await quiet();
    expect(statuses()).toEqual([
      [first, 'correction'],
      [last, 'held'],
    ]);
    await unsent.remove(shown());
    await quiet();
    expect(statuses()).toEqual([]);
    expect(sentIds()).toEqual([]);
  });

  test('deleting an unreadable event behind the first one leaves what the first one expects', async () => {
    const { ids, shown, setVersion, unsent, server, clock } = await stoppedBy(REFUSED);
    const [first = '', last = ''] = ids;
    setVersion(2, last);
    await unsent.refresh();
    server.clock = (...asked) => clockOf(...asked, 12);
    await clock.refresh();
    const [stop] = shown();
    if (stop?.status !== 'unreadable') throw new Error('The unreadable stop is missing.');
    expect(await unsent.remove([stop])).toBe(true);
    await quiet();
    expect(server.sent).toEqual([]);
    expect(await unsent.resend()).toBe(true);
    await quiet();
    expect(
      server.sent.map(({ operationId, payload }) => [String(operationId), payload.expectedVersion]),
    ).toEqual([[first, 3]]);
  });

  // This version cannot know what stopped the event, so a tap behind it is a note in each case.
  for (const record of ['newer', 'damaged'] as const)
    for (const reply of [WRONG_CLOCK, REFUSED])
      test(`what stays behind a deleted first event with a ${record} record is a note (${reply.code})`, async () => {
        const phone = await stoppedBy(reply);
        const { unsent, shown, statuses, ids, sentIds } = phone;
        const [first = '', second = ''] = ids;
        if (record === 'newer') phone.setVersion(2, first);
        else phone.damage(first);
        await unsent.refresh();
        expect(statuses()).toEqual([
          [first, 'unreadable'],
          [second, 'held'],
        ]);
        expect(await unsent.remove(shown().slice(0, 1))).toBe(true);
        await phone.reopen();
        expect(sentIds()).toEqual([]);
        expect(statuses()).toEqual([[second, 'correction']]);
        const view = unsent.state().view;
        expect(view && chainIsOnlyNotes(view)).toBe(true);
        // The person settles it as any note, and the next tap goes out.
        expect(await unsent.remove(shown())).toBe(true);
        const next = await phone.tap('end');
        expect(sentIds()).toEqual([next]);
      });

  test('a note stays while an unreadable record behind it stays, which is a note once it can be read', async () => {
    const { unsent, shown, statuses, ids, setVersion, reopen, sentIds } = await stoppedBy(WRONG_CLOCK);
    const [first = '', second = ''] = ids;
    setVersion(2, second);
    await unsent.refresh();
    const note = shown().filter(({ operationId }) => operationId === first);
    expect(await unsent.remove(note)).toBe(false);
    // The app was updated.
    setVersion(1, second);
    await reopen();
    expect(sentIds()).toEqual([]);
    expect(statuses()).toEqual([
      [first, 'correction'],
      [second, 'held'],
    ]);
  });

  test('an unreadable first event stays while another unreadable one behind it stays', async () => {
    const { unsent, shown, statuses, ids, setVersion, reopen, sentIds } = await stoppedBy(WRONG_CLOCK);
    for (const id of ids) setVersion(2, id);
    await unsent.refresh();
    expect(await unsent.remove(shown().slice(0, 1))).toBe(false);
    for (const id of ids) setVersion(1, id);
    await reopen();
    expect(sentIds()).toEqual([]);
    expect(statuses()).toEqual(ids.map((id, index) => [id, index === 0 ? 'correction' : 'held']));
  });

  test('notes and unreadable records go together when all are deleted', async () => {
    for (const unreadable of [[0], [1], [0, 1]]) {
      const { unsent, shown, ids, setVersion, sentIds, statuses } = await stoppedBy(WRONG_CLOCK);
      for (const index of unreadable) setVersion(2, ids[index]);
      await unsent.refresh();
      expect(await unsent.remove(shown())).toBe(true);
      await quiet();
      expect(statuses()).toEqual([]);
      expect(sentIds()).toEqual([]);
    }
  });

  test('touches no chain of another person or organization, and none of theirs holds it up', async () => {
    const { phone, unsent, shown, statuses, ids } = await stoppedBy(WRONG_CLOCK);
    const sqlite = phone.database.phone.file?.sqlite;
    for (const { userId, organizationId } of [ben, annaElsewhere])
      sqlite
        ?.query(
          `INSERT INTO time_events (operation_id, user_id, organization_id, captured_at, record)
           SELECT operation_id || ?1 || ?2, ?1, ?2, captured_at, json_set(record, '$.version', 2)
           FROM time_events WHERE user_id = ?3 AND organization_id = ?4 ORDER BY position`,
        )
        .run(userId, organizationId, anna.userId, anna.organizationId);
    const others = () =>
      sqlite
        ?.query('SELECT * FROM time_events WHERE (user_id, organization_id) <> (?, ?)')
        .all(anna.userId, anna.organizationId);
    const before = others();
    expect(before).toHaveLength(4);
    expect(await unsent.remove(shown().slice(0, 1))).toBe(true);
    await quiet();
    expect(statuses()).toEqual([[String(ids[1]), 'correction']]);
    expect(others()).toEqual(before);
  });

  test('behind a clock of a newer app version it deletes what was shown, and leaves the clock', async () => {
    const { phone, server, unsent, shown, statuses, tap } = await stoppedBy(REFUSED, 0);
    server.reply = () => 'cut';
    await tap('switch');
    const sqlite = phone.database.phone.file?.sqlite;
    sqlite?.run("UPDATE time_clocks SET record = json_set(record, '$.version', 2)");
    const before = sqlite?.query('SELECT * FROM time_clocks').all();
    await unsent.refresh();
    const asked = shown();
    const late = await tap('end');
    expect(await unsent.remove(asked)).toBe(true);
    await quiet();
    expect(statuses()).toEqual([[late, 'held']]);
    expect(sqlite?.query('SELECT * FROM time_clocks').all()).toEqual(before);
  });

  test('deletes all that was shown, also when one of them cannot be read any more', async () => {
    const { unsent, shown, ids, setVersion, operationsOf } = await stoppedBy(REFUSED);
    const asked = shown();
    setVersion(2, ids[1]);
    expect(await unsent.remove(asked)).toBe(true);
    setVersion(1, ids[1]);
    expect(await operationsOf()).toEqual([]);
  });

  test('another person cannot delete them, also with the question still open', async () => {
    const { unsent, session, signIn, shown, ids, operationsOf } = await stoppedBy(REFUSED);
    const asked = shown();
    session.signOutHere();
    expect(await unsent.remove(asked)).toBe(false);
    await signIn('ben');
    await unsent.remove(asked);
    expect(await operationsOf()).toEqual(ids);
  });
});
