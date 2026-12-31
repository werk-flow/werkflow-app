import { afterEach, beforeEach, describe, expect, jest, setSystemTime, test } from 'bun:test';
import { z } from '@werkflow/contracts/zod';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import {
  accepted,
  app,
  BREAK,
  CLOCKED_OUT,
  clockOf,
  CONFIRMED,
  newPhone,
  quiet,
  tooOld,
} from '../outbox/fixtures';
import { ANNA, BEN, meOf, ORGANIZATION, OTHER_ORGANIZATION } from '../session/fixtures';
import { chainPill, chainSteps, pillOf } from '../clock-messages';
import { visitState } from '../heute/visits';
import { entryOf, ownTimeAnswer } from '../own-time/fixtures';
import { ownClockAnswer } from './fixtures';
import { readOwnClock } from './own-clock';

beforeEach(() => void setSystemTime(CONFIRMED));
afterEach(() => {
  jest.useRealTimers();
  setSystemTime();
});

type Phone = ReturnType<typeof app>;

/** Notes what the clock shows, each time it changes: its status and the marker beside it. */
function watched({ clock }: Phone): string[] {
  const shown: string[] = [];
  const looks = (): string => {
    const { state, marker } = clock.state().shown;
    return `${state?.status ?? 'nothing'} ${marker ?? 'settled'}`;
  };
  let last = looks();
  clock.subscribe(() => {
    if (looks() !== last) shown.push((last = looks()));
  });
  return shown;
}

/** Anna's app with signal, after the server's first answer. */
async function signedIn(phone = newPhone()): Promise<Phone> {
  const running = app(phone);
  await running.signIn('anna');
  await quiet();
  return running;
}

/** Starts the app again on the phone of `before`. */
async function restarted(before: Phone, connected: boolean): Promise<Phone> {
  const after = app(before.phone);
  after.server.me = (...asked) => (connected ? before.server.me(...asked) : cut());
  if (!connected) {
    after.server.clock = () => 'cut';
    after.server.reply = () => 'cut';
  }
  await after.session.restore();
  await after.client.checkAccess();
  await quiet();
  return after;
}
const cut = (): never => {
  throw new Error('no connection');
};

