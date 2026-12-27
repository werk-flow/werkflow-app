import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { clockDeviceView } from '@werkflow/domain/time-outbox';
import type { UnsentEventStatus } from '@werkflow/domain/time-outbox-status';
import { ANNA, BEN, ORGANIZATION, OTHER_ORGANIZATION, meOf, tokensOf } from '../session/fixtures';
import type { RefreshResult } from '../session/auth';
import { accepted, anna, app, ben, BREAK, clock, newPhone, quiet, tooOld, type Reply } from './fixtures';

const NOW = new Date('2026-12-23T08:00:00.000Z');
beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

const refused = (code: string) => ({ outcome: 'rejected', code });
const whole = (status: number, outcome: string, code: string): Response =>
  Response.json({ outcome, code }, { status });
/** Anna on a phone whose server is cut off, with a break and an end tapped. */
async function twoWaiting() {
  const phone = app();
  phone.server.reply = () => 'cut';
  await phone.signIn('anna');
  const taps = [phone.press('switch', BREAK), phone.press('end')];
  for (const tap of taps) expect(await phone.outbox.save(tap)).toBe('on_device');
  await quiet();
  phone.server.sent.length = 0;
  return { ...phone, ids: taps.map(({ operationId }) => operationId) };
}

describe('a tap', () => {
  test('is on the phone before the first call, with the time and the person of the press', async () => {
    const { server, signIn, press, outbox, store } = app();
    await signIn('anna');
    let stored: unknown;
    server.reply = async (): Promise<Reply> => {
      stored = (await store.read(anna)).outbox.events;
      return 'cut';
    };
    const tap = press('switch', BREAK);
    await outbox.save(tap);
    await quiet();
    expect(stored).toMatchObject([
      { operationId: tap.operationId, capturedAt: tap.capturedAt.toISOString(), ...anna, action: 'switch' },
    ]);
    expect(server.sent[0]).toMatchObject({
      actorUserId: ANNA,
      organizationId: ORGANIZATION,
      payload: { expectedSessionId: clock.state.sessionId, expectedVersion: 3, selection: BREAK },
    });
  });

  test('the phone could not store says so, calls nobody, and is stored once however often it is saved', async () => {
    const { phone, server, signIn, press, outbox, operationsOf } = app();
    await signIn('anna');
    server.reply = () => 'cut';
    for (const broken of ['INSERT INTO time_events', 'COMMIT']) {
      phone.database.phone.meddle = (sql) => {
        if (sql.startsWith(broken)) throw new Error('database or disk is full');
      };
      const tap = press('end');
      expect(await outbox.save(tap)).toBe('not_saved');
      await quiet();
      expect(server.sent).toEqual([]);
      phone.database.phone.meddle = () => undefined;
      expect(await outbox.save(tap)).toBe('on_device');
      expect(await outbox.save(tap)).toBe('on_device');
      expect((await operationsOf()).filter((id) => id === tap.operationId)).toHaveLength(1);
      await quiet();
      server.sent.length = 0;
    }
  });

  test('keeps the stored clock free of names', async () => {
    const { phone } = await twoWaiting();
    const rows = JSON.stringify(
      phone.database.phone.file?.sqlite.query('SELECT record FROM time_clocks').all(),
    );
    expect(rows).toContain(String(clock.state.sessionId));
    expect(rows).not.toContain(String(clock.state.activeJobInfo?.title));
  });
});

