import { describe, expect, jest, test } from 'bun:test';
import { FORBIDDEN } from '@werkflow/contracts/outcomes';
import { OTHER_ORGANIZATION } from '../session/fixtures';
import { createSessionStore } from '../session/session-store';
import { DAMAGES, failureOf } from '../store/fixtures';
import { accepted, app, ben, BREAK, quiet, type Reply } from './fixtures';
import { createLeaving, type LeavingChoice, type LeavingQuestion } from './leaving';

/** Anna with one unsent event, and a person who answers each question by `choices` in turn. */
async function leavingPhone(...choices: (LeavingChoice | (() => LeavingChoice | Promise<LeavingChoice>))[]) {
  const phone = app();
  phone.server.reply = () => 'cut';
  await phone.signIn('anna');
  await phone.outbox.save(phone.press('switch', BREAK));
  await quiet();
  const questions: LeavingQuestion[] = [];
  const ask = async (question: LeavingQuestion): Promise<LeavingChoice> => {
    questions.push(question);
    const choice = choices.shift();
    if (!choice) throw new Error('One question too many.');
    return typeof choice === 'string' ? choice : choice();
  };
  const leaves = () => phone.leaving({ scope: 'person', ask, leave: phone.session.signOutHere });
  const signedIn = () => phone.session.state().status === 'signedIn';
  return { ...phone, questions, ask, leaves, signedIn };
}

const here = (count: number) => ({ here: count, elsewhere: 0 });

describe('the sign-out', () => {
  test('asks nothing when nothing waits', async () => {
    const { server, signIn, session, leaving } = app();
    await signIn('anna');
    const asked = () => Promise.reject(new Error('Nothing to ask.'));
    expect(await leaving({ scope: 'person', ask: asked, leave: session.signOutHere })).toBe(true);
    expect(session.state().status).toBe('signedOut');
    expect(server.sent).toEqual([]);
  });

  test('„Abbrechen“ stays signed in and keeps the event', async () => {
    const { leaves, signedIn, questions, operationsOf } = await leavingPhone('stay');
    expect(await leaves()).toBe(false);
    expect(signedIn()).toBe(true);
    expect(questions).toEqual([{ counts: here(1), stopped: false, tried: false }]);
    expect(await operationsOf()).toHaveLength(1);
  });

  test('„Trotzdem abmelden“ keeps the event for its person, who sends it after the next sign-in', async () => {
    const { leaves, signedIn, server, signIn, operationsOf } = await leavingPhone('leave');
    const kept = await operationsOf();
    expect(kept).toHaveLength(1);
    expect(await leaves()).toBe(true);
    expect(signedIn()).toBe(false);
    await quiet();
    expect(await operationsOf()).toEqual(kept);
    server.reply = () => accepted(4);
    server.sent.length = 0;
    await signIn('anna');
    await quiet();
    expect(server.sent.map(({ operationId }) => operationId)).toEqual(kept);
    expect(await operationsOf()).toEqual([]);
  });

  test('„Jetzt senden“ sends and signs out, or asks again with what stayed', async () => {
    const { leaves, signedIn, server, questions, operationsOf } = await leavingPhone('send', () => {
      server.reply = () => accepted(4);
      return 'send';
    });
    expect(await leaves()).toBe(true);
    expect(signedIn()).toBe(false);
    expect(questions.map(({ tried }) => tried)).toEqual([false, true]);
    expect(await operationsOf()).toEqual([]);
  });

  test('the question opens while a send hangs', async () => {
    const { leaves, server, signedIn } = await leavingPhone('stay');
    server.reply = () => new Promise<Reply>(() => undefined);
    expect(await leaves()).toBe(false);
    expect(signedIn()).toBe(true);
  });

  test('says when a send cannot help: the server refused the event, or this version cannot read a record', async () => {
    const refused = await leavingPhone('stay');
    refused.server.reply = () => ({ outcome: 'rejected', code: 'invalid_transition' });
    await refused.outbox.send();
    await refused.leaves();
    expect(refused.questions).toEqual([{ counts: here(1), stopped: true, tried: false }]);

    // Behind the clock's record alone nothing is sent either.
    for (const table of ['time_events', 'time_clocks']) {
      const newer = await leavingPhone('stay');
      newer.phone.database.phone.file?.sqlite.run(
        `UPDATE ${table} SET record = json_set(record, '$.version', 2)`,
      );
      await newer.leaves();
      expect(newer.questions, table).toEqual([{ counts: here(1), stopped: true, tried: false }]);
    }
  });

  test('names what waits in the person’s other organization', async () => {
    const { leaves, client, questions } = await leavingPhone('stay');
    expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
    await leaves();
    expect(questions).toEqual([{ counts: { here: 0, elsewhere: 1 }, stopped: false, tried: false }]);
  });

  test('a store that does not answer is asked about, never taken for an empty one', async () => {
    const { leaves, phone, signedIn, questions } = await leavingPhone('stay');
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('COUNT(*)')) throw new Error('database is locked');
    };
    expect(await leaves()).toBe(false);
    expect(signedIn()).toBe(true);
    expect(questions).toEqual([{ counts: null, stopped: false, tried: false }]);
  });

  test('a store that never answers holds nobody: the question opens after three seconds', async () => {
    const { session, store, ask, questions, signedIn } = await leavingPhone('leave');
    const silent = { ...store, count: () => new Promise<never>(() => undefined) };
    const leaving = createLeaving({ session, store: silent, send: async () => undefined });
    jest.useFakeTimers();
    try {
      const left = leaving({ scope: 'person', ask, leave: session.signOutHere });
      jest.advanceTimersByTime(2999);
      expect(questions).toEqual([]);
      jest.advanceTimersByTime(1);
      expect(await left).toBe(true);
    } finally {
      jest.useRealTimers();
    }
    expect(questions).toEqual([{ counts: null, stopped: false, tried: false }]);
    expect(signedIn()).toBe(false);
  });

  test('„Jetzt senden“ into a dead network asks again after fifteen seconds, and „Abbrechen“ still works', async () => {
    const { session, store, ask, questions, signedIn } = await leavingPhone('send', 'stay');
    const leaving = createLeaving({ session, store, send: () => new Promise(() => undefined) });
    jest.useFakeTimers();
    try {
      const left = leaving({ scope: 'person', ask, leave: session.signOutHere });
      while (questions.length === 0) await Promise.resolve();
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
      jest.advanceTimersByTime(15_000);
      expect(await left).toBe(false);
    } finally {
      jest.useRealTimers();
    }
    expect(questions.map(({ tried }) => tried)).toEqual([false, true]);
    expect(signedIn()).toBe(true);
  });

  test('an answer given after the session ended does not end the next person’s', async () => {
    const { leaves, session, signIn, signedIn, operationsOf } = await leavingPhone(
      async (): Promise<LeavingChoice> => {
        session.signOutHere();
        await quiet();
        await signIn('ben');
        return 'leave';
      },
    );
    expect(await leaves()).toBe(false);
    expect(signedIn()).toBe(true);
    expect(await operationsOf()).toHaveLength(1);
  });

  test('the server may name the organization behind the question, and the answer still counts', async () => {
    const { phone } = await leavingPhone();
    const { session, server, client, leaving } = app(phone);
    server.reply = () => 'cut';
    session.signOutHere();
    await quiet();
    await session.signIn('anna@example.test', 'x');
    const ask = async (): Promise<LeavingChoice> => {
      await client.checkAccess();
      return 'leave';
    };
    expect(await leaving({ scope: 'person', ask, leave: session.signOutHere })).toBe(true);
    expect(session.state().status).toBe('signedOut');
  });

  test('two taps are one question', async () => {
    const { leaves, questions } = await leavingPhone('stay');
    expect(await Promise.all([leaves(), leaves()])).toEqual([false, false]);
    expect(questions).toHaveLength(1);
  });
});

