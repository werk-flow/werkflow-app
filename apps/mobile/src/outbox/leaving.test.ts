import { describe, expect, jest, test } from 'bun:test';
import { FORBIDDEN } from '@werkflow/contracts/outcomes';
import { ORGANIZATION, OTHER_ORGANIZATION } from '../session/fixtures';
import { createSessionStore } from '../session/session-store';
import { DAMAGES, failureOf } from '../store/fixtures';
import { accepted, app, ben, BREAK, clockOf, quiet, type Reply } from './fixtures';
import {
  createLeaving,
  type LeavingQuestion,
  type LeavingQuestions,
  type RunningQuestion,
  type UnsavedQuestion,
} from './leaving';

type LeavingChoice = Awaited<ReturnType<LeavingQuestions['ask']>>;
type RunningChoice = Awaited<ReturnType<LeavingQuestions['askRunning']>>;
type UnsavedChoice = Awaited<ReturnType<LeavingQuestions['askUnsaved']>>;

/** For the questions about unsent time: the person lets their clock run on. */
const askRunning = async (): Promise<RunningChoice> => 'leave';
const nothingToAsk = () => Promise.reject(new Error('Nothing to ask.'));
const askUnsaved = nothingToAsk;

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
  const leaves = () =>
    phone.leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: phone.session.signOutHere });
  const signedIn = () => phone.session.state().status === 'signedIn';
  return { ...phone, questions, ask, leaves, signedIn };
}

const CLOCKED_OUT = {
  status: 'clocked_out',
  captureModel: 'none',
  sessionId: null,
  sessionVersion: null,
  currentSegmentId: null,
  currentActivity: null,
  currentJob: null,
};
const here = (count: number) => ({ here: count, elsewhere: 0 });

describe('the sign-out', () => {
  test('asks nothing when nothing waits', async () => {
    const { server, signIn, session, leaving } = app();
    server.clock = (...asked) => clockOf(...asked, 3, CLOCKED_OUT);
    await signIn('anna');
    await quiet();
    const left = leaving({
      scope: 'person',
      ask: nothingToAsk,
      askUnsaved,
      askRunning: nothingToAsk,
      leave: session.signOutHere,
    });
    expect(await left).toBe(true);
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
    const { session, store, client, clock, ask, questions, signedIn } = await leavingPhone('leave');
    const silent = { ...store, count: () => new Promise<never>(() => undefined) };
    const { checkAccess } = client;
    const send = async () => undefined;
    const leaving = createLeaving({ session, store: silent, checkAccess, send, clock });
    jest.useFakeTimers();
    try {
      const left = leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: session.signOutHere });
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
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
    const { session, store, client, clock, ask, questions, signedIn } = await leavingPhone('send', 'stay');
    const { checkAccess } = client;
    const send = () => new Promise<never>(() => undefined);
    const leaving = createLeaving({ session, store, checkAccess, send, clock });
    jest.useFakeTimers();
    try {
      const left = leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: session.signOutHere });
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
    expect(await leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: session.signOutHere })).toBe(
      true,
    );
    expect(session.state().status).toBe('signedOut');
  });

  test('two taps are one question', async () => {
    const { leaves, questions } = await leavingPhone('stay');
    expect(await Promise.all([leaves(), leaves()])).toEqual([false, false]);
    expect(questions).toHaveLength(1);
  });

  test('a question that comes up while the app is in the background waits for the return', async () => {
    const { session, leaving, questions, signedIn } = await leavingPhone();
    // As React Native's dialog on Android: one opened in the background never shows and never answers.
    const ask = (question: LeavingQuestion): Promise<LeavingChoice> => {
      if (session.visit() === null) return new Promise(() => undefined);
      questions.push(question);
      if (questions.length > 1) return Promise.resolve('leave');
      session.setForeground(false);
      return Promise.resolve('send');
    };
    let left: boolean | undefined;
    void leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: session.signOutHere }).then(
      (answer) => (left = answer),
    );
    await quiet();
    expect([left, questions.length, signedIn()]).toEqual([undefined, 1, true]);
    session.setForeground(true);
    await quiet();
    expect([left, questions.length, signedIn()]).toEqual([true, 2, false]);
  });

  test.each(['ben', 'anna'] as const)(
    'a sign-in by %s during „Jetzt senden“ is not the one that was to end',
    async (next) => {
      const { session, store, server, client, clock, ask, signIn, signedIn } = await leavingPhone('send');
      const sent = Promise.withResolvers<void>();
      let sends = 0;
      const leaving = createLeaving({
        session,
        store,
        checkAccess: client.checkAccess,
        send: () => ((sends += 1), sent.promise),
        clock,
      });
      const left = leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: session.signOutHere });
      await quiet();
      // One behind the question, one for the answer.
      expect(sends).toBe(2);
      session.signOutHere();
      server.reply = () => accepted(4);
      await signIn(next);
      await quiet();
      sent.resolve();
      expect(await left).toBe(false);
      expect(signedIn()).toBe(true);
    },
  );

  test('without an answer about the organization all of the person’s time waits here, and „Jetzt senden“ asks again', async () => {
    const { leaves, session, server, client, questions, signedIn } = await leavingPhone('send', () => {
      server.me = answers;
      server.reply = () => accepted(4);
      return 'send';
    });
    const answers = server.me;
    session.signOutHere();
    await quiet();
    server.me = () => {
      throw new Error('no connection');
    };
    await session.signIn('anna@example.test', 'x');
    await client.checkAccess();
    expect(session.binding()?.organizationId).toBeNull();
    expect(await leaves()).toBe(true);
    expect(questions).toEqual([
      { counts: here(1), stopped: false, tried: false },
      { counts: here(1), stopped: false, tried: true },
    ]);
    expect(server.sent.at(-1)?.organization).toBe(ORGANIZATION);
    expect(signedIn()).toBe(false);
  });

  test('a build without SQLCipher could not check, and says so', async () => {
    const { phone, ask, questions } = await leavingPhone('stay');
    phone.database.phone.cipher = false;
    const { session, leaving } = app(phone);
    await session.restore();
    expect(await leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: session.signOutHere })).toBe(
      false,
    );
    expect(questions).toEqual([{ counts: null, stopped: false, tried: false }]);
  });
});