describe('with signal', () => {
  test('an end recorded after history opens closes the row even if an earlier read answers last', async () => {
    const { clock, server, ownTime, outbox } = await signedIn();
    const end = Promise.withResolvers<ReturnType<typeof accepted>>();
    server.reply = () => end.promise;
    expect(await clock.act(null)).toBe(true);
    server.history = () => Response.json(ownTimeAnswer());
    ownTime.show();
    await quiet();
    const row = () => ownTime.state().time?.days[0]?.intervals[0]?.state;
    expect(row()).toBe('running');
    const old = Promise.withResolvers<Response>();
    server.history = () => old.promise;
    const pending = ownTime.reload();
    await quiet();
    server.clock = (...asked) => clockOf(...asked, 4, CLOCKED_OUT);
    const history = ownTimeAnswer();
    history.entries.push(entryOf('d', 'clock_out', history.confirmedAt));
    server.history = () => Response.json(history);
    end.resolve(accepted(4));
    await outbox.send();
    await quiet();
    old.resolve(Response.json(ownTimeAnswer()));
    await pending;
    expect(row()).toBe('closed');
  });

  test('a tap shows at once and stays until the server’s clock has it, without a step back', async () => {
    const phone = await signedIn();
    expect(phone.clock.state()).toMatchObject({ ready: true, failed: false, shown: { marker: null } });
    const shown = watched(phone);
    phone.server.reply = () => {
      phone.server.clock = (...asked) => clockOf(...asked, 4, { status: 'on_break', currentActivity: BREAK });
      return accepted(4);
    };
    expect(await phone.clock.act(BREAK)).toBe(true);
    await quiet();
    expect(shown).toEqual(['on_break sending', 'on_break settled']);
    expect(phone.clock.state().shown.state?.sessionVersion).toBe(4);
    expect(phone.clock.state().ready).toBe(true);
  });

  test('no tap starts from a clock the person does not see, and the first one names the version it saw', async () => {
    const phone = app();
    let answer = (): void => undefined;
    phone.server.clock = (...asked) =>
      new Promise((resolve) => (answer = () => resolve(clockOf(...asked, 7))));
    await phone.signIn('anna');
    await quiet();
    expect(await phone.clock.act(BREAK)).toBe(false);
    answer();
    await quiet();
    expect(await phone.clock.act(BREAK)).toBe(true);
    await quiet();
    expect(phone.server.sent.map(({ payload }) => payload.expectedVersion)).toEqual([7]);
  });

  test('a read that fails says so and holds the taps back, until a retry brings the clock', async () => {
    const phone = app();
    phone.server.clock = () => new Response('', { status: 503 });
    await phone.signIn('anna');
    await quiet();
    expect(phone.clock.state()).toMatchObject({ ready: false, failed: true, shown: { state: null } });
    phone.server.clock = (...asked) => clockOf(...asked, 3);
    await phone.clock.retry();
    await quiet();
    expect(phone.clock.state()).toMatchObject({ ready: true, failed: false });
  });

  test('a read that got no answer is asked again once any request reaches the server', async () => {
    const phone = await signedIn();
    phone.server.clock = () => 'cut';
    expect(await phone.clock.act(BREAK)).toBe(true);
    await quiet();
    expect(phone.clock.state()).toMatchObject({ ready: true, shown: { settling: true } });
    phone.server.clock = (...asked) => clockOf(...asked, 4, { status: 'on_break', currentActivity: BREAK });
    const binding = phone.session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    const read = phone.server.clocksRead;
    await phone.client.request(binding, { path: '/api/field-sync/v1/me' }, z.unknown());
    await quiet();
    expect(phone.server.clocksRead).toBe(read + 1);
    expect(phone.clock.state()).toMatchObject({
      ready: true,
      failed: false,
      shown: { settling: false, state: { sessionVersion: 4 } },
    });
  });

  test('a read the server refuses is not repeated without a pause while nobody can renew the token', async () => {
    const phone = await signedIn();
    const read = phone.server.clocksRead;
    const expired = { outcome: 'retry', code: 'unauthenticated' };
    phone.server.clock = () =>
      phone.server.clocksRead < read + 20 ? Response.json(expired, { status: 401 }) : 'cut';
    expect(await phone.clock.act(BREAK)).toBe(true);
    await quiet();
    expect(phone.server.clocksRead).toBe(read + 1);
    expect(phone.clock.state()).toMatchObject({ ready: true, shown: { settling: true } });
  });

  test('behind a refused end it still names the clock the server confirmed, also while the read fails', async () => {
    const phone = await signedIn();
    phone.server.reply = () => ({ outcome: 'rejected', code: 'closed_period' });
    phone.server.clock = () => new Response('', { status: 503 });
    expect(await phone.clock.act(null)).toBe(true);
    await quiet();
    const { view } = phone.unsent.state();
    const { shown, confirmed } = phone.clock.state();
    expect(view?.status).toBe('stopped');
    expect(shown.state?.isClockedIn).toBe(false);
    expect(confirmed?.isClockedIn).toBe(true);
    expect(view && chainSteps(view, confirmed)?.steps).toHaveLength(4);
  });

  test('a start the server recorded counts as confirmed, until a later read finds its session ended', async () => {
    const phone = app();
    const { server, clock } = phone;
    server.clock = (...asked) => clockOf(...asked, 3, CLOCKED_OUT);
    await phone.signIn('anna');
    await quiet();
    const { sessionId } = accepted(1).state;
    server.reply = () => 'cut';
    expect(await clock.act({ kind: 'work', allocationKind: 'unallocated', jobId: null })).toBe(true);
    expect(await clock.act(null)).toBe(true);
    await quiet();
    // Back with signal the server records the start and refuses the end, and the read behind it fails.
    setSystemTime(new Date(CONFIRMED.getTime() + 60_000));
    const before = server.sent.length;
    server.reply = (_, count) =>
      count === before + 1 ? accepted(1) : { outcome: 'rejected', code: 'closed_period' };
    server.clock = () => new Response('', { status: 503 });
    await phone.outbox.send();
    await quiet();
    const stepsNow = () => {
      const { view } = phone.unsent.state();
      expect(view?.status).toBe('stopped');
      return view && chainSteps(view, clock.state().confirmed);
    };
    expect(clock.state().confirmed).toMatchObject({ isClockedIn: true, sessionId });
    expect(stepsNow()?.steps).toHaveLength(4);
    // The office ends that session. The times still wait, and the panel no longer asks for its end.
    setSystemTime(new Date(CONFIRMED.getTime() + 120_000));
    server.clock = (...asked) => clockOf(...asked, 2, CLOCKED_OUT);
    await clock.refresh();
    await quiet();
    expect(clock.state().confirmed?.isClockedIn).toBe(false);
    expect(stepsNow()).toBeNull();
  });

  test('a new confirmed clock reaches the screen also while the shown one stands on unsent time', async () => {
    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    expect(await phone.clock.act(BREAK)).toBe(true);
    await quiet();
    const { shown } = phone.clock.state();
    let heard = 0;
    phone.clock.subscribe(() => (heard += 1));
    phone.server.clock = (...asked) => clockOf(...asked, 9);
    await phone.clock.refresh();
    expect(phone.clock.state().confirmed?.sessionVersion).toBe(9);
    expect(phone.clock.state().shown.state).toBe(shown.state);
    expect(heard).toBeGreaterThan(0);
  });

  test('a clock that waits for the server’s answer says so, though the panel of unsent time is empty', async () => {
    const phone = await signedIn();
    const answer = Promise.withResolvers<Response>();
    phone.server.clock = () => answer.promise;
    expect(await phone.clock.act(BREAK)).toBe(true);
    await quiet();
    const { view } = phone.unsent.state();
    expect([phone.clock.state().ready, view]).toEqual([false, null]);
    expect(pillOf(phone.clock.state().shown, view)).toBe('sending');
  });

  test('of two reads only the newer one counts, whichever answers last', async () => {
    const phone = await signedIn();
    const older = Promise.withResolvers<Response>();
    phone.server.clock = () => older.promise;
    const first = phone.clock.refresh();
    await quiet();
    phone.server.clock = (...asked) => clockOf(...asked, 6);
    await phone.clock.refresh();
    older.resolve(clockOf(ANNA, null, 5));
    await first;
    expect(phone.clock.state().shown.state?.sessionVersion).toBe(6);
  });

  test('a retry ends with the newest read, not with one whose answer no longer counts', async () => {
    const phone = await signedIn();
    const reads = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()] as const;
    const from = phone.server.clocksRead;
    phone.server.clock = () => (phone.server.clocksRead === from + 1 ? reads[0] : reads[1]).promise;
    let ended = false;
    const retried = phone.clock.retry().then(() => (ended = true));
    await quiet();
    void phone.clock.refresh();
    reads[0].resolve(clockOf(ANNA, null, 5));
    await quiet();
    expect(ended).toBe(false);
    reads[1].resolve(clockOf(ANNA, null, 6));
    await retried;
    expect(phone.clock.state().shown.state?.sessionVersion).toBe(6);
  });

  test('a retry ends once a newer read has failed, however long the older one still takes', async () => {
    const phone = await signedIn();
    const failing = () => new Response('', { status: 503 });
    phone.server.clock = failing;
    await phone.clock.refresh();
    phone.server.clock = () => new Promise(() => undefined);
    let busy = true;
    void phone.clock.retry().then(() => (busy = false));
    await quiet();
    expect(busy).toBe(true);
    phone.server.clock = failing;
    await phone.client.checkAccess();
    await quiet();
    expect([busy, phone.clock.state().failed]).toEqual([false, true]);
  });

  test('a wait for a read that is open goes on in the background, where no new one starts', async () => {
    const phone = await signedIn();
    const answer = Promise.withResolvers<Response>();
    phone.server.clock = () => answer.promise;
    void phone.clock.refresh();
    let done = false;
    const waited = phone.clock.settled().then(() => (done = true));
    phone.session.setForeground(false);
    void phone.clock.refresh();
    await quiet();
    expect(done).toBe(false);
    answer.resolve(clockOf(ANNA, null, 5));
    await waited;
    expect(phone.clock.state().shown.state?.sessionVersion).toBe(5);
  });

  test('time on its way to the server says so in its panel, and waits for a network only without one', async () => {
    const phone = await signedIn();
    const pill = () => {
      const { view } = phone.unsent.state();
      return view && chainPill(view, phone.clock.state().shown, false);
    };
    const reply = Promise.withResolvers<'cut'>();
    phone.server.reply = () => reply.promise;
    expect(await phone.clock.act(BREAK)).toBe(true);
    await quiet();
    expect(pill()).toEqual({ state: 'sending', label: 'Wird übertragen' });
    reply.resolve('cut');
    await quiet();
    expect(pill()).toEqual({ state: 'pending', label: 'Wartet auf Netz' });
  });

  test('a check that fails holds the taps back too: the app says so and offers a retry', async () => {
    const before = await signedIn();
    const phone = app(before.phone);
    phone.server.me = () => new Response('', { status: 503 });
    await phone.session.restore();
    await phone.client.checkAccess();
    await quiet();
    expect(phone.clock.state()).toMatchObject({ ready: false, failed: true });
  });

  test.each(['503', 'cut'])(
    'a first check after the sign-in that fails (%s) says so, until a retry brings the clock',
    async (answer) => {
      const phone = app();
      const { me } = phone.server;
      phone.server.me = () => (answer === '503' ? new Response('', { status: 503 }) : cut());
      await phone.session.signIn('anna@example.test', 'x');
      // Nobody has asked yet, so the clock still loads.
      expect(phone.clock.state().failed).toBe(false);
      await phone.client.checkAccess();
      await quiet();
      expect(phone.session.binding()?.organizationId).toBeNull();
      expect(phone.clock.state()).toMatchObject({ ready: false, failed: true, shown: { state: null } });
      phone.server.me = me;
      await phone.clock.retry();
      await quiet();
      expect(phone.clock.state()).toMatchObject({ ready: true, failed: false });
      phone.session.signOutHere();
      expect(phone.clock.state().failed).toBe(false);
    },
  );

  test('a new name of the person changes nothing about their clock and their unsent time', async () => {
    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    phone.server.clock = () => 'cut';
    expect(await phone.clock.act(BREAK)).toBe(true);
    await quiet();
    phone.server.me = (userId) => Response.json({ ...meOf(userId), name: 'Anna Neu' });
    await phone.client.checkAccess();
    await quiet();
    expect(phone.unsent.state().view?.events).toHaveLength(1);
    expect(phone.clock.state().shown.state?.status).toBe('on_break');
  });

  test('a session that needs a review takes no tap, and its person can still leave', async () => {
    const phone = app();
    phone.server.clock = (...asked) => clockOf(...asked, 3, { recoveryReason: 'unusually_long' });
    await phone.signIn('anna');
    await quiet();
    expect(await phone.clock.act(null)).toBe(false);
    expect(phone.clock.running()).toBe('cannot_end');
    expect(phone.server.sent).toEqual([]);
  });
});