describe('the send', () => {
  test('goes in the order of the taps, one at a time, each on what the answer before it left', async () => {
    const { server, outbox, operationsOf, ids } = await twoWaiting();
    const first = Promise.withResolvers<Reply>();
    server.reply = (_, count) => (count === 1 ? first.promise : accepted(9));
    const pass = outbox.send();
    await quiet();
    expect(server.sent.map(({ operationId }) => operationId)).toEqual(ids.slice(0, 1));
    first.resolve(accepted(7));
    await pass;
    expect(server.sent.map(({ operationId }) => operationId)).toEqual(ids);
    expect(server.sent[1]?.payload.expectedVersion).toBe(7);
    expect(await operationsOf()).toEqual([]);
  });

  test('a call without an answer changes nothing, and the resend is the same operation', async () => {
    const { server, outbox, operationsOf, ids } = await twoWaiting();
    const lost: Reply[] = [
      'cut',
      whole(503, 'retry', 'unavailable'),
      whole(500, 'something', 'new'),
      new Response('<html>Hotspot</html>'),
      { outcome: 'retry', code: 'unavailable' },
    ];
    for (const reply of lost) {
      server.reply = () => reply;
      await outbox.send();
      expect(await operationsOf()).toEqual(ids);
    }
    expect(server.sent).toHaveLength(lost.length);
    server.reply = () => ({ ...accepted(4), outcome: 'replayed', code: 'replayed' });
    await outbox.send();
    const [once, ...more] = server.sent
      .filter(({ operationId }) => operationId === ids[0])
      .map((sent) => ({ ...sent, sentAt: null }));
    if (!once) throw new Error('Nothing was sent.');
    for (const sent of more) expect(sent).toEqual(once);
    expect(await operationsOf()).toEqual([]);
  });

  test('a refusal or a conflict stops the chain, also after a restart, until the person decides', async () => {
    const stops: { reply: Reply; status: UnsentEventStatus }[] = [
      { reply: refused('closed_period'), status: 'failed' },
      { reply: { outcome: 'conflict', code: 'version_conflict' }, status: 'conflict' },
      { reply: { outcome: 'conflict', code: 'correction_required' }, status: 'correction' },
      { reply: whole(400, 'rejected', 'invalid'), status: 'failed' },
    ];
    for (const { reply, status } of stops) {
      const { phone, server, outbox, store, ids } = await twoWaiting();
      server.reply = () => reply;
      await outbox.send();
      await outbox.send();
      expect(server.sent.map(({ operationId }) => operationId)).toEqual(ids.slice(0, 1));
      const view = clockDeviceView((await store.read(anna)).outbox, NOW);
      expect(view?.events.map((event) => event.status)).toEqual([status, 'held']);
      const restarted = app(phone);
      await restarted.session.restore();
      await quiet();
      expect(restarted.server.sent).toEqual([]);
    }
  });

  test('an event that waited seven days shows as not transferred, and is still sent', async () => {
    const { server, outbox, store, ids } = await twoWaiting();
    const later = new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000 + 60_000);
    const view = clockDeviceView((await store.read(anna)).outbox, later);
    expect(view?.events[0]).toMatchObject({ status: 'failed', code: 'expired' });
    server.reply = () => refused('outside_recording_window');
    await outbox.send();
    expect(server.sent[0]?.operationId).toBe(ids[0] ?? '');
  });

  test('a wrong phone clock stops the event, unless the phone may have slept over the answer', async () => {
    for (const [code, slept, status] of [
      ['device_clock_wrong', false, 'correction'],
      ['device_clock_wrong', true, 'pending'],
      // This answer judges the time of the tap, not the phone's clock.
      ['correction_required', true, 'correction'],
    ] as const) {
      const { server, session, outbox, store } = await twoWaiting();
      server.reply = (_, count) => {
        if (count > 1) return 'cut';
        if (slept) {
          session.setForeground(false);
          session.setForeground(true);
        }
        return { outcome: 'conflict', code };
      };
      await outbox.send();
      await quiet();
      const view = clockDeviceView((await store.read(anna)).outbox, NOW);
      expect(view?.events[0]?.status).toBe(status);
    }
  });

  test('two triggers are one pass', async () => {
    const { server, outbox, ids } = await twoWaiting();
    server.reply = () => accepted(4);
    await Promise.all([outbox.send(), outbox.send()]);
    await quiet();
    expect(server.sent.map(({ operationId }) => String(operationId))).toEqual(ids);
  });

  test('a tap stored after the last look of a pass is not left behind', async () => {
    const { server, store, outbox, press, operationsOf } = await twoWaiting();
    server.reply = () => accepted(4);
    const looked = Promise.withResolvers<void>();
    const stored = Promise.withResolvers<void>();
    const read = store.read;
    store.read = async (owner) => {
      const kept = await read(owner);
      if (kept.outbox.events.length === 0) {
        looked.resolve();
        await stored.promise;
      }
      return kept;
    };
    const pass = outbox.send();
    await looked.promise;
    const late = press('start', BREAK);
    expect(await outbox.save(late)).toBe('on_device');
    expect(server.sent).toHaveLength(2);
    stored.resolve();
    await pass;
    expect(server.sent[2]?.operationId).toBe(late.operationId);
    expect(await operationsOf()).toEqual([]);
  });

  test('nothing leaves from the background, and the return to the app sends', async () => {
    const { session, server, outbox, ids } = await twoWaiting();
    session.setForeground(false);
    await outbox.send();
    expect(server.sent).toEqual([]);
    session.setForeground(true);
    await quiet();
    expect(server.sent[0]?.operationId).toBe(ids[0] ?? '');
  });

  test('a phone locked while the store still reads sends nothing, and no verdict follows', async () => {
    const { phone, session, server, outbox, store } = await twoWaiting();
    server.reply = () => ({ outcome: 'conflict', code: 'device_clock_wrong' });
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('SELECT operation_id')) session.setForeground(false);
    };
    await outbox.send();
    expect(server.sent).toEqual([]);
    expect((await store.read(anna)).outbox.events.map(({ verdict }) => verdict)).toEqual([null, null]);
  });

  test('a phone locked while its sign-in is renewed sends nothing before the return', async () => {
    for (const renewed of ['before the request', 'after a refused one']) {
      const { session, server, answers, outbox, ids } = await twoWaiting();
      const renewal = Promise.withResolvers<RefreshResult>();
      answers.refresh = () => renewal.promise;
      if (renewed === 'before the request') setSystemTime(new Date(NOW.getTime() + 60 * 60 * 1000));
      server.reply = (_, count) =>
        count === 1 && renewed !== 'before the request'
          ? whole(401, 'retry', 'unauthenticated')
          : accepted(4);
      const pass = outbox.send();
      await quiet();
      const before = server.sent.length;
      expect(before).toBe(renewed === 'before the request' ? 0 : 1);
      session.setForeground(false);
      renewal.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna') });
      await pass;
      expect(server.sent).toHaveLength(before);
      session.setForeground(true);
      await quiet();
      expect(server.sent.slice(before).map(({ operationId }) => String(operationId))).toEqual(ids);
      setSystemTime(NOW);
    }
  });

  test('no send starts between a new token and the lock right behind it', async () => {
    const { session, server, answers, outbox } = await twoWaiting();
    const asked = Promise.withResolvers<void>();
    answers.refresh = async () => {
      asked.resolve();
      return { kind: 'session', tokens: tokensOf(ANNA, 'anna-renewed') };
    };
    const visits: (number | null)[] = [];
    server.reply = () => {
      visits.push(session.visit());
      return whole(401, 'retry', 'unauthenticated');
    };
    const pass = outbox.send();
    await asked.promise;
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    // Waits for the renewal of the outbox, so the lock falls right behind its answer.
    await session.accessToken(binding, 'access-anna');
    session.setForeground(false);
    await pass;
    expect(visits).not.toContain(null);
    expect(visits).not.toEqual([]);
  });

  test('a call during a request that then breaks off sends once more', async () => {
    const { server, outbox, ids } = await twoWaiting();
    const hanging = Promise.withResolvers<Reply>();
    server.reply = (_, count) => (count === 1 ? hanging.promise : 'cut');
    const pass = outbox.send();
    await quiet();
    void outbox.send();
    hanging.resolve('cut');
    await pass;
    expect(server.sent.map(({ operationId }) => operationId)).toEqual([ids[0], ids[0]].map(String));
  });

  test('a store that fails once holds back that pass only', async () => {
    const { phone, server, outbox, operationsOf } = await twoWaiting();
    server.reply = () => accepted(4);
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('SELECT operation_id')) throw new Error('database is locked');
    };
    await outbox.send();
    expect(server.sent).toEqual([]);
    phone.database.phone.meddle = () => undefined;
    await outbox.send();
    expect(await operationsOf()).toEqual([]);
  });

  test('goes again once the server answers the person again', async () => {
    const { session, server, client } = await twoWaiting();
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.checked(binding, 'offline');
    await quiet();
    server.sent.length = 0;
    await client.checkAccess();
    await quiet();
    expect(server.sent).not.toEqual([]);
  });
});

