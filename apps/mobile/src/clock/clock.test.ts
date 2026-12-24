import { afterEach, describe, expect, jest, test } from 'bun:test';
import { accepted, app, BREAK, clockOf, newPhone, quiet, tooOld } from '../outbox/fixtures';
import { readOwnClock } from './own-clock';

afterEach(() => void jest.useRealTimers());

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

describe('a phone that cannot store', () => {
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
    // The question about the stopped time comes anyway, and an end would only wait behind it.
    expect(phone.clock.running()).toBeNull();
  });
});

describe('whose clock it is', () => {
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