describe('without signal', () => {
  test('a restart shows the kept clock, a tap goes on from it, and it is sent once with signal', async () => {
    const offline = await restarted(await signedIn(), false);
    expect(offline.clock.state()).toMatchObject({
      ready: true,
      failed: false,
      shown: { marker: 'offline', state: { status: 'working', activeJobInfo: null } },
    });
    expect(await offline.clock.act(null)).toBe(true);
    expect(offline.clock.state().shown).toMatchObject({
      marker: 'waiting',
      state: { status: 'clocked_out' },
    });

    const online = app(offline.phone);
    const shown = watched(online);
    online.server.reply = () => {
      online.server.clock = (...asked) =>
        clockOf(...asked, 3, { status: 'clocked_out', sessionId: null, sessionVersion: null });
      return accepted(4);
    };
    await online.session.restore();
    await online.client.checkAccess();
    await quiet();
    // Also while the server still answers the clock from before the tap.
    expect(shown.filter((now) => now.startsWith('working'))).toEqual([]);
    expect(shown.at(-1)).toBe('clocked_out settled');
    expect(online.server.sent.map(({ payload }) => [payload.action, payload.expectedVersion])).toEqual([
      ['end', 3],
    ]);
  });

  test('a phone that never saw the clock says so and takes no tap', async () => {
    const before = app();
    before.server.clock = () => 'cut';
    await before.signIn('anna');
    const offline = await restarted(before, false);
    expect(offline.clock.state()).toMatchObject({ ready: false, failed: true, shown: { state: null } });
    expect(await offline.clock.act(BREAK)).toBe(false);
  });

  test('a server that does not answer holds the taps back for three seconds, never longer', async () => {
    const before = await signedIn();
    jest.useFakeTimers();
    const after = app(before.phone);
    after.server.me = () => cut();
    after.server.clock = () => new Promise<never>(() => undefined);
    await after.session.restore();
    await quiet();
    expect(after.clock.state()).toMatchObject({ ready: false, shown: { state: { status: 'working' } } });
    jest.advanceTimersByTime(3000);
    expect(after.clock.state().ready).toBe(true);
  });
});