describe('whose events', () => {
  test('a restart sends for the kept session of the same person', async () => {
    const { phone, ids } = await twoWaiting();
    const { session, server, operationsOf } = app(phone);
    await session.restore();
    await quiet();
    expect(server.sent.map(({ operationId, bearer }) => [operationId, bearer])).toEqual(
      ids.map((id) => [id, ANNA]),
    );
    expect(await operationsOf()).toEqual([]);
  });

  test('the next person neither reads nor sends them; their own person does after signing in again', async () => {
    const { session, server, store, signIn, operationsOf, ids } = await twoWaiting();
    server.reply = () => accepted(4);
    session.signOutHere();
    await signIn('ben');
    await quiet();
    expect(server.sent).toEqual([]);
    expect((await store.read(ben)).outbox.events).toEqual([]);
    session.signOutHere();
    await signIn('anna');
    await quiet();
    expect(server.sent.map(({ operationId, bearer }) => [operationId, bearer])).toEqual(
      ids.map((id) => [id, ANNA]),
    );
    expect(await operationsOf()).toEqual([]);
  });

  test('events of another organization wait until the person works there again', async () => {
    const { session, server, ids } = await twoWaiting();
    const move = async (organizationId: string): Promise<void> => {
      const binding = session.binding();
      if (!binding) throw new Error('Nobody is signed in.');
      session.choose(binding, meOf(ANNA, organizationId));
      await quiet();
    };
    server.reply = () => accepted(4);
    await move(OTHER_ORGANIZATION);
    expect(server.sent).toEqual([]);
    await move(ORGANIZATION);
    expect(server.sent.map(({ operationId, organization }) => [operationId, organization])).toEqual(
      ids.map((id) => [id, ORGANIZATION]),
    );
  });

  test('a session that ends between two events stops the pass there', async () => {
    const { session, server, outbox, operationsOf, ids } = await twoWaiting();
    server.reply = () => {
      // The answer is on its way when the phone is handed over.
      session.signOutHere();
      return accepted(4);
    };
    await outbox.send();
    await quiet();
    expect(server.sent).toHaveLength(1);
    // The late answer reached nobody. The server answers the resend as `replayed`.
    expect(await operationsOf()).toEqual(ids);
  });

  for (const [name, to] of [
    ['a sign-out', null],
    ['a change of organization', OTHER_ORGANIZATION],
  ] as const)
    test(`${name} after an answer was stored stops the pass: the next event never goes out for what is live now`, async () => {
      const { phone, session, server, outbox, ids, operationsOf } = await twoWaiting();
      server.reply = () => accepted(4);
      phone.database.phone.meddle = (sql) => {
        const binding = session.binding();
        if (!binding || !sql.startsWith('DELETE FROM time_events')) return;
        if (to) session.choose(binding, meOf(ANNA, to));
        else session.signOutHere();
      };
      await outbox.send();
      await quiet();
      expect(server.sent.map(({ organization }) => organization)).toEqual([ORGANIZATION]);
      expect(await operationsOf()).toEqual(ids.slice(1));
    });

  test('a forbidden for the whole request never marks an event: the person is asked about', async () => {
    for (const access of [true, false]) {
      const { session, server, store, outbox, ids } = await twoWaiting();
      server.reply = () => whole(403, 'rejected', 'forbidden');
      if (!access) server.me = () => whole(403, 'rejected', 'forbidden');
      await outbox.send();
      await quiet();
      expect(session.binding() !== null).toBe(access);
      const { events } = (await store.read(anna)).outbox;
      expect(events.map(({ operationId, verdict }) => [operationId, verdict])).toEqual(
        ids.map((id) => [id, null]),
      );
    }
  });

  test('a server that takes the session for another person or organization is asked who is signed in, once', async () => {
    for (const reply of [
      { outcome: 'retry', code: 'unauthenticated' },
      { outcome: 'rejected', code: 'organization_mismatch' },
    ]) {
      const { server, outbox, operationsOf, ids } = await twoWaiting();
      server.reply = () => reply;
      server.asked = 0;
      await outbox.send();
      await quiet();
      expect([server.asked, server.sent.length]).toEqual([1, 1]);
      expect(await operationsOf()).toEqual(ids);
    }
  });

  test('nobody taps the clock without a session, and a tap of a session that just ended stays its person’s', async () => {
    const { session, outbox, signIn, press, operationsOf } = app(newPhone());
    expect(outbox.tap('end', null, null)).toBeNull();
    await signIn('anna');
    const tap = press('end');
    session.signOutHere();
    await signIn('ben');
    expect(await outbox.save(tap)).toBe('on_device');
    expect(await operationsOf()).toEqual([tap.operationId]);
    expect(await operationsOf({ userId: BEN, organizationId: ORGANIZATION })).toEqual([]);
  });
});