describe('the newest tap wins while „Jetzt senden“ still waits', () => {
  /** Anna on her way to the other organization, with a send that the server answers only after `accept`. */
  async function changing() {
    const running = await leavingPhone('send');
    const { server, leaving, ask } = running;
    const reply = Promise.withResolvers<Reply>();
    server.reply = () => reply.promise;
    const changeTo = (to: string) =>
      leaving({ scope: 'organization', to, ask, askUnsaved, leave: () => undefined });
    const changed = changeTo(OTHER_ORGANIZATION);
    await quiet();
    expect(running.questions).toHaveLength(1);
    return { ...running, changeTo, changed, accept: () => reply.resolve(accepted(4)) };
  }

  test('a sign-out is no change of organization: it signs out', async () => {
    const { changed, leaving, session, signedIn, accept } = await changing();
    const asked: LeavingQuestion[] = [];
    const ask = async (question: LeavingQuestion): Promise<LeavingChoice> => {
      asked.push(question);
      accept();
      return 'send';
    };
    const left = leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: session.signOutHere });
    expect(await Promise.all([changed, left])).toEqual([false, true]);
    expect(asked).toHaveLength(1);
    expect(signedIn()).toBe(false);
  });

  test('a tap on the organization the person is in takes the change back', async () => {
    const { changeTo, changed, questions, accept } = await changing();
    expect(await changeTo(ORGANIZATION)).toBe(true);
    accept();
    expect(await changed).toBe(false);
    expect(questions).toHaveLength(1);
  });
});