describe('the change of organization', () => {
  test('asks about the organization the person is in, and about no other', async () => {
    const { leaving, ask, client, questions } = await leavingPhone('leave');
    const change = () => leaving({ scope: 'organization', ask, leave: () => undefined });
    expect(await change()).toBe(true);
    expect(questions).toEqual([{ counts: here(1), stopped: false, tried: false }]);
    await client.chooseOrganization(OTHER_ORGANIZATION);
    expect(await change()).toBe(true);
    expect(questions).toHaveLength(1);
  });
});

describe('a damaged store, in which unsent time may lie', () => {
  /** Anna with one unsent event in a store that a damaged page has spoiled. */
  async function damagedPhone(...choices: LeavingChoice[]) {
    const running = await leavingPhone(...choices);
    const { phone } = running.phone.database;
    if (phone.file) phone.file.damage = DAMAGES[0];
    const before = { key: phone.key, file: phone.file };
    /** It is still there with its key, and once the page is read again the event is too. */
    const expectKept = async () => {
      expect(phone.key).toBe(before.key);
      expect(phone.file).toBe(before.file);
      if (phone.file) delete phone.file.damage;
      expect(await app(running.phone).operationsOf()).toHaveLength(1);
    };
    return { ...running, expectKept };
  }
  const unreadable = { counts: 'unreadable', stopped: false, tried: false } as const;
  const signedOut = { status: 'signedOut', wipeFailed: false };

  test('a sign-out by a tap asks first, and leaves it where it is', async () => {
    const { leaves, signedIn, session, questions, expectKept } = await damagedPhone('stay', 'leave');
    expect(await leaves()).toBe(false);
    expect(signedIn()).toBe(true);
    expect(await leaves()).toBe(true);
    await quiet();
    expect(session.state()).toMatchObject(signedOut);
    expect(questions).toEqual([unreadable, unreadable]);
    await expectKept();
  });

  test('a session the server ends leaves it where it is', async () => {
    const { client, server, session, expectKept } = await damagedPhone();
    server.me = () => Response.json(FORBIDDEN, { status: 403 });
    await client.checkAccess();
    await quiet();
    expect(session.state()).toMatchObject({ ...signedOut, reason: 'forbidden' });
    await expectKept();
  });

  test('a start without a session leaves it where it is', async () => {
    const { phone, expectKept } = await damagedPhone();
    await createSessionStore(phone.vault).clear();
    const { session } = app(phone);
    await session.restore();
    expect(session.state()).toMatchObject(signedOut);
    await expectKept();
  });

  test('the next person who signs in sees nothing of it, and only their tap deletes it', async () => {
    const { phone, session, signIn, expectKept } = await damagedPhone();
    session.signOutHere();
    await quiet();
    await signIn('ben');
    const { store, device } = app(phone);
    expect(await failureOf(store.read(ben))).toMatchObject({ reason: 'unreadable' });
    await expectKept();
    if (phone.database.phone.file) phone.database.phone.file.damage = DAMAGES[0];
    await device.replace();
    expect(await store.holdsAny()).toBe(false);
  });

  test('a change of organization leaves it too, and asks nothing', async () => {
    const { leaving, ask, questions, expectKept } = await damagedPhone();
    expect(await leaving({ scope: 'organization', ask, leave: () => undefined })).toBe(true);
    expect(questions).toEqual([]);
    await expectKept();
  });
});