describe('a break whose job the server withholds', () => {
  const BREAK_SEGMENT = '60000000-0000-4000-8000-000000000003';
  const withheld = {
    status: 'on_break',
    currentSegmentId: BREAK_SEGMENT,
    currentActivity: BREAK,
    currentJob: null,
    resumeActivity: { kind: 'work', allocationKind: 'unallocated', jobId: null },
    resumeJob: null,
  };
  /** What „Heute“ marks on the interrupted visit. */
  const mark = ({ clock }: Phone) => visitState(ownClockAnswer.resumeJob.id, clock.state().shown.state);

  /** Anna took a break on this phone, and the server's next read names no job. */
  async function onBreak(): Promise<Phone> {
    const phone = await signedIn();
    phone.server.reply = () => {
      phone.server.clock = (...asked) => clockOf(...asked, 4, withheld);
      const answer = accepted(4);
      return { ...answer, state: { ...answer.state, segmentId: BREAK_SEGMENT } };
    };
    await phone.clock.act(BREAK);
    await quiet();
    return phone;
  }

  test('keeps the job for the phone alone, through reads and a restart with and without signal', async () => {
    const phone = await onBreak();
    expect(phone.clock.state().shown).toMatchObject({ marker: null, settling: false });
    expect(mark(phone)).toBe('break');
    await phone.clock.refresh();
    await quiet();
    expect(mark(phone)).toBe('break');
    expect(phone.clock.state().shown.state?.resumeActivity?.jobId).toBeNull();

    const offline = await restarted(phone, false);
    expect(mark(offline)).toBe('break');
    const online = app(phone.phone);
    online.server.clock = (...asked) => clockOf(...asked, 4, withheld);
    await online.session.restore();
    await online.client.checkAccess();
    await quiet();
    expect(online.clock.state().shown.marker).toBeNull();
    expect(mark(online)).toBe('break');
  });

  test('keeps the job of a break taken in the browser once the phone read it with its job', async () => {
    const phone = await signedIn();
    const { resumeActivity, resumeJob } = ownClockAnswer;
    for (const change of [{ resumeActivity, resumeJob }, {}]) {
      phone.server.clock = (...asked) => clockOf(...asked, 4, { ...withheld, ...change });
      await phone.clock.refresh();
      await quiet();
      expect(mark(phone)).toBe('break');
    }
    expect(phone.clock.state().shown.state?.resumeActivity?.jobId).toBeNull();
  });

  test('names no job for a break the phone first reads without one, as a correction may have moved the work', async () => {
    const phone = await signedIn();
    phone.server.clock = (...asked) => clockOf(...asked, 4, withheld);
    await phone.clock.refresh();
    await quiet();
    expect(phone.clock.state().shown.state?.status).toBe('on_break');
    expect(mark(phone)).toBeNull();
  });

  test('forgets the job once the break ends, and never sends it', async () => {
    const phone = await onBreak();
    phone.server.reply = () => 'cut';
    await phone.clock.act(createActivitySelection('work'));
    await quiet();
    await phone.clock.act(BREAK);
    await quiet();
    expect(mark(phone)).toBeNull();
    expect(JSON.stringify(phone.server.sent)).not.toContain(ownClockAnswer.resumeJob.id);
  });

  test('is nothing the next person sees', async () => {
    const phone = await onBreak();
    phone.session.signOutHere();
    phone.server.clock = (...asked) => clockOf(...asked, 4, withheld);
    await phone.signIn('ben');
    await quiet();
    expect(phone.clock.state().shown.state?.status).toBe('on_break');
    expect(mark(phone)).toBeNull();
  });
});