describe('an app that is too old', () => {
  test('keeps each event unchanged and asks only who is signed in, until the server accepts the app', async () => {
    const { session, server, outbox, store, ids } = await twoWaiting();
    const before = (await store.read(anna)).outbox.events;
    server.reply = tooOld;
    await outbox.send();
    await quiet();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
    // One answer is enough: neither the next event nor another trigger asks again.
    expect(server.sent.map(({ operationId }) => operationId)).toEqual(ids.slice(0, 1));
    server.me = tooOld;
    session.setForeground(false);
    session.setForeground(true);
    await outbox.send();
    await quiet();
    expect(server.sent).toHaveLength(1);
    expect((await store.read(anna)).outbox.events).toEqual(before);
  });

  test('sends what waited as soon as the server accepts it, without a restart or a tap', async () => {
    const { session, server, client, outbox, operationsOf, ids } = await twoWaiting();
    const { me } = server;
    server.reply = tooOld;
    await outbox.send();
    const [refusedOnce] = server.sent.splice(0);
    server.reply = (_, count) => accepted(3 + count);
    session.setForeground(false);
    session.setForeground(true);
    server.me = me;
    await client.checkAccess();
    await quiet();
    expect(server.sent.map(({ operationId }) => operationId)).toEqual(ids);
    expect({ ...server.sent[0], sentAt: null }).toEqual({ ...refusedOnce, sentAt: null });
    expect(await operationsOf()).toEqual([]);
  });

  test('a start without signal shows the unsent time and takes a tap behind it', async () => {
    const before = await twoWaiting();
    before.server.reply = tooOld;
    await before.outbox.send();
    const after = app(before.phone);
    after.server.reply = () => 'cut';
    after.server.clock = () => 'cut';
    after.server.me = () => {
      throw new Error('no connection');
    };
    await after.session.restore();
    await after.client.checkAccess();
    await quiet();
    expect(after.session.state()).toEqual({ status: 'signedIn', check: 'offline' });
    expect(after.unsent.state().view?.events.map(({ operationId }) => operationId)).toEqual(before.ids);
    expect(await after.clock.act(BREAK)).toBe(true);
    expect(await after.operationsOf()).toHaveLength(3);
  });

  test('the next person sees and sends nothing of the last one', async () => {
    const { session, server, signIn, outbox, unsent, operationsOf, ids } = await twoWaiting();
    server.reply = tooOld;
    server.me = tooOld;
    await outbox.send();
    session.signOutHere();
    server.sent.length = 0;
    await signIn('ben');
    await quiet();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
    expect(unsent.state().view).toBeNull();
    expect(server.sent).toEqual([]);
    expect(await operationsOf()).toEqual(ids);
  });

  test('a stopped time can still be deleted', async () => {
    const { server, outbox, client, unsent, operationsOf } = await twoWaiting();
    server.reply = () => refused('closed_period');
    await outbox.send();
    server.me = tooOld;
    await client.checkAccess();
    await quiet();
    const events = unsent.state().view?.events ?? [];
    expect(events).toHaveLength(2);
    expect(await unsent.remove(events)).toBe(true);
    expect(await operationsOf()).toEqual([]);
  });

  test('keeps the event whose repeated send the block overtakes', async () => {
    const { session, server, answers, client, outbox, operationsOf, ids } = await twoWaiting();
    const renewal = Promise.withResolvers<RefreshResult>();
    answers.refresh = () => renewal.promise;
    server.reply = (_, count) =>
      count === 1
        ? Response.json({ outcome: 'retry', code: 'unauthenticated' }, { status: 401 })
        : accepted(3 + count);
    server.me = tooOld;
    const sending = outbox.send();
    await quiet();
    await client.checkAccess();
    renewal.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
    await sending;
    await quiet();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
    expect(server.sent.map(({ operationId }) => operationId)).toEqual(ids.slice(0, 1));
    expect(await operationsOf()).toEqual(ids);
  });
});