describe('the running clock at the sign-out', () => {
  /** Anna with signal and a running clock, who answers the clock's questions by `choices` in turn. */
  async function clockedIn(...choices: (RunningChoice | (() => RunningChoice | Promise<RunningChoice>))[]) {
    const phone = app();
    await phone.signIn('anna');
    await quiet();
    phone.server.reply = () => {
      phone.server.clock = (...asked) => clockOf(...asked, 4, CLOCKED_OUT);
      return accepted(4);
    };
    const running: RunningQuestion[] = [];
    const unsentTime: LeavingQuestion[] = [];
    const leaves = () =>
      phone.leaving({
        scope: 'person',
        ask: async (question) => {
          unsentTime.push(question);
          return 'leave';
        },
        askUnsaved,
        askRunning: async (question) => {
          running.push(question);
          const choice = choices.shift();
          if (!choice) throw new Error('One question too many.');
          return typeof choice === 'string' ? choice : choice();
        },
        leave: phone.session.signOutHere,
      });
    return { ...phone, running, unsentTime, leaves, status: () => phone.session.state().status };
  }
  const first = { canEnd: true, failed: false };

  test('„Erfassung beenden“ ends it at the server, then signs out', async () => {
    const { leaves, server, running, unsentTime, status } = await clockedIn('end');
    expect(await leaves()).toBe(true);
    expect(server.sent.map(({ payload }) => payload.action)).toEqual(['end']);
    expect([running, unsentTime, status()]).toEqual([[first], [], 'signedOut']);
  });

  test('the app never ends it by itself: it runs on after „Trotzdem abmelden“, and „Abbrechen“ stays', async () => {
    const left = await clockedIn('leave');
    expect(await left.leaves()).toBe(true);
    expect([left.server.sent, left.status()]).toEqual([[], 'signedOut']);
    const stayed = await clockedIn('stay');
    expect(await stayed.leaves()).toBe(false);
    expect([stayed.server.sent, stayed.status()]).toEqual([[], 'signedIn']);
  });

  test('an end without signal is kept, and the next question names it', async () => {
    const { leaves, server, unsentTime, operationsOf } = await clockedIn('end');
    server.reply = () => 'cut';
    expect(await leaves()).toBe(true);
    expect(unsentTime).toEqual([{ counts: here(1), stopped: false, tried: false }]);
    expect(await operationsOf()).toHaveLength(1);
  });

  test('an end the phone could not save is asked about again and keeps its time', async () => {
    const { leaves, phone, clock, server, running } = await clockedIn(
      () => {
        phone.database.phone.meddle = (sql) => {
          if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
        };
        return 'end';
      },
      () => {
        phone.database.phone.meddle = () => undefined;
        pressedAt = clock.state().unsaved?.capturedAt.toISOString();
        return 'end';
      },
    );
    let pressedAt: string | undefined;
    expect(await leaves()).toBe(true);
    expect(running).toEqual([first, { canEnd: true, failed: true }]);
    expect(pressedAt).toBeDefined();
    expect(server.sent.map(({ capturedAt }) => capturedAt)).toEqual([String(pressedAt)]);
  });

  test('the question about it waits for the return to the app', async () => {
    const { leaves, session, running } = await clockedIn('stay');
    session.setForeground(false);
    const left = leaves();
    await quiet();
    expect(running).toEqual([]);
    session.setForeground(true);
    expect(await left).toBe(false);
    expect(running).toEqual([first]);
  });

  test('a session the phone cannot end offers no end', async () => {
    const { leaves, server, client, clock, running } = await clockedIn('leave');
    server.clock = (...asked) => clockOf(...asked, 3, { recoveryReason: 'stale_session' });
    await client.checkAccess();
    await clock.refresh();
    expect(await leaves()).toBe(true);
    expect(running).toEqual([{ canEnd: false, failed: false }]);
  });

  test('an end the server would refuse for the phone’s clock is not offered', async () => {
    const { leaves, server, client, running } = await clockedIn('leave');
    server.phoneAhead = 60 * 60_000;
    await client.checkAccess();
    expect(await leaves()).toBe(true);
    expect(running).toEqual([{ canEnd: false, failed: false }]);
    expect(server.sent).toEqual([]);
  });

  test('an answer given after the session ended does not end the next person’s', async () => {
    const { leaves, session, signIn, server, status } = await clockedIn(async (): Promise<RunningChoice> => {
      session.signOutHere();
      await quiet();
      await signIn('ben');
      return 'end';
    });
    expect(await leaves()).toBe(false);
    expect([server.sent, status()]).toEqual([[], 'signedIn']);
  });
});