describe('a kept clock that has aged', () => {
  const EVENING = new Date('2026-12-23T19:00:00.000Z');
  async function offlineAt(change: object, at = '2026-12-25T06:00:00.000Z'): Promise<Phone> {
    setSystemTime(EVENING);
    const before = app();
    before.server.clock = (...asked) =>
      clockOf(...asked, 3, { confirmedAt: EVENING.toISOString(), ...change });
    await before.signIn('anna');
    await quiet();
    setSystemTime(new Date(at));
    return restarted(before, false);
  }

  test('lets a person clock in without signal, and shows none of the old day’s minutes', async () => {
    const nothing = { status: 'clocked_out', captureModel: 'none', sessionId: null, sessionVersion: null };
    const phone = await offlineAt({ ...nothing, clockInTime: null, currentActivity: null });
    expect(phone.clock.state()).toMatchObject({
      ready: true,
      shown: { state: { todayMinutes: 0, workMinutes: 0 } },
    });
    expect(await phone.clock.act({ kind: 'work', allocationKind: 'unallocated', jobId: null })).toBe(true);
  });

  test('after a restart without signal a later displayed start cannot delay recovery', async () => {
    const clockInTime = '2026-12-23T07:00:00.000Z';
    const corrected = { clockInTime, recoveryMeasuredFrom: ownClockAnswer.clockInTime };
    const phone = await offlineAt(corrected, '2026-12-24T06:00:01.000Z');
    expect(phone.clock.state().shown.state).toMatchObject({ clockInTime, recoveryReason: 'unusually_long' });
    expect(await phone.clock.act(BREAK)).toBe(false);
  });

  test('a stored clock without a separate recorded start measures recovery from its displayed start', async () => {
    const phone = await offlineAt({});
    expect(phone.clock.state().shown.state).not.toHaveProperty('recoveryMeasuredFrom');
    expect(phone.clock.state().shown.state?.recoveryReason).toBe('unusually_long');
    expect(await phone.clock.act(BREAK)).toBe(false);
  });

  test('leaving checks the 24-hour limit even when no screen has refreshed the clock', async () => {
    const { clock } = await signedIn();
    expect(clock.running()).toBe('can_end');
    setSystemTime(new Date('2026-12-24T07:00:00.000Z'));
    expect(clock.running()).toBe('cannot_end');
    expect(await clock.act(null)).toBe(false);
  });

  test('leaving checks the age of the confirmed clock while the shown clock settles', async () => {
    const { clock, server } = await signedIn();
    server.clock = () => 'cut';
    expect(await clock.act(BREAK)).toBe(true);
    await quiet();
    expect(clock.state().shown.settling).toBe(true);
    expect(clock.running()).toBe('can_end');
    setSystemTime(new Date('2026-12-24T07:00:00.000Z'));
    expect(clock.running()).toBe('cannot_end');
  });

  test('takes none either in an app that stood open past those 24 hours', async () => {
    const phone = await signedIn();
    expect(phone.clock.state().ready).toBe(true);
    setSystemTime(new Date('2026-12-24T07:00:00.000Z'));
    expect(await phone.clock.act(BREAK)).toBe(false);
  });

  test('an open sheet offers the recovery within a minute of those 24 hours, and not before', async () => {
    const phone = await signedIn();
    jest.useFakeTimers({ now: CONFIRMED });
    const close = phone.clock.watch();
    const reasonAt = (instant: string) => {
      setSystemTime(new Date(instant));
      jest.advanceTimersByTime(60_000);
      return phone.clock.state().shown.state?.recoveryReason;
    };
    expect(phone.clock.state().shown.state?.todayMinutes).toBe(285);
    expect(reasonAt('2026-12-24T05:00:00.000Z')).toBeNull();
    // Past midnight its closed minutes are none of today's.
    expect(phone.clock.state().shown.state?.todayMinutes).toBe(0);
    expect(reasonAt('2026-12-24T06:01:00.000Z')).toBe('unusually_long');
    close();
    expect(jest.getTimerCount()).toBe(0);
  });

  test('ages in an open app as well, and so does the clock its unsent taps lead to', async () => {
    setSystemTime(new Date('2026-12-23T11:00:00.000Z'));
    const phone = await signedIn();
    const cutOff = () => {
      phone.server.me = cut;
      phone.server.clock = () => 'cut';
      phone.server.reply = () => 'cut';
    };
    const nextMorning = async () => {
      phone.session.setForeground(false);
      setSystemTime(new Date('2026-12-24T05:00:00.000Z'));
      phone.session.setForeground(true);
      await phone.client.checkAccess();
      await quiet();
    };
    cutOff();
    expect(phone.clock.state().shown.state?.todayMinutes).toBe(285);
    await nextMorning();
    expect(phone.clock.state().shown.state?.todayMinutes).toBe(0);

    setSystemTime(new Date('2026-12-23T11:00:00.000Z'));
    const tapped = await signedIn();
    tapped.server.me = cut;
    tapped.server.clock = () => 'cut';
    tapped.server.reply = () => 'cut';
    expect(await tapped.clock.act(null)).toBe(true);
    expect(tapped.clock.state().shown.state?.todayMinutes).toBeGreaterThan(284);
    tapped.session.setForeground(false);
    setSystemTime(new Date('2026-12-24T05:00:00.000Z'));
    tapped.session.setForeground(true);
    await quiet();
    expect(tapped.clock.state().shown).toMatchObject({ marker: 'waiting', state: { todayMinutes: 0 } });
  });
});

describe('a phone that cannot store', () => {
  test('says so instead of dead buttons, and a retry frees them', async () => {
    const phone = app();
    const { phone: disk } = phone.phone.database;
    disk.meddle = (sql) => {
      if (sql.startsWith('SELECT')) throw new Error('database is locked');
    };
    await phone.signIn('anna');
    await quiet();
    // The server's clock may be from before taps that nobody can read now, so it does not show.
    expect(phone.clock.state()).toMatchObject({ ready: false, failed: true, shown: { state: null } });
    disk.meddle = () => undefined;
    await phone.clock.retry();
    await quiet();
    expect(phone.clock.state()).toMatchObject({ ready: true, failed: false });
  });

  test('says so after three seconds when its store never answers, and a late answer frees the buttons', async () => {
    const before = await signedIn();
    const { parts } = before.phone.database;
    const { open } = parts;
    const opens = Promise.withResolvers<void>();
    parts.open = async (...asked) => {
      await opens.promise;
      return open(...asked);
    };
    jest.useFakeTimers({ now: CONFIRMED });
    const after = await restarted(before, true);
    jest.advanceTimersByTime(2999);
    await quiet();
    expect(after.clock.state()).toMatchObject({ ready: false, failed: false });
    jest.advanceTimersByTime(1);
    await quiet();
    expect(after.clock.state()).toMatchObject({ ready: false, failed: true, shown: { state: null } });
    let retried = false;
    void after.clock.retry().then(() => (retried = true));
    await quiet();
    jest.advanceTimersByTime(3000);
    await quiet();
    expect(retried).toBe(true);
    opens.resolve();
    await quiet();
    expect(after.clock.state()).toMatchObject({ ready: true, failed: false });
  });

  test('invites no second tap when the first one is stored and cannot be read again', async () => {
    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    let stored = false;
    phone.phone.database.phone.meddle = (sql) => {
      if (stored && sql.startsWith('SELECT')) throw new Error('database is locked');
      stored ||= sql === 'COMMIT';
    };
    expect(await phone.clock.act(BREAK)).toBe(true);
    expect(phone.clock.state()).toMatchObject({ ready: false, failed: true, shown: { state: null } });
    phone.phone.database.phone.meddle = () => undefined;
    await phone.unsent.refresh();
    expect(phone.clock.state()).toMatchObject({ failed: false, shown: { state: { isOnBreak: true } } });
  });

  test('does not wait for a save without an end, and a late one still counts', async () => {
    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    phone.server.clock = () => 'cut';
    const { change } = phone.store;
    const answers = Promise.withResolvers<void>();
    phone.store.change = async (...asked) => {
      await answers.promise;
      return change(...asked);
    };
    jest.useFakeTimers({ now: CONFIRMED });
    const saved = phone.clock.act(BREAK);
    await quiet();
    jest.advanceTimersByTime(3000);
    expect(await saved).toBe(false);
    expect(phone.clock.state().unsaved).not.toBeNull();
    answers.resolve();
    await quiet();
    expect(phone.clock.state()).toMatchObject({ unsaved: null, ready: true, shown: { marker: 'waiting' } });
    expect(await phone.operationsOf()).toHaveLength(1);
  });

  test('keeps the tap with its time, takes no other before it, and saves the same one again', async () => {
    const phone = await signedIn();
    phone.phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk I/O error');
    };
    expect(await phone.clock.act(BREAK)).toBe(false);
    const { unsaved, ready, shown } = phone.clock.state();
    expect([ready, shown.state?.status]).toEqual([false, 'working']);
    expect(await phone.clock.act(null)).toBe(false);
    phone.phone.database.phone.meddle = () => undefined;
    expect(await phone.clock.saveAgain()).toBe(true);
    await quiet();
    expect(phone.server.sent.map(({ operationId, capturedAt }) => [operationId, capturedAt])).toEqual([
      [unsaved?.operationId ?? '', unsaved?.capturedAt.toISOString() ?? ''],
    ]);
    expect(phone.clock.state().unsaved).toBeNull();
  });
});

describe('a phone whose own clock is wrong', () => {
  const HOUR = 60 * 60_000;
  /** Anna's app once an answer of the server showed that the phone's clock is an hour ahead. */
  async function anHourAhead(): Promise<Phone> {
    const phone = await signedIn();
    phone.server.phoneAhead = HOUR;
    await phone.client.checkAccess();
    await quiet();
    return phone;
  }

  test('with signal it takes no tap the server would refuse, and offers no end before a sign-out', async () => {
    const phone = await anHourAhead();
    expect(phone.clock.state()).toMatchObject({ ready: false, failed: false, wrongClock: 'refused' });
    expect(await phone.clock.act(BREAK)).toBe(false);
    expect(phone.clock.running()).toBe('cannot_end');
    expect(phone.clock.state().unsaved).toBeNull();
    expect(await phone.operationsOf()).toEqual([]);
  });

  test('the return after it was set right frees the buttons with no further tap', async () => {
    const phone = await anHourAhead();
    phone.session.setForeground(false);
    phone.server.phoneAhead = 0;
    // The first answer is enough: the buttons do not wait for the clock's.
    phone.server.clock = () => new Promise(() => undefined);
    expect(phone.clock.state().ready).toBe(false);
    // What the app does on its return (useSessionLifecycle).
    phone.session.setForeground(true);
    await phone.client.checkAccess();
    await quiet();
    expect(phone.clock.state()).toMatchObject({ ready: true, wrongClock: null });
    expect(await phone.clock.act(BREAK)).toBe(true);
  });

  test('any answer of the server frees the buttons, not only the ones the clock asked for', async () => {
    const phone = await anHourAhead();
    phone.server.phoneAhead = 0;
    const binding = phone.session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    await readOwnClock(phone.client.request, binding);
    expect(phone.clock.state().ready).toBe(true);
  });

  test('without signal the buttons stay live, because nobody can tell the phone that it was set right', async () => {
    const phone = await anHourAhead();
    phone.server.me = cut;
    phone.server.clock = () => 'cut';
    phone.server.reply = () => 'cut';
    await phone.client.checkAccess();
    await quiet();
    expect(phone.clock.state()).toMatchObject({ ready: true, wrongClock: 'unproven' });
    expect(phone.clock.running()).toBe('can_end');
    expect(await phone.clock.act(BREAK)).toBe(true);
  });

  test('a tap that is not saved yet waits for the right clock too', async () => {
    const phone = await signedIn();
    phone.phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk I/O error');
    };
    await phone.clock.act(BREAK);
    phone.phone.database.phone.meddle = () => undefined;
    phone.server.phoneAhead = HOUR;
    await phone.client.checkAccess();
    expect(await phone.clock.saveAgain()).toBe(false);
    expect(phone.clock.state().unsaved).not.toBeNull();
    phone.server.phoneAhead = 0;
    await phone.client.checkAccess();
    expect(await phone.clock.saveAgain()).toBe(true);
  });
});

describe('a stopped chain', () => {
  test('leaves the server’s clock shown, and a tap waits behind it in the list', async () => {
    const phone = await signedIn();
    phone.server.reply = () => ({ outcome: 'rejected', code: 'closed_period' });
    await phone.clock.act(BREAK);
    await quiet();
    expect(phone.clock.state().shown.state?.status).toBe('working');
    expect(await phone.clock.act(null)).toBe(true);
    expect(phone.clock.state().shown.device?.events.map(({ status }) => status)).toEqual(['failed', 'held']);
    expect(phone.server.sent).toHaveLength(1);
    // It runs on, and an end would only wait behind the stopped time.
    expect(phone.clock.running()).toBe('cannot_end');
  });
});