describe('a tap the phone did not store', () => {
  /** Anna with signal, whose break only the open app holds, and who answers its question by `choices` in turn. */
  async function unsavedBreak(...choices: UnsavedChoice[]) {
    const phone = app();
    await phone.signIn('anna');
    await quiet();
    const { phone: disk } = phone.phone.database;
    disk.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
    };
    await phone.clock.act(BREAK);
    const questions: UnsavedQuestion[] = [];
    const asks = {
      ask: nothingToAsk,
      askUnsaved: async (question: UnsavedQuestion): Promise<UnsavedChoice> => {
        questions.push(question);
        const choice = choices.shift();
        if (!choice) throw new Error('One question too many.');
        return choice;
      },
    };
    const signsOut = () =>
      phone.leaving({ scope: 'person', ...asks, askRunning, leave: phone.session.signOutHere });
    const changes = (to = OTHER_ORGANIZATION) =>
      phone.leaving({ scope: 'organization', to, ...asks, leave: () => undefined });
    return { ...phone, disk, questions, signsOut, changes };
  }

  test('is asked about before a sign-out and a change of organization, and „Abbrechen“ keeps it', async () => {
    const { signsOut, changes, questions, clock, session } = await unsavedBreak('stay', 'stay');
    expect(await signsOut()).toBe(false);
    expect(await changes()).toBe(false);
    expect(questions).toEqual([{ canSave: true }, { canSave: true }]);
    expect(clock.state().unsaved).not.toBeNull();
    expect(session.state().status).toBe('signedIn');
  });

  test('a tap on the organization the person is in asks nothing', async () => {
    const { changes, questions } = await unsavedBreak();
    expect(await changes(ORGANIZATION)).toBe(true);
    expect(questions).toEqual([]);
  });

  test('its question waits for the return to the app', async () => {
    const { signsOut, questions, session } = await unsavedBreak('stay');
    session.setForeground(false);
    const left = signsOut();
    await quiet();
    expect(questions).toEqual([]);
    session.setForeground(true);
    expect(await left).toBe(false);
    expect(questions).toEqual([{ canSave: true }]);
  });

  test('„Erneut versuchen“ asks again while the phone still fails, then sends it before the person goes', async () => {
    const { signsOut, questions, server, session } = await unsavedBreak('save', 'leave');
    expect(await signsOut()).toBe(true);
    expect(questions).toHaveLength(2);
    expect([server.sent, session.state().status]).toEqual([[], 'signedOut']);

    const works = await unsavedBreak('save');
    works.disk.meddle = () => undefined;
    expect(await works.signsOut()).toBe(true);
    expect(works.server.sent.map(({ payload }) => payload.action)).toEqual(['switch']);
  });

  test('is not offered for saving while the server would refuse it for the phone’s clock', async () => {
    const { signsOut, questions, server, client } = await unsavedBreak('stay');
    server.phoneAhead = 60 * 60_000;
    await client.checkAccess();
    expect(await signsOut()).toBe(false);
    expect(questions).toEqual([{ canSave: false }]);
  });
});

describe('the change of organization', () => {
  test('asks about the organization the person is in, and about no other', async () => {
    const { leaving, ask, client, questions } = await leavingPhone('leave');
    const change = (to: string) =>
      leaving({ scope: 'organization', to, ask, askUnsaved, leave: () => undefined });
    expect(await change(OTHER_ORGANIZATION)).toBe(true);
    expect(questions).toEqual([{ counts: here(1), stopped: false, tried: false }]);
    await client.chooseOrganization(OTHER_ORGANIZATION);
    expect(await change(ORGANIZATION)).toBe(true);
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
    const change = { scope: 'organization', to: OTHER_ORGANIZATION } as const;
    expect(await leaving({ ...change, ask, askUnsaved, leave: () => undefined })).toBe(true);
    expect(questions).toEqual([]);
    await expectKept();
  });
});