describe('whose clock it is', () => {
  test('the phone keeps one clock: a change of organization, or a wipe that failed, leaves no other', async () => {
    const phone = await signedIn();
    const owners = () =>
      phone.phone.database.phone.file?.sqlite
        .query('SELECT user_id, organization_id FROM time_clocks')
        .values();
    expect(owners()).toEqual([[ANNA, ORGANIZATION]]);
    expect(await phone.client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
    await quiet();
    expect(owners()).toEqual([[ANNA, OTHER_ORGANIZATION]]);

    phone.phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('DELETE')) throw new Error('disk I/O error');
    };
    phone.session.signOutHere();
    await quiet();
    expect(owners()).toHaveLength(1);
    // It holds up nobody else, and the next read repeats it.
    await phone.signIn('ben');
    await quiet();
    expect(phone.clock.state()).toMatchObject({ ready: true, failed: false });
    phone.phone.database.phone.meddle = () => undefined;
    await phone.unsent.refresh();
    expect(owners()).toEqual([[BEN, ORGANIZATION]]);
  });

  test('the kept clock names no job, customer or project', async () => {
    const phone = await signedIn();
    const [row] =
      phone.phone.database.phone.file?.sqlite.query('SELECT record FROM time_clocks').values() ?? [];
    const record = String(row?.[0]);
    expect(record).not.toContain('recoveryMeasuredFrom');
    expect(record).toContain(ownClockAnswer.resumeJob.id);
    expect(record).not.toContain(ownClockAnswer.resumeJob.title);
  });

  test('a tap that was not saved outlives a session that ends by itself, and only its person sees it', async () => {
    const phone = await signedIn();
    phone.phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk I/O error');
    };
    await phone.clock.act(BREAK);
    const tap = phone.clock.state().unsaved;
    expect(tap).not.toBeNull();
    const binding = phone.session.binding();
    if (binding) phone.session.end(binding, 'expired');
    expect(phone.clock.state().unsaved).toBeNull();
    await phone.signIn('ben');
    await quiet();
    expect(phone.clock.state()).toMatchObject({ unsaved: null, ready: true });
    phone.session.signOutHere();
    await phone.signIn('anna');
    await quiet();
    expect(phone.clock.state().unsaved).toBe(tap);
  });

  test('a tap that fails while the session ends is not the next person’s either', async () => {
    const phone = await signedIn();
    phone.phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk I/O error');
    };
    const saved = phone.clock.act(BREAK);
    const binding = phone.session.binding();
    if (binding) phone.session.end(binding, 'expired');
    await phone.signIn('ben');
    expect(await saved).toBe(false);
    await quiet();
    expect(phone.clock.state()).toMatchObject({ unsaved: null, ready: true });
  });

  test('the sign-out takes the kept clock along, and the next person never sees it', async () => {
    const phone = await signedIn();
    const clocks = () => phone.phone.database.phone.file?.sqlite.query('SELECT * FROM time_clocks').all();
    expect(clocks()).toHaveLength(1);
    phone.server.clock = () => 'cut';
    phone.session.signOutHere();
    expect(phone.clock.state()).toMatchObject({ ready: false, failed: false, shown: { state: null } });
    await quiet();
    expect(clocks()).toEqual([]);
    const shown = watched(phone);
    await phone.signIn('ben');
    await quiet();
    expect(shown.filter((now) => !now.startsWith('nothing'))).toEqual([]);
  });

  test('a clock that waits for the server’s answer is gone with its person', async () => {
    const phone = await signedIn();
    phone.server.clock = () => 'cut';
    await phone.clock.act(BREAK);
    await quiet();
    expect(phone.clock.state().shown).toMatchObject({ settling: true, state: { status: 'on_break' } });
    phone.session.signOutHere();
    expect(phone.clock.state().shown.state).toBeNull();
  });

  test('a clock with unsent time stays for its person, and goes on from there', async () => {
    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    await phone.clock.act(BREAK);
    await quiet();
    phone.server.clock = () => 'cut';
    phone.session.signOutHere();
    const bens = watched(phone);
    await phone.signIn('ben');
    await quiet();
    expect(bens.filter((now) => !now.startsWith('nothing'))).toEqual([]);
    phone.session.signOutHere();
    await phone.signIn('anna');
    await quiet();
    expect(phone.clock.state().shown.state?.status).toBe('on_break');
  });
});

test('a tap stored late counts as saved, also when saving it again fails', async () => {
  for (const retried of ['before the store took it', 'after the store took it']) {
    setSystemTime(CONFIRMED);
    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    const { change, read } = phone.store;
    const saves = Promise.withResolvers<void>();
    const reads = Promise.withResolvers<void>();
    phone.store.change = async (...asked) => {
      await saves.promise;
      return change(...asked);
    };
    jest.useFakeTimers({ now: CONFIRMED });
    const first = phone.clock.act(BREAK);
    await quiet();
    jest.advanceTimersByTime(3000);
    expect(await first).toBe(false);
    phone.store.read = async (...asked) => {
      await reads.promise;
      return read(...asked);
    };
    const locked = Promise.withResolvers<void>();
    phone.store.change = async () => {
      await locked.promise;
      throw new Error('database is locked');
    };
    const early = retried.startsWith('before') ? phone.clock.saveAgain() : null;
    saves.resolve();
    await quiet();
    const again = early ?? phone.clock.saveAgain();
    locked.resolve();
    await quiet();
    reads.resolve();
    expect([retried, await again]).toEqual([retried, true]);
    await quiet();
    expect(phone.clock.state().unsaved, retried).toBeNull();
    expect(await phone.operationsOf(), retried).toHaveLength(1);
    jest.useRealTimers();
  }
});

test('a refusal while the sheet is open blocks even its last start, switch and end handlers', async () => {
  for (const running of [false, true]) {
    const phone = app();
    if (!running) phone.server.clock = (...asked) => clockOf(...asked, 3, CLOCKED_OUT);
    await phone.signIn('anna');
    await quiet();
    expect(phone.clock.state().ready).toBe(true);
    expect(phone.clock.state().shown.state?.isClockedIn).toBe(running);
    phone.server.clock = tooOld;
    await phone.clock.refresh();
    await quiet();
    expect(phone.session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
    const reads = phone.server.clocksRead;
    await phone.clock.refresh();
    expect(phone.server.clocksRead).toBe(reads);
    expect(
      await phone.clock.act(running ? BREAK : { kind: 'work', allocationKind: 'unallocated', jobId: null }),
    ).toBe(false);
    if (running) expect(await phone.clock.act(null)).toBe(false);
    expect(await phone.operationsOf()).toEqual([]);
    expect(phone.server.sent).toEqual([]);
  }
});

test('an app that is too old takes no tap, but still saves the one its store refused', async () => {
  const phone = await signedIn();
  phone.phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('INSERT INTO time_events')) throw new Error('database or disk is full');
  };
  expect(await phone.clock.act(BREAK)).toBe(false);
  phone.phone.database.phone.meddle = () => undefined;
  phone.server.me = tooOld;
  await phone.client.checkAccess();
  await quiet();
  expect(phone.clock.running()).toBe('cannot_end');
  expect(await phone.clock.saveAgain()).toBe(true);
  await quiet();
  expect(phone.clock.state()).toMatchObject({ ready: false, unsaved: null });
  expect(await phone.clock.act(null)).toBe(false);
  expect(await phone.operationsOf()).toHaveLength(1);
  expect(phone.server.sent).toEqual([]);
});

describe('the way to the browser while the app is too old', () => {
  /** Anna's app, blocked after `before` has left something on it. */
  async function blocked(before: (phone: Phone) => Promise<unknown> = async () => undefined): Promise<Phone> {
    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    await before(phone);
    phone.server.me = tooOld;
    await phone.client.checkAccess();
    await quiet();
    expect(phone.session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
    return phone;
  }
  const untaken = async (phone: Phone): Promise<void> => {
    phone.phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk I/O error');
    };
    expect(await phone.clock.act(BREAK)).toBe(false);
  };
  const changes = async (phone: Phone): Promise<void> => {
    expect(await phone.client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
    await quiet();
  };

  test('is open where nothing of this person waits, also beside another person’s time', async () => {
    expect((await blocked()).clock.state().nothingWaits).toBe(true);
    const shared = await signedIn();
    shared.server.reply = () => 'cut';
    expect(await shared.clock.act(BREAK)).toBe(true);
    shared.session.signOutHere();
    await shared.signIn('ben');
    shared.server.me = tooOld;
    await shared.client.checkAccess();
    await quiet();
    expect(shared.clock.state().nothingWaits).toBe(true);
  });

  test('is closed beside their unsent time and an unsaved tap, also of their other organization', async () => {
    const left: [string, (phone: Phone) => Promise<unknown>][] = [
      ['unsent', (phone) => phone.clock.act(BREAK)],
      ['unsaved', untaken],
      ['unsent elsewhere', (phone) => phone.clock.act(BREAK).then(() => changes(phone))],
      ['unsaved elsewhere', (phone) => untaken(phone).then(() => changes(phone))],
    ];
    for (const [what, before] of left)
      expect([what, (await blocked(before)).clock.state().nothingWaits]).toEqual([what, false]);
  });

  test('is closed for the same person after a new sign-in, whose organization the server no longer names', async () => {
    const phone = await blocked((before) => before.clock.act(BREAK));
    phone.session.signOutHere();
    await phone.signIn('anna');
    await quiet();
    expect(phone.session.binding()?.organizationId).toBeNull();
    expect(phone.clock.state().nothingWaits).toBe(false);
  });

  test('an unsaved tap can still be saved after a new sign-in, whose organization the server no longer names', async () => {
    const phone = await blocked(untaken);
    const tap = phone.clock.state().unsaved;
    expect(tap).not.toBeNull();
    const binding = phone.session.binding();
    if (binding) phone.session.end(binding, 'expired');
    await phone.signIn('ben');
    await quiet();
    expect(phone.session.binding()?.organizationId).toBeNull();
    expect(phone.clock.state().unsaved).toBeNull();
    phone.session.signOutHere();
    await phone.signIn('anna');
    await quiet();
    expect(phone.session.binding()?.organizationId).toBeNull();
    expect(phone.clock.state()).toMatchObject({ unsaved: tap, nothingWaits: false });
    phone.phone.database.phone.meddle = () => undefined;
    expect(await phone.clock.saveAgain()).toBe(true);
    expect(await phone.operationsOf()).toEqual([String(tap?.operationId)]);
    expect(phone.clock.state()).toMatchObject({ unsaved: null, nothingWaits: false });
  });

  test('is closed until the phone’s store has answered, and while it takes a tap', async () => {
    const kept = await signedIn();
    const after = app(kept.phone);
    after.phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('SELECT')) throw new Error('database is locked');
    };
    after.server.me = tooOld;
    await after.session.restore();
    await after.client.checkAccess();
    await quiet();
    expect(after.clock.state().nothingWaits).toBe(false);
    after.phone.database.phone.meddle = () => undefined;
    await after.clock.retry();
    await quiet();
    expect(after.clock.state().nothingWaits).toBe(true);

    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    const saving = phone.clock.act(BREAK);
    expect(phone.clock.state().nothingWaits).toBe(false);
    await saving;
    expect(phone.clock.state().nothingWaits).toBe(false);
  });

  test('is closed after a late save until the store was read again', async () => {
    const phone = await signedIn();
    phone.server.reply = () => 'cut';
    const { change, read } = phone.store;
    const saves = Promise.withResolvers<void>();
    const reads = Promise.withResolvers<void>();
    phone.store.change = async (...asked) => {
      await saves.promise;
      return change(...asked);
    };
    jest.useFakeTimers({ now: CONFIRMED });
    const saved = phone.clock.act(BREAK);
    await quiet();
    jest.advanceTimersByTime(3000);
    expect(await saved).toBe(false);
    phone.server.me = tooOld;
    await phone.client.checkAccess();
    await quiet();
    phone.store.read = async (...asked) => {
      await reads.promise;
      return read(...asked);
    };
    const open: boolean[] = [];
    phone.clock.subscribe(() => open.push(phone.clock.state().nothingWaits));
    saves.resolve();
    await quiet();
    expect(phone.clock.state().nothingWaits).toBe(false);
    reads.resolve();
    await quiet();
    expect(await phone.operationsOf()).toHaveLength(1);
    expect(phone.clock.state()).toMatchObject({ unsaved: null, nothingWaits: false });
    expect(open).not.toContain(true);
  });
});
