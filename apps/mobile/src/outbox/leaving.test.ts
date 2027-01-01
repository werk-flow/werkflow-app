import { newReportForm } from '../reports/report-form';
import { afterEach, beforeEach, describe, expect, jest, setSystemTime, test } from 'bun:test';
import { FORBIDDEN } from '@werkflow/contracts/outcomes';
import { deletionScope } from '@werkflow/domain/time-outbox';
import { leavingWords } from '../messages';
import { ANNA, meOf, ORGANIZATION, OTHER_ORGANIZATION } from '../session/fixtures';
import { createSessionStore } from '../session/session-store';
import { DAMAGES, failureOf } from '../store/fixtures';
import {
  accepted,
  anna,
  annaElsewhere,
  app,
  ben,
  BREAK,
  CLOCKED_OUT,
  clockOf,
  CONFIRMED,
  quiet,
  tooOld,
  type Reply,
} from './fixtures';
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

beforeEach(() => void setSystemTime(CONFIRMED));
afterEach(() => void setSystemTime());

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
    expect(questions).toEqual([{ counts: here(1), stopped: false, outdated: false, tried: false }]);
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

  test('says that a send cannot help once the server finds the app too old, and still signs out', async () => {
    const { leaves, signedIn, server, questions, operationsOf } = await leavingPhone('send', 'leave');
    server.reply = tooOld;
    server.me = tooOld;
    expect(await leaves()).toBe(true);
    expect(questions.map(({ outdated }) => outdated)).toEqual([false, true]);
    expect(signedIn()).toBe(false);
    expect(await operationsOf()).toHaveLength(1);
  });

  test('asks again when the version of the app was refused, or accepted again, behind the open question', async () => {
    const running = await leavingPhone(
      async (): Promise<LeavingChoice> => {
        running.server.me = tooOld;
        await running.client.checkAccess();
        return 'leave';
      },
      async (): Promise<LeavingChoice> => {
        running.server.me = me;
        await running.client.checkAccess();
        return 'leave';
      },
      'stay',
    );
    const { me } = running.server;
    expect(await running.leaves()).toBe(false);
    expect(running.questions.map(({ outdated }) => outdated)).toEqual([false, true, false]);
    expect(running.signedIn()).toBe(true);
  });

  test('asks again when the server refused the time behind the open question, which promised a later send', async () => {
    const answered = Promise.withResolvers<Reply>();
    const { leaves, server, signedIn, questions } = await leavingPhone(async (): Promise<LeavingChoice> => {
      answered.resolve({ outcome: 'rejected', code: 'closed_period' });
      await quiet();
      return 'leave';
    }, 'stay');
    server.reply = () => answered.promise;
    expect(await leaves()).toBe(false);
    expect(questions.map(({ stopped }) => stopped)).toEqual([false, true]);
    expect(signedIn()).toBe(true);
  });

  test('asks again when the store does not say whether the server refused the time behind the open question', async () => {
    const answered = Promise.withResolvers<Reply>();
    const { leaves, server, signedIn, questions, phone } = await leavingPhone(
      async (): Promise<LeavingChoice> => {
        answered.resolve({ outcome: 'rejected', code: 'closed_period' });
        await quiet();
        phone.database.phone.meddle = () => {
          throw new Error('database is locked');
        };
        return 'leave';
      },
      'stay',
    );
    server.reply = () => answered.promise;
    expect(await leaves()).toBe(false);
    expect(questions.map(({ counts }) => counts)).toEqual([here(1), null]);
    expect(signedIn()).toBe(true);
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
    expect(refused.questions).toEqual([{ counts: here(1), stopped: true, outdated: false, tried: false }]);

    // Behind the clock's record alone nothing is sent either.
    for (const table of ['time_events', 'time_clocks']) {
      const newer = await leavingPhone('stay');
      newer.phone.database.phone.file?.sqlite.run(
        `UPDATE ${table} SET record = json_set(record, '$.version', 2)`,
      );
      await newer.leaves();
      expect(newer.questions, table).toEqual([
        { counts: here(1), stopped: true, outdated: false, tried: false },
      ]);
    }
  });

  test('sign-out and handover name the return to this organization only for multiple memberships', async () => {
    for (const multiple of [false, true]) {
      const { server, client, leaving, session } = await leavingPhone();
      const me = meOf(ANNA);
      server.me = () =>
        Response.json({ ...me, memberships: multiple ? me.memberships : me.memberships.slice(0, 1) });
      await client.checkAccess();
      for (const way of ['signOut', 'handOver'] as const) {
        const messages: string[] = [];
        await leaving({
          scope: 'person',
          askRunning,
          askUnsaved,
          leave: session.signOutHere,
          ask: async (question, several) => {
            messages.push(leavingWords(way, question, several).message);
            return question.tried ? 'stay' : 'send';
          },
        });
        expect(messages).toHaveLength(2);
        for (const message of messages)
          expect(message).toEndWith(
            multiple
              ? 'wenn du dich hier wieder anmeldest und diese Organisation auswählst.'
              : 'wenn du dich hier wieder anmeldest.',
          );
      }
    }
  });

  test('names what waits in the person’s other organization', async () => {
    const { leaves, client, questions } = await leavingPhone('stay');
    expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
    await leaves();
    expect(questions).toEqual([
      { counts: { here: 0, elsewhere: 1 }, stopped: false, outdated: false, tried: false },
    ]);
  });

  test('a store that does not answer is asked about, never taken for an empty one', async () => {
    const { leaves, phone, signedIn, questions } = await leavingPhone('stay');
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('COUNT(*)')) throw new Error('database is locked');
    };
    expect(await leaves()).toBe(false);
    expect(signedIn()).toBe(true);
    expect(questions).toEqual([{ counts: null, stopped: false, outdated: false, tried: false }]);
  });

  test('a store that never answers holds nobody: the question opens after three seconds', async () => {
    const { session, store, work, client, clock, ask, questions, signedIn } = await leavingPhone('leave');
    const silent = { ...store, count: () => new Promise<never>(() => undefined) };
    const { checkAccess } = client;
    const send = async () => undefined;
    const leaving = createLeaving({ session, work, store: silent, checkAccess, send, clock });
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
    expect(questions).toEqual([{ counts: null, stopped: false, outdated: false, tried: false }]);
    expect(signedIn()).toBe(false);
  });

  test('„Jetzt senden“ into a dead network asks again after fifteen seconds, and „Abbrechen“ still works', async () => {
    const { session, store, work, client, clock, ask, questions, signedIn } = await leavingPhone(
      'send',
      'stay',
    );
    const { checkAccess } = client;
    const send = () => new Promise<never>(() => undefined);
    const leaving = createLeaving({ session, work, store, checkAccess, send, clock });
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
    const { me } = server;
    server.me = () => Promise.reject(new Error('no connection'));
    await session.signIn('anna@example.test', 'x');
    const ask = async (): Promise<LeavingChoice> => {
      server.me = me;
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
      const { session, store, work, server, client, clock, ask, signIn, signedIn } =
        await leavingPhone('send');
      const sent = Promise.withResolvers<void>();
      let sends = 0;
      const leaving = createLeaving({
        session,
        store,
        work,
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
      { counts: here(1), stopped: false, outdated: false, tried: false },
      { counts: here(1), stopped: false, outdated: false, tried: true },
    ]);
    expect(server.sent.at(-1)?.organization).toBe(ORGANIZATION);
    expect(signedIn()).toBe(false);
  });

  test('without an answer about the organization a stopped time is still named as one', async () => {
    for (const outdated of [true, false]) {
      const phone = await leavingPhone('stay', 'stay');
      phone.server.reply = () => ({ outcome: 'rejected', code: 'closed_period' });
      await phone.outbox.send();
      phone.session.signOutHere();
      phone.server.me = outdated ? tooOld : () => Promise.reject(new Error('no connection'));
      await phone.signIn('anna');
      await quiet();
      expect(phone.session.binding()?.organizationId).toBeNull();
      await phone.leaves();
      // A version that cannot read the record sends nothing either.
      phone.phone.database.phone.file?.sqlite.run(
        `UPDATE time_events SET record = json_set(record, '$.version', 2)`,
      );
      await phone.leaves();
      const stopped = { counts: here(1), stopped: true, outdated, tried: false };
      expect(phone.questions).toEqual([stopped, stopped]);
    }
  });

  test('a build without SQLCipher could not check, and says so', async () => {
    const { phone, ask, questions } = await leavingPhone('stay');
    phone.database.phone.cipher = false;
    const { session, leaving } = app(phone);
    await session.restore();
    expect(await leaving({ scope: 'person', ask, askUnsaved, askRunning, leave: session.signOutHere })).toBe(
      false,
    );
    expect(questions).toEqual([{ counts: null, stopped: false, outdated: false, tried: false }]);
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
    expect(unsentTime).toEqual([{ counts: here(1), stopped: false, outdated: false, tried: false }]);
    expect(await operationsOf()).toHaveLength(1);
  });

  test('saving a switch at sign-out still reports a failed end and retries only that end at its original time', async () => {
    const { leaves, phone, clock, running, server, store } = await clockedIn('end', 'stay', 'end');
    server.reply = () => 'cut';
    const disk = phone.database.phone;
    let writes = 0;
    disk.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events') && ++writes !== 2) throw new Error('disk full');
    };
    expect(await clock.act(BREAK)).toBe(false);
    const change = clock.state().unsaved;
    if (change?.action !== 'switch') throw new Error('The unsaved switch is missing.');
    expect(await leaves()).toBe(false);
    expect(running).toEqual([first, { canEnd: true, failed: true }]);
    const end = clock.state().unsaved;
    if (end?.action !== 'end') throw new Error('The unsaved end is missing.');
    disk.meddle = () => undefined;
    setSystemTime(new Date(CONFIRMED.getTime() + 60_000));
    expect(await leaves()).toBe(true);
    const { outbox } = await store.read(end.owner);
    expect(outbox.events.map(({ operationId, capturedAt }) => [operationId, capturedAt])).toEqual([
      [change.operationId, change.capturedAt.toISOString()],
      [end.operationId, end.capturedAt.toISOString()],
    ]);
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

  test('an end that becomes possible behind the question is offered before the person goes', async () => {
    const phone = await clockedIn(async (): Promise<RunningChoice> => {
      phone.server.me = me;
      await phone.client.checkAccess();
      return 'leave';
    }, 'stay');
    const { me } = phone.server;
    phone.server.me = tooOld;
    await phone.client.checkAccess();
    expect(await phone.leaves()).toBe(false);
    expect(phone.running.map(({ canEnd }) => canEnd)).toEqual([false, true]);
    expect(phone.status()).toBe('signedIn');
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

  describe('is asked about one clock, while a change of organization lands behind the question', () => {
    /** The other organization's clock runs, or not, and the person answers `choice` once they are in it. */
    async function movedTo(running: boolean, choice: RunningChoice, ...later: RunningChoice[]) {
      const phone = await clockedIn(
        async () => {
          phone.server.clock = async (...asked) => {
            await quiet();
            return clockOf(...asked, 7, running ? {} : CLOCKED_OUT);
          };
          expect(await phone.client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
          return choice;
        },
        ...later,
      );
      return phone;
    }

    test.each([true, false])('an end is never the other clock’s, which runs: %p', async (running) => {
      const { leaves, server, status } = await movedTo(running, 'end');
      expect(await leaves()).toBe(false);
      expect([server.sent, status()]).toEqual([[], 'signedIn']);
    });

    test('„Trotzdem abmelden“ asks again about the other clock', async () => {
      const { leaves, running, status, server } = await movedTo(true, 'leave', 'leave');
      expect(await leaves()).toBe(true);
      expect(running).toEqual([first, first]);
      expect([server.sent, status()]).toEqual([[], 'signedOut']);
    });
  });

  test('a session that is replaced while an unsaved tap is saved again keeps its own clock', async () => {
    const replaced = await clockedIn('end');
    const { leaves, phone, clock, session, signIn, server, status } = replaced;
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
    };
    expect(await clock.act(BREAK)).toBe(false);
    phone.database.phone.meddle = () => undefined;
    const { saveAgain } = clock;
    clock.saveAgain = async () => {
      const saved = await saveAgain();
      session.signOutHere();
      await signIn('ben');
      await quiet();
      return saved;
    };
    server.reply = () => 'cut';
    expect(await leaves()).toBe(false);
    await quiet();
    expect(server.sent.filter(({ payload }) => payload.action === 'end')).toEqual([]);
    expect(status()).toBe('signedIn');
  });

  test('a start that is saved only at the sign-out is asked about too', async () => {
    const phone = app();
    phone.server.clock = (...asked) => clockOf(...asked, 3, CLOCKED_OUT);
    phone.server.reply = () => 'cut';
    await phone.signIn('anna');
    await quiet();
    const { phone: disk } = phone.phone.database;
    disk.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
    };
    expect(await phone.clock.act({ kind: 'work', allocationKind: 'unallocated', jobId: null })).toBe(false);
    disk.meddle = () => undefined;
    const asked: string[] = [];
    const left = phone.leaving({
      scope: 'person',
      ask: nothingToAsk,
      askUnsaved: async () => (asked.push('unsaved'), 'save'),
      askRunning: async () => (asked.push('running'), 'stay'),
      leave: phone.session.signOutHere,
    });
    expect(await left).toBe(false);
    expect(asked).toEqual(['unsaved', 'running']);
  });

  test('a clock that starts behind the last question is asked about before the person goes', async () => {
    const phone = app();
    phone.server.clock = (...asked) => clockOf(...asked, 3, CLOCKED_OUT);
    await phone.signIn('anna');
    await quiet();
    phone.store.count = async () => ({ here: 0, latest: 0, elsewhere: 1 });
    const asked: string[] = [];
    const left = phone.leaving({
      scope: 'person',
      ask: async () => {
        asked.push('unsent');
        phone.server.clock = (...person) => clockOf(...person, 4);
        await phone.clock.refresh();
        return 'leave';
      },
      askUnsaved,
      askRunning: async () => (asked.push('running'), 'stay'),
      leave: phone.session.signOutHere,
    });
    expect(await left).toBe(false);
    expect(asked).toEqual(['unsent', 'running']);
  });

  test('„Erfassung beenden“ reads a clock that failed again, and ends it once the server is well', async () => {
    const { leaves, server, client, clock, running, status } = await clockedIn('end');
    const { clock: well } = server;
    server.clock = () => new Response('', { status: 503 });
    await client.checkAccess();
    await clock.refresh();
    expect(clock.state()).toMatchObject({ failed: true, ready: false });
    server.clock = well;
    expect(await leaves()).toBe(true);
    expect(server.sent.map(({ payload }) => payload.action)).toEqual(['end']);
    expect([running, status()]).toEqual([[first], 'signedOut']);
  });

  test('„Erfassung beenden“ waits for the read behind a sent switch, and then ends the clock', async () => {
    const { leaves, server, clock, running, status } = await clockedIn(async (): Promise<RunningChoice> => {
      expect(await clock.act(BREAK)).toBe(true);
      await quiet();
      expect(clock.state()).toMatchObject({ failed: false, ready: false });
      setTimeout(() => read.resolve(), 0);
      return 'end';
    });
    const read = Promise.withResolvers<void>();
    server.reply = () => accepted(4);
    server.clock = async (...asked) => {
      await read.promise;
      return clockOf(...asked, 4, server.sent.length > 1 ? CLOCKED_OUT : {});
    };
    expect(await leaves()).toBe(true);
    expect(server.sent.map(({ payload }) => payload.action)).toEqual(['switch', 'end']);
    expect([running, status()]).toEqual([[first], 'signedOut']);
  });

  /** The reads of the clock stay open until the test answers them, in the order they began. */
  function heldReads({ server }: Pick<ReturnType<typeof app>, 'server'>) {
    const reads: PromiseWithResolvers<Response>[] = [];
    server.clock = () => {
      const read = Promise.withResolvers<Response>();
      reads.push(read);
      return read.promise;
    };
    return async (index: number, ...answer: Parameters<typeof clockOf>) => {
      reads[index]?.resolve(clockOf(...answer));
      await quiet();
    };
  }

  test.each(['takes a while', 'fails'])(
    'an end the server refuses is asked about once more without one, also while the next read %s',
    async (read) => {
      const { leaves, server, running, unsentTime, status } = await clockedIn('end', 'leave');
      server.reply = () => ({ outcome: 'rejected', code: 'closed_period' });
      server.clock = () =>
        read === 'fails' ? new Response('', { status: 503 }) : new Promise<Response>(() => undefined);
      expect(await leaves()).toBe(true);
      expect(running).toEqual([first, { canEnd: false, failed: false }]);
      expect(unsentTime).toEqual([{ counts: here(1), stopped: true, outdated: false, tried: false }]);
      expect(server.sent.map(({ payload }) => payload.action)).toEqual(['end']);
      expect(status()).toBe('signedOut');
    },
  );

  test('an end refused because another device was first waits for the read, and the clock is not asked about again', async () => {
    const { leaves, server, running, unsentTime, status } = await clockedIn('end');
    server.reply = () => ({ outcome: 'conflict', code: 'version_conflict' });
    server.clock = async (...asked) => (await quiet(), clockOf(...asked, 4, CLOCKED_OUT));
    expect(await leaves()).toBe(true);
    expect(running).toEqual([first]);
    expect(unsentTime).toEqual([{ counts: here(1), stopped: true, outdated: false, tried: false }]);
    expect(status()).toBe('signedOut');
  });

  describe.each(['cut', '503'])(
    'while the read behind a sent tap fails (%s), the clock the server confirmed counts',
    (read) => {
      const failing = () => (read === 'cut' ? 'cut' : new Response('', { status: 503 }));

      test.each([true, false])('once a refused tap is deleted, and it runs: %p', async (runs) => {
        const { leaves, server, clock, unsent, running, status } = await clockedIn('stay');
        if (!runs) {
          server.clock = (...asked) => clockOf(...asked, 3, CLOCKED_OUT);
          await clock.refresh();
        }
        server.reply = () => ({ outcome: 'rejected', code: 'closed_period' });
        server.clock = failing;
        const start = { kind: 'work', allocationKind: 'unallocated', jobId: null } as const;
        expect(await clock.act(runs ? null : start)).toBe(true);
        await quiet();
        const { view } = unsent.state();
        if (!view) throw new Error('Nothing stopped.');
        expect(await unsent.remove(deletionScope(view))).toBe(true);
        await quiet();
        expect(clock.state().shown.state?.isClockedIn).toBe(!runs);
        expect(await leaves()).toBe(!runs);
        expect(running).toEqual(runs ? [first] : []);
        expect(status()).toBe(runs ? 'signedIn' : 'signedOut');
      });

      test('and an end the server recorded is asked about no more', async () => {
        const { leaves, server, running, status } = await clockedIn('end');
        setSystemTime(new Date(CONFIRMED.getTime() + 60_000));
        server.reply = () => accepted(4);
        server.clock = failing;
        expect(await leaves()).toBe(true);
        expect([running, status()]).toEqual([[first], 'signedOut']);
        expect(server.sent.map(({ payload }) => payload.action)).toEqual(['end']);
      });
    },
  );

  test('„Erfassung beenden“ follows a newer read that starts while it waits', async () => {
    const phone = await clockedIn('end');
    const { leaves, client, clock, server, running, status } = phone;
    server.reply = () => accepted(4);
    const release = heldReads(phone);
    expect(await clock.act(BREAK)).toBe(true);
    await quiet();
    const left = leaves();
    await quiet();
    await client.checkAccess();
    await quiet();
    expect(running).toEqual([first]);
    await release(0, ANNA, null, 4);
    expect(running).toEqual([first]);
    server.clock = (...asked) => clockOf(...asked, 4, CLOCKED_OUT);
    await release(1, ANNA, null, 4);
    expect(await left).toBe(true);
    expect(server.sent.map(({ payload }) => payload.action)).toEqual(['switch', 'end']);
    expect([running, status()]).toEqual([[first], 'signedOut']);
  });

  test('„Erfassung beenden“ waits for the first access check after a restart', async () => {
    const before = await clockedIn();
    const phone = app(before.phone);
    const { server, session, clock, client } = phone;
    server.reply = () => {
      server.clock = (...asked) => clockOf(...asked, 4, CLOCKED_OUT);
      return accepted(4);
    };
    const { me } = server;
    const access = Promise.withResolvers<void>();
    server.me = async (...asked) => (await access.promise, me(...asked));
    await session.restore();
    void client.checkAccess();
    await quiet();
    expect(clock.running()).toBe('can_end');
    const running: RunningQuestion[] = [];
    const left = phone.leaving({
      scope: 'person',
      ask: nothingToAsk,
      askUnsaved,
      askRunning: async (question) => (running.push(question), running.length === 1 ? 'end' : 'stay'),
      leave: session.signOutHere,
    });
    await quiet();
    access.resolve();
    expect(await left).toBe(true);
    expect(running).toEqual([first]);
    expect(server.sent.map(({ payload }) => payload.action)).toEqual(['end']);
  });

  test('a change of organization while „Erfassung beenden“ reads the clock again saves nothing there', async () => {
    const { leaves, phone, client, clock, server, operationsOf } = await clockedIn('end');
    const { phone: disk } = phone.database;
    expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
    await quiet();
    disk.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
    };
    expect(await clock.act(BREAK)).toBe(false);
    disk.meddle = () => undefined;
    server.reply = () => 'cut';
    expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
    await quiet();
    server.clock = () => new Response('', { status: 503 });
    await clock.refresh();
    expect(clock.state().failed).toBe(true);
    clock.retry = async () => void (await client.chooseOrganization(OTHER_ORGANIZATION));
    expect(await leaves()).toBe(false);
    await quiet();
    expect(clock.state().unsaved).not.toBeNull();
    expect(await operationsOf(annaElsewhere)).toEqual([]);
  });

  describe('is never taken for none before it is read', () => {
    const START = { kind: 'work', allocationKind: 'unallocated', jobId: null } as const;
    /** Anna, clocked out here. Her clock in the other organization runs, and its read takes a while. */
    async function clockedOut(answer: () => Promise<unknown> = quiet) {
      const phone = app();
      const { server, client, session } = phone;
      server.clock = (...asked) => clockOf(...asked, 3, CLOCKED_OUT);
      await phone.signIn('anna');
      await quiet();
      const move = async (): Promise<'leave'> => {
        server.clock = async (...asked) => (await answer(), clockOf(...asked, 7));
        expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
        return 'leave';
      };
      const asked: string[] = [];
      const leaves = (asks: Partial<LeavingQuestions> = {}) => {
        const { ask = nothingToAsk, askUnsaved: save = nothingToAsk } = asks;
        return phone.leaving({
          scope: 'person',
          ask: (question, multiple) => (asked.push('unsent'), ask(question, multiple)),
          askUnsaved: (question) => (asked.push('unsaved'), save(question)),
          askRunning: async () => (asked.push('running'), 'stay'),
          leave: session.signOutHere,
        });
      };
      /** A start that only the open app holds. */
      const startInVain = async () => {
        const { phone: disk } = phone.phone.database;
        disk.meddle = (sql) => {
          if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
        };
        expect(await phone.clock.act(START)).toBe(false);
        disk.meddle = () => undefined;
      };
      return { ...phone, move, asked, leaves, startInVain, status: () => session.state().status };
    }

    test('right after a change of organization', async () => {
      const { move, leaves, asked, status } = await clockedOut();
      await move();
      expect(await leaves()).toBe(false);
      expect([asked, status()]).toEqual([['running'], 'signedIn']);
    });

    test('while a newer read replaces the one it waits for', async () => {
      const phone = await clockedOut();
      const { leaves, asked, status, client } = phone;
      const release = heldReads(phone);
      const left = leaves();
      await quiet();
      await client.checkAccess();
      await quiet();
      await release(0, ANNA, null, 3, CLOCKED_OUT);
      expect([asked, status()]).toEqual([[], 'signedIn']);
      await release(1, ANNA, null, 4);
      expect(await left).toBe(false);
      expect([asked, status()]).toEqual([['running'], 'signedIn']);
    });

    test('while the first access check after a restart is open', async () => {
      const before = await clockedOut();
      const { server, session, client, clock, leaving } = app(before.phone);
      const { me } = server;
      const access = Promise.withResolvers<void>();
      server.me = async (...person) => (await access.promise, me(...person));
      await session.restore();
      void client.checkAccess();
      await quiet();
      expect(clock.state().shown.state?.isClockedIn).toBe(false);
      const asked: string[] = [];
      const left = leaving({
        scope: 'person',
        ask: nothingToAsk,
        askUnsaved,
        askRunning: async () => (asked.push('running'), 'stay'),
        leave: session.signOutHere,
      });
      await quiet();
      expect(session.state().status).toBe('signedIn');
      access.resolve();
      expect(await left).toBe(false);
      expect(asked).toEqual(['running']);
    });

    test('while the check on the return to the app is open', async () => {
      const { leaves, asked, status, session, client, server } = await clockedOut();
      session.setForeground(false);
      server.clock = (...person) => clockOf(...person, 4);
      const { me } = server;
      const access = Promise.withResolvers<void>();
      server.me = async (...person) => (await access.promise, me(...person));
      session.setForeground(true);
      void client.checkAccess();
      await quiet();
      const read = server.clocksRead;
      const left = leaves();
      await quiet();
      access.resolve();
      expect(await left).toBe(false);
      expect([asked, status()]).toEqual([['running'], 'signedIn']);
      expect(server.clocksRead).toBe(read + 1);
    });

    describe('after a sign-in whose first check failed', () => {
      async function unnamed() {
        const phone = await clockedOut();
        const { server, session, client } = phone;
        const { me } = server;
        session.signOutHere();
        await quiet();
        server.me = () => new Response('', { status: 503 });
        await session.signIn('anna@example.test', 'x');
        await client.checkAccess();
        expect(session.binding()?.organizationId).toBeNull();
        return { ...phone, named: () => void (server.me = me) };
      }

      test('one wait names the organization and reads its clock, three seconds in all', async () => {
        const { leaves, status, server, session, named } = await unnamed();
        named();
        server.clock = () => new Promise(() => undefined);
        jest.useFakeTimers({ now: CONFIRMED });
        try {
          const left = leaves();
          await quiet();
          expect(session.binding()?.organizationId).toBe(ORGANIZATION);
          jest.advanceTimersByTime(2999);
          await quiet();
          expect(status()).toBe('signedIn');
          jest.advanceTimersByTime(1);
          await quiet();
          expect(status()).toBe('signedOut');
          expect(await left).toBe(true);
        } finally {
          jest.useRealTimers();
        }
      });

      test('a wait that ended before the organization was named was none for its clock', async () => {
        const { leaves, asked, server, client, store, named } = await unnamed();
        store.count = async () => ({ here: 0, latest: 0, elsewhere: 1 });
        const ask = async (): Promise<'leave'> => {
          named();
          server.clock = async (...person) => (await quiet(), clockOf(...person, 4));
          await client.checkAccess();
          return 'leave';
        };
        expect(await leaves({ ask })).toBe(false);
        expect(asked).toEqual(['unsent', 'running']);
      });
    });

    test('after a change that lands behind the question about unsent time', async () => {
      const { move, leaves, asked, status, store } = await clockedOut();
      store.count = async () => ({ here: 0, latest: 0, elsewhere: 1 });
      expect(await leaves({ ask: move })).toBe(false);
      expect([asked, status()]).toEqual([['unsent', 'running'], 'signedIn']);
    });

    test('after a change that lands behind the question about an unsaved tap', async () => {
      const { move, leaves, asked, status, startInVain } = await clockedOut();
      await startInVain();
      expect(await leaves({ askUnsaved: move })).toBe(false);
      expect([asked, status()]).toEqual([['unsaved', 'running'], 'signedIn']);
    });

    test('after a change that lands while the phone’s store is read', async () => {
      const { move, leaves, asked, status, store } = await clockedOut();
      store.count = async () => (await move(), { here: 0, latest: 0, elsewhere: 0 });
      expect(await leaves()).toBe(false);
      expect([asked, status()]).toEqual([['running'], 'signedIn']);
    });

    test('when it starts while the phone’s store is read', async () => {
      const { leaves, asked, status, store, server, clock } = await clockedOut();
      store.count = async () => {
        server.clock = (...person) => clockOf(...person, 4);
        await clock.refresh();
        return { here: 0, latest: 0, elsewhere: 0 };
      };
      expect(await leaves()).toBe(false);
      expect([asked, status()]).toEqual([['running'], 'signedIn']);
    });

    test('but a server that never answers holds nobody longer than three seconds', async () => {
      const { move, leaves, asked, status } = await clockedOut(() => new Promise(() => undefined));
      await move();
      jest.useFakeTimers({ now: CONFIRMED });
      try {
        const left = leaves();
        await quiet();
        jest.advanceTimersByTime(2999);
        await quiet();
        expect(status()).toBe('signedIn');
        jest.advanceTimersByTime(1);
        expect(await left).toBe(true);
      } finally {
        jest.useRealTimers();
      }
      expect([asked, status()]).toEqual([[], 'signedOut']);
    });

    test('and an end of it never saves a tap its person gave up', async () => {
      const { leaves, clock, server, startInVain, leaving, session, operationsOf } = await clockedOut();
      await startInVain();
      server.reply = () => 'cut';
      const running: RunningQuestion[] = [];
      const left = leaving({
        scope: 'person',
        ask: nothingToAsk,
        askUnsaved: async () => {
          server.clock = (...person) => clockOf(...person, 7);
          await clock.refresh();
          return 'leave';
        },
        askRunning: async (question) => (running.push(question), running.length === 1 ? 'end' : 'stay'),
        leave: session.signOutHere,
      });
      expect(await left).toBe(false);
      expect(running).toEqual([first, { canEnd: true, failed: true }]);
      expect(await operationsOf()).toEqual([]);
      // They stayed after all, so it still waits for them.
      expect(clock.state().unsaved).not.toBeNull();
      expect(await leaves({ askUnsaved: async () => 'stay' })).toBe(false);
    });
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
    const { signsOut, changes, questions, clock, session, signIn } = await unsavedBreak('stay', 'stay');
    expect(await signsOut()).toBe(false);
    expect(await changes()).toBe(false);
    expect(questions).toEqual([{ canSave: true }, { canSave: true }]);
    const tap = clock.state().unsaved;
    expect(tap).not.toBeNull();
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.end(binding, 'expired');
    await signIn('anna');
    expect(clock.state().unsaved).toBe(tap);
  });

  test('a tap on the organization the person is in asks nothing and keeps it', async () => {
    const { changes, questions, client, clock } = await unsavedBreak();
    expect(await changes(ORGANIZATION)).toBe(true);
    expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
    expect(questions).toEqual([]);
    expect(clock.state().unsaved).not.toBeNull();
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

  test('no question comes on the return when the tap was saved meanwhile', async () => {
    const { questions, session, clock, disk, leaving } = await unsavedBreak();
    session.setForeground(false);
    const unsent: LeavingQuestion[] = [];
    const left = leaving({
      scope: 'person',
      askRunning,
      askUnsaved,
      ask: async (question) => (unsent.push(question), 'stay'),
      leave: session.signOutHere,
    });
    await quiet();
    disk.meddle = () => undefined;
    expect(await clock.saveAgain()).toBe(true);
    session.setForeground(true);
    expect(await left).toBe(false);
    expect([questions.length, unsent.length]).toEqual([0, 1]);
  });

  test('is gone once its person left in spite of the question, and not before', async () => {
    const { signsOut, changes, client, clock, signIn } = await unsavedBreak('leave', 'leave');
    expect(await changes()).toBe(true);
    expect(clock.state().unsaved).not.toBeNull();
    for (const organization of [OTHER_ORGANIZATION, ORGANIZATION])
      expect(await client.chooseOrganization(organization)).toBe('chosen');
    await quiet();
    expect(clock.state()).toMatchObject({ unsaved: null, ready: true });

    await clock.act(BREAK);
    expect(await signsOut()).toBe(true);
    await signIn('anna');
    await quiet();
    expect(clock.state()).toMatchObject({ unsaved: null, ready: true });
  });

  test('stays when its person gave it up, but did not leave after all', async () => {
    const stays: Record<string, (phone: Awaited<ReturnType<typeof unsavedBreak>>) => Promise<void>> = {
      'back at the next question': async ({ leaving, session, store }) => {
        const count = store.count;
        store.count = async () => ({ here: 1, latest: 1, elsewhere: 0 });
        const asks = { ask: async () => 'stay' as const, askUnsaved: async () => 'leave' as const };
        expect(await leaving({ scope: 'person', ...asks, askRunning, leave: session.signOutHere })).toBe(
          false,
        );
        store.count = count;
      },
      'the server did not answer': async ({ changes, client, server }) => {
        expect(await changes()).toBe(true);
        server.me = () => Promise.reject(new Error('cut'));
        expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('offline');
      },
      'back to their own organization': async ({ changes, client }) => {
        expect(await changes()).toBe(true);
        expect(await changes(ORGANIZATION)).toBe(true);
        expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
      },
      '„Abbrechen“ at a sign-out while the server is asked for the change': async (phone) => {
        const { changes, signsOut, client, server } = phone;
        expect(await changes()).toBe(true);
        const { me } = server;
        const asked = Promise.withResolvers<void>();
        server.me = async (...person) => (await asked.promise, me(...person));
        const chosen = client.chooseOrganization(OTHER_ORGANIZATION);
        await quiet();
        expect(await signsOut()).toBe(false);
        asked.resolve();
        expect(await chosen).toBe('chosen');
      },
    };
    for (const [name, stay] of Object.entries(stays)) {
      const phone = await unsavedBreak('leave', 'stay');
      const { clock, server, session, signIn } = phone;
      const { me } = server;
      const tap = clock.state().unsaved;
      await stay(phone);
      server.me = me;
      const binding = session.binding();
      if (!binding) throw new Error('Nobody is signed in.');
      session.end(binding, 'expired');
      await signIn('anna');
      expect(tap, name).not.toBeNull();
      expect(clock.state().unsaved, name).toBe(tap);
    }
  });

  test('stays when the change was refused and the next person works in the organization it was for', async () => {
    const { changes, client, clock, server, session, signIn } = await unsavedBreak('leave');
    const tap = clock.state().unsaved;
    const { me } = server;
    const expires = () => {
      const binding = session.binding();
      if (!binding) throw new Error('Nobody is signed in.');
      session.end(binding, 'expired');
    };
    expect(await changes()).toBe(true);
    server.me = tooOld;
    expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('failed');
    expires();
    server.me = (userId) => Response.json(meOf(userId, OTHER_ORGANIZATION));
    await signIn('ben');
    expect(session.binding()?.organizationId).toBe(OTHER_ORGANIZATION);
    expires();
    server.me = me;
    await signIn('anna');
    expect(tap).not.toBeNull();
    expect(clock.state().unsaved).toBe(tap);
  });

  /** Anna lost her session with a tap in the first organization, then signed in to the other. */
  async function retainedElsewhere(...choices: UnsavedChoice[]) {
    const phone = await unsavedBreak(...choices);
    const { session, server, signIn, clock } = phone;
    const binding = session.binding();
    const tap = clock.state().unsaved;
    if (!binding || !tap) throw new Error('The first tap is missing.');
    session.end(binding, 'expired');
    const { me } = server;
    server.me = (userId, organization) => me(userId, organization ?? OTHER_ORGANIZATION);
    await signIn('anna');
    await quiet();
    expect(session.binding()?.organizationId).toBe(OTHER_ORGANIZATION);
    expect(clock.state().unsaved).toBeNull();
    return { ...phone, tap };
  }

  for (const blocked of [false, true])
    test(`sign-out asks about a tap kept for another organization of the same person (blocked: ${blocked})`, async () => {
      const { signsOut, questions, client, server, session, changes } = await retainedElsewhere('stay');
      expect(await changes(ORGANIZATION)).toBe(true);
      expect(questions).toEqual([]);
      if (blocked) {
        server.me = tooOld;
        await client.checkAccess();
        expect(session.isOutdated()).toBe(true);
      }
      expect(await signsOut()).toBe(false);
      expect(questions).toEqual([{ canSave: true, organization: 'Haustechnik Muster' }]);
    });

  test('saving a retained tap writes only to its own organization and counts it there', async () => {
    const { leaving, disk, operationsOf, tap, server, session, client, clock } = await retainedElsewhere();
    disk.meddle = () => undefined;
    const counts: LeavingQuestion['counts'][] = [];
    const left = await leaving({
      scope: 'person',
      askRunning,
      askUnsaved: async () => 'save',
      ask: async (question) => (counts.push(question.counts), 'stay'),
      leave: session.signOutHere,
    });
    expect(left).toBe(false);
    expect(counts).toMatchObject([{ here: 0, elsewhere: 1 }]);
    expect(await operationsOf(anna)).toEqual([tap.operationId]);
    expect(await operationsOf(annaElsewhere)).toEqual([]);
    expect(server.sent).toEqual([]);
    expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
    await quiet();
    expect(clock.state().unsaved).toBeNull();
    expect(server.sent.map(({ operationId, organization }) => [operationId, organization])).toEqual([
      [tap.operationId, ORGANIZATION],
    ]);
  });

  test('two retained taps need two answers, and cancelling the second keeps both', async () => {
    const { clock, signsOut, questions, signIn, client, session, changes } = await retainedElsewhere(
      'stay',
      'leave',
      'stay',
      'leave',
      'leave',
    );
    expect(await clock.act(BREAK)).toBe(false);
    expect(clock.state().unsaved?.owner).toEqual(annaElsewhere);
    expect(await changes(ORGANIZATION)).toBe(false);
    expect(questions).toEqual([{ canSave: true }]);
    expect(await signsOut()).toBe(false);
    expect(questions).toHaveLength(3);
    expect(await signsOut()).toBe(true);
    expect(questions).toHaveLength(5);
    expect(session.state().status).toBe('signedOut');
    await signIn('anna');
    await quiet();
    expect(clock.state().unsaved).toBeNull();
    expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
    await quiet();
    expect(clock.state().unsaved).toBeNull();
  });

  test('saving one retained tap and giving up the other leaves only the named time on the phone', async () => {
    const { clock, disk, leaving, session, server, tap, operationsOf, signIn } = await retainedElsewhere();
    expect(await clock.act(BREAK)).toBe(false);
    expect(clock.state().unsaved?.owner).toEqual(annaElsewhere);
    disk.meddle = () => undefined;
    const left = await leaving({
      scope: 'person',
      askRunning,
      askUnsaved: async ({ organization }) => (organization === 'Haustechnik Muster' ? 'save' : 'leave'),
      ask: async () => 'leave',
      leave: session.signOutHere,
    });
    expect(left).toBe(true);
    expect(await operationsOf(anna)).toEqual([tap.operationId]);
    expect(await operationsOf(annaElsewhere)).toEqual([]);
    expect(server.sent).toEqual([]);
    await signIn('anna');
    await quiet();
    expect(clock.state().unsaved).toBeNull();
  });

  test('another person never gets the question for a retained tap', async () => {
    const { session, signsOut, questions, signIn } = await retainedElsewhere();
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.end(binding, 'expired');
    await signIn('ben');
    await quiet();
    expect(await signsOut()).toBe(true);
    expect(questions).toEqual([]);
  });

  test('stays for the return when it was made while the server was asked for the chosen organization', async () => {
    const { client, server, clock, disk, changes } = await unsavedBreak();
    disk.meddle = () => undefined;
    expect(await clock.saveAgain()).toBe(true);
    await quiet();
    expect(await changes()).toBe(true);
    const { me } = server;
    const asked = Promise.withResolvers<void>();
    server.me = async (...about) => {
      await asked.promise;
      return me(...about);
    };
    const chosen = client.chooseOrganization(OTHER_ORGANIZATION);
    disk.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
    };
    expect(await clock.act(null)).toBe(false);
    const tap = clock.state().unsaved;
    asked.resolve();
    expect(await chosen).toBe('chosen');
    expect(clock.state().unsaved).toBeNull();
    expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
    await quiet();
    expect(tap).not.toBeNull();
    expect(clock.state().unsaved).toBe(tap);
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

  test.each(['while „Jetzt senden“ waits', 'behind the open question'] as const)(
    'is asked about too when it was made %s, and only once',
    async (when) => {
      const phone = app();
      const reply = Promise.withResolvers<Reply>();
      phone.server.reply = () => reply.promise;
      await phone.signIn('anna');
      await quiet();
      expect(await phone.clock.act(BREAK)).toBe(true);
      const tapInVain = async () => {
        phone.phone.database.phone.meddle = (sql) => {
          if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
        };
        expect(await phone.clock.act(null)).toBe(false);
      };
      const asked: string[] = [];
      const waits = when === 'while „Jetzt senden“ waits';
      const left = phone.leaving({
        scope: 'person',
        askRunning,
        ask: async () => {
          asked.push('unsent');
          if (waits) return 'send';
          if (asked.length === 1) await tapInVain();
          return 'leave';
        },
        askUnsaved: async () => {
          asked.push('unsaved');
          return 'leave';
        },
        leave: phone.session.signOutHere,
      });
      await quiet();
      if (waits) {
        await tapInVain();
        reply.resolve(accepted(4));
      }
      expect(await left).toBe(true);
      expect(asked).toEqual(waits ? ['unsent', 'unsaved'] : ['unsent', 'unsaved', 'unsent']);
      expect(phone.session.state().status).toBe('signedOut');
    },
  );

  test('is asked about too when the phone still tried to store it as the sign-out began', async () => {
    const phone = app();
    await phone.signIn('anna');
    await quiet();
    phone.phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
    };
    const questions: UnsavedQuestion[] = [];
    const saved = phone.clock.act(BREAK);
    const left = phone.leaving({
      scope: 'person',
      askRunning,
      ask: nothingToAsk,
      askUnsaved: async (question) => (questions.push(question), 'stay'),
      leave: phone.session.signOutHere,
    });
    expect(await Promise.all([saved, left])).toEqual([false, false]);
    expect(questions).toEqual([{ canSave: true }]);
  });

  test('„Erneut versuchen“ holds nobody when the store never answers: it asks again after three seconds', async () => {
    const { signsOut, questions, store } = await unsavedBreak('save', 'stay');
    store.change = () => new Promise<never>(() => undefined);
    jest.useFakeTimers({ now: CONFIRMED });
    try {
      const left = signsOut();
      await quiet();
      jest.advanceTimersByTime(2999);
      await quiet();
      expect(questions).toHaveLength(1);
      jest.advanceTimersByTime(1);
      expect(await left).toBe(false);
    } finally {
      jest.useRealTimers();
    }
    expect(questions).toHaveLength(2);
  });

  describe('after a new sign-in, whose organization the server no longer names', () => {
    async function signedInAgain(...choices: UnsavedChoice[]) {
      const phone = await unsavedBreak(...choices);
      const { session, server, signIn } = phone;
      const binding = session.binding();
      if (!binding) throw new Error('Nobody is signed in.');
      session.end(binding, 'expired');
      const { me } = server;
      server.me = tooOld;
      await signIn('anna');
      await quiet();
      expect(session.binding()?.organizationId).toBeNull();
      return { ...phone, me };
    }

    test('is asked about before a sign-out, and gone once its person left in spite of it', async () => {
      const { signsOut, clock, questions, server, me, signIn } = await signedInAgain('stay', 'leave');
      expect(await signsOut()).toBe(false);
      expect(clock.state().unsaved).not.toBeNull();
      expect(await signsOut()).toBe(true);
      expect(questions).toEqual([{ canSave: true }, { canSave: true }]);
      server.me = me;
      await signIn('anna');
      await quiet();
      expect(clock.state()).toMatchObject({ unsaved: null, ready: true });
    });

    test('is not lost by a choice of its own organization, so nobody is asked', async () => {
      const { changes, clock, client, server, me, questions } = await signedInAgain();
      expect(await changes(ORGANIZATION)).toBe(true);
      server.me = me;
      expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
      await quiet();
      expect(clock.state().unsaved).not.toBeNull();
      expect(questions).toEqual([]);
    });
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
  for (const during of ['two failed counts', 'the final count'] as const)
    test(`a tap saved during ${during} gets its own question before the organization changes`, async () => {
      const { leaving, client, server, session, clock, signIn, store, operationsOf } = app();
      server.reply = () => 'cut';
      await signIn('anna');
      await quiet();
      let saved: Promise<boolean> | undefined;
      const failed = during === 'two failed counts';
      if (failed) {
        store.count = async () => {
          throw new Error('database is locked');
        };
        const { me } = server;
        server.me = async (...about) => {
          saved = clock.act(BREAK);
          await saved;
          return me(...about);
        };
      } else {
        const count = store.count;
        let counts = 0;
        store.count = async (...args) => {
          const reading = count(...args);
          if (++counts === 2) saved = clock.act(BREAK);
          return reading;
        };
      }
      const questions: LeavingQuestion[] = [];
      const ask = async (question: LeavingQuestion): Promise<LeavingChoice> => {
        questions.push(question);
        return server.asked > 1 ? 'stay' : 'leave';
      };
      const to = OTHER_ORGANIZATION;
      const result = await client.chooseOrganization(to, (leave) =>
        leaving({ scope: 'organization', to, ask, askUnsaved, leave }),
      );
      expect(await saved).toBe(true);
      expect(await operationsOf()).toHaveLength(1);
      expect(result).toBe('replaced');
      expect(session.binding()?.organizationId).toBe(ORGANIZATION);
      expect(questions.map(({ counts }) => counts)).toEqual(failed ? [null, null] : [here(1)]);
    });

  for (const before of ['empty', 'same tap', 'different tap'] as const)
    test(`the final count asks only about new taps while the server checks the choice (before: ${before})`, async () => {
      const { leaving, client, server, session, outbox, press, signIn, store, operationsOf } = app();
      server.reply = () => 'cut';
      await signIn('anna');
      const to = OTHER_ORGANIZATION;
      if (before !== 'empty') await outbox.save(press('switch', BREAK));
      const { me } = server;
      server.me = async (...about) => {
        if (before === 'different tap') await store.remove(anna, await operationsOf(), null);
        if (before !== 'same tap') await outbox.save(press('switch', BREAK));
        return me(...about);
      };
      const questions: LeavingQuestion[] = [];
      const ask = async (question: LeavingQuestion): Promise<LeavingChoice> => {
        questions.push(question);
        return server.asked > 1 ? 'stay' : 'leave';
      };
      const choice = client.chooseOrganization(to, (leave) =>
        leaving({ scope: 'organization', to, ask, askUnsaved, leave }),
      );
      const unchanged = before === 'same tap';
      expect(await choice).toBe(unchanged ? 'chosen' : 'replaced');
      expect(session.binding()?.organizationId).toBe(unchanged ? to : ORGANIZATION);
      expect(questions.map(({ counts }) => counts)).toEqual(
        before === 'different tap' ? [here(1), here(1)] : [here(1)],
      );
    });

  test('a refresh that removes the destination during the final count overrides an earlier yes', async () => {
    const { client, server, session, store, leaving, ask, questions } = await leavingPhone('leave');
    const count = store.count;
    let reads = 0;
    store.count = async (...args) => {
      if (++reads === 2) {
        const me = meOf(ANNA);
        server.me = () => Response.json({ ...me, memberships: me.memberships.slice(0, 1) });
        await client.networkReturned();
      }
      return count(...args);
    };
    const to = OTHER_ORGANIZATION;
    const result = await client.chooseOrganization(to, (leave) =>
      leaving({ scope: 'organization', to, ask, askUnsaved, leave }),
    );
    expect(result).toBe('failed');
    expect(session.binding()?.organizationId).toBe(ORGANIZATION);
    expect(session.me()?.memberships).toHaveLength(1);
    expect(questions).toHaveLength(1);
  });

  for (const during of ['switch', 'count', 'question'] as const)
    test(`membership lost during the ${during} directs the person to the office, even before an update`, async () => {
      const { client, server, leaves, questions, store } = await leavingPhone(
        during === 'question' ? removeAccess : 'stay',
        'stay',
      );
      const me = meOf(ANNA, OTHER_ORGANIZATION);
      const withoutAccess = () => Response.json({ ...me, memberships: me.memberships.slice(1) });
      async function removeAccess(): Promise<LeavingChoice> {
        server.me = withoutAccess;
        await client.checkAccess();
        return 'leave';
      }
      if (during === 'switch') server.me = withoutAccess;
      expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
      if (during === 'count') {
        const count = store.count;
        store.count = async (...args) => {
          store.count = count;
          await removeAccess();
          return count(...args);
        };
      }
      expect(await leaves()).toBe(false);
      expect(questions).toHaveLength(during === 'question' ? 2 : 1);
      const question = questions.at(-1);
      if (!question) throw new Error('The unsent time was not named.');
      for (const outdated of [false, true]) {
        const { message, propose } = leavingWords('signOut', { ...question, outdated });
        expect(message).toContain('keinen Zugriff mehr');
        expect(message).toEndWith('Kläre sie mit dem jeweiligen Büro.');
        expect(message).not.toContain('Wechsle');
        expect(propose).toBeNull();
      }
    });

  test('asks about the organization the person is in, and about no other', async () => {
    const { leaving, ask, client, questions } = await leavingPhone('leave');
    const change = (to: string) =>
      leaving({ scope: 'organization', to, ask, askUnsaved, leave: () => undefined });
    expect(await change(OTHER_ORGANIZATION)).toBe(true);
    expect(questions).toEqual([{ counts: here(1), stopped: false, outdated: false, tried: false }]);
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
  const unreadable = { counts: 'unreadable', stopped: false, outdated: false, tried: false } as const;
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
    expect(session.state()).toMatchObject({ ...signedOut, reason: 'no_membership' });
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
    const { store, device, work } = app(phone);
    expect(await failureOf(store.read(ben))).toMatchObject({ reason: 'unreadable' });
    await expectKept();
    if (phone.database.phone.file) phone.database.phone.file.damage = DAMAGES[0];
    await device.replace();
    expect(await work.held()).toEqual([]);
  });

  test('a change of organization asks too, and leaves it as it is', async () => {
    const { leaving, ask, questions, expectKept } = await damagedPhone('leave', 'stay');
    const change = { scope: 'organization', to: OTHER_ORGANIZATION } as const;
    expect(await leaving({ ...change, ask, askUnsaved, leave: () => undefined })).toBe(true);
    expect(await leaving({ ...change, ask, askUnsaved, leave: () => undefined })).toBe(false);
    const question = { counts: 'unreadable', stopped: false, outdated: false, tried: false } as const;
    expect(questions).toEqual([question, question]);
    await expectKept();
  });
});

const REPORT = 'f0000000-0000-4000-8000-000000000001';
const PHOTO = {
  documentId: 'f0000000-0000-4000-8000-000000000002',
  reportId: REPORT,
  linkId: 'f0000000-0000-4000-8000-000000000003',
  jobId: REPORT,
  fileName: 'Foto.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 3,
  takenAt: new Date(0).toISOString(),
};

test('sign-out asks again when a new photo replaces a registered one at the same count', async () => {
  const { signIn, reportStore, photoStore, leaving, session } = app();
  await signIn('anna');
  const second = 'f0000000-0000-4000-8000-000000000004';
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  await reportStore.write(anna, { reportId: REPORT, jobId: REPORT, form });
  await reportStore.write(anna, { reportId: second, jobId: REPORT, form });
  await photoStore.add(anna, PHOTO, 'file:///cache/source.jpg');
  await reportStore.release(anna, REPORT, form);
  const asked: LeavingQuestion['work'][] = [];
  const ask = async ({ work }: LeavingQuestion): Promise<LeavingChoice> => {
    asked.push(work);
    if (asked.length > 1) return 'stay';
    await photoStore.registered(anna, PHOTO.documentId);
    await photoStore.add(
      anna,
      { ...PHOTO, reportId: second, documentId: crypto.randomUUID(), linkId: crypto.randomUUID() },
      'file:///cache/second.jpg',
    );
    return 'leave';
  };
  const left = await leaving({ scope: 'person', ask, askRunning, askUnsaved, leave: session.signOutHere });
  const work: LeavingQuestion['work'] = [
    { kind: 'reports', here: 2, elsewhere: 0, sendable: 1 },
    { kind: 'photos', here: 1, elsewhere: 0, sendable: 0 },
  ];
  expect(asked).toEqual([work, work]);
  expect(left).toBe(false);
  expect(session.state().status).toBe('signedIn');
});

function refreshOnRecount(store: ReturnType<typeof app>['store'], refresh: () => Promise<void>) {
  const count = store.count;
  let reads = 0;
  store.count = async (...args) => {
    if (++reads === 2) await refresh();
    return count(...args);
  };
}

test('after losing one membership during the recount, time in two other organizations still needs both clocks', async () => {
  const { server, client, store, outbox, press, leaves, questions } = await leavingPhone('leave', 'stay');
  const { memberships } = meOf(ANNA);
  const third = crypto.randomUUID();
  const current = crypto.randomUUID();
  memberships.push(
    { organizationId: third, name: 'Kälte Muster', role: 'employee' },
    { organizationId: current, name: 'Sanitär Muster', role: 'employee' },
  );
  server.me = (userId, organizationId) => Response.json({ ...meOf(userId), organizationId, memberships });
  for (const id of [OTHER_ORGANIZATION, third]) {
    expect(await client.chooseOrganization(id)).toBe('chosen');
    expect(await outbox.save(press('switch', BREAK))).toBe('on_device');
  }
  expect(await client.chooseOrganization(current)).toBe('chosen');
  refreshOnRecount(store, async () => {
    memberships.shift();
    await client.checkAccess();
  });
  expect(await leaves()).toBe(false);
  expect(questions.map(({ counts }) => counts)).toEqual([
    { here: 0, elsewhere: 3 },
    { here: 0, elsewhere: 2, lostAccess: 1 },
  ]);
  const reachable =
    'Für mindestens eine andere Organisation warten noch Zeiten. Wechsle in die jeweilige Organisation und öffne dort die Uhr.';
  const office =
    'Für eine oder mehrere Organisationen, auf die du keinen Zugriff mehr hast, warten noch Zeiten. Kläre sie mit dem jeweiligen Büro.';
  const words = questions.map((question) => leavingWords('signOut', question, true));
  expect(words.map(({ message }) => message)).toEqual([reachable, `${reachable} ${office}`]);
  expect(words.map(({ propose }) => propose)).toEqual([null, null]);
});

test('handover asks again when the final count finds time and a report in two newly lost organizations', async () => {
  const { server, client, reportStore, store, leaves, questions } = await leavingPhone('leave', 'stay');
  const me = meOf(ANNA, OTHER_ORGANIZATION);
  const organizationId = crypto.randomUUID();
  server.me = () =>
    Response.json({
      ...me,
      memberships: [...me.memberships, { organizationId, name: 'Kälte Muster', role: 'employee' }],
    });
  expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  await reportStore.write({ ...anna, organizationId }, { reportId: REPORT, jobId: REPORT, form });
  refreshOnRecount(store, async () => {
    server.me = () => Response.json({ ...me, memberships: me.memberships.slice(1) });
    await client.checkAccess();
  });
  expect(await leaves()).toBe(false);
  const words = questions.map((question) => leavingWords('handOver', question));
  expect(words.map(({ message }) => message)).toEqual([
    'Für mindestens eine andere Organisation warten noch Zeiten und Arbeitsnachweise. Wechsle zum Senden in die jeweilige Organisation.',
    'Für eine oder mehrere Organisationen, auf die du keinen Zugriff mehr hast, warten noch Zeiten und Arbeitsnachweise. Kläre sie mit dem jeweiligen Büro.',
  ]);
  expect(words.map(({ propose }) => propose)).toEqual([null, null]);
});

test('a replacement in a lost organization needs fresh consent even at the same count', async () => {
  const { signIn, reportStore, leaving, session, server } = app();
  const me = meOf(ANNA);
  server.me = () => Response.json({ ...me, memberships: me.memberships.slice(0, 1) });
  await signIn('anna');
  const write = (reportId: string) =>
    reportStore.write(annaElsewhere, {
      reportId,
      jobId: REPORT,
      form: newReportForm(reportId, 'Auftrag 1', new Date(0), null),
    });
  await write(REPORT);
  const asked: LeavingQuestion['work'][] = [];
  const ask = async ({ work }: LeavingQuestion): Promise<LeavingChoice> => {
    asked.push(work);
    if (asked.length > 1) return 'stay';
    await reportStore.remove(annaElsewhere, REPORT);
    await write(ORGANIZATION);
    return 'leave';
  };
  expect(await leaving({ scope: 'person', ask, askRunning, askUnsaved, leave: session.signOutHere })).toBe(
    false,
  );
  const lost: LeavingQuestion['work'] = [
    { kind: 'reports', here: 0, elsewhere: 0, lostAccess: 1, sendable: 0 },
  ];
  expect(asked).toEqual([lost, lost]);
});

test('sign-out and handover ask again once for a photo saved while the report question was open', async () => {
  const { signIn, reportStore, photoStore, leaving, session } = app();
  await signIn('anna');
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  await reportStore.write(anna, { reportId: REPORT, jobId: REPORT, form });
  const asked: LeavingQuestion['work'][] = [];
  const ask = async ({ work }: LeavingQuestion): Promise<LeavingChoice> => {
    asked.push(work);
    if (asked.length === 1) await photoStore.add(anna, PHOTO, 'file:///cache/source.jpg');
    return asked.length <= 2 ? 'leave' : 'stay';
  };
  expect(await leaving({ scope: 'person', ask, askRunning, askUnsaved, leave: session.signOutHere })).toBe(
    true,
  );
  const report = { kind: 'reports', here: 1, elsewhere: 0, sendable: 0 } as const;
  expect(asked).toEqual([[report], [report, { kind: 'photos', here: 1, elsewhere: 0, sendable: 0 }]]);
  expect(session.state().status).toBe('signedOut');
});

test('a time sent during consent does not ask again about the same report', async () => {
  const { leaves, reportStore, server, questions, operationsOf } = await leavingPhone(async () => {
    await quiet();
    return 'leave' as const;
  }, 'stay');
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  await reportStore.write(anna, { reportId: REPORT, jobId: REPORT, form });
  server.reply = () => accepted(4);
  expect(await leaves()).toBe(true);
  expect(await operationsOf()).toEqual([]);
  expect(questions).toHaveLength(1);
});

test('an Arbeitsnachweis is asked about without any time, and stays on the phone for its person', async () => {
  const { signIn, reportStore, leaving, session } = app();
  await signIn('anna');
  const form = { ...newReportForm(REPORT, 'Auftrag 1', new Date(0), null), texts: { title: 'Pumpe' } };
  await reportStore.write(anna, { reportId: REPORT, jobId: REPORT, form });
  await reportStore.write(annaElsewhere, { reportId: ORGANIZATION, jobId: REPORT, form });
  const questions: LeavingQuestion[] = [];
  const ask = async (question: LeavingQuestion): Promise<LeavingChoice> => {
    questions.push(question);
    return 'leave';
  };
  const from = { ask, askUnsaved, leave: () => undefined };
  expect(await leaving({ scope: 'organization', to: OTHER_ORGANIZATION, ...from })).toBe(true);
  await reportStore.release(anna, REPORT, form);
  expect(await leaving({ scope: 'person', askRunning, ...from, leave: session.signOutHere })).toBe(true);
  expect(questions).toEqual([
    {
      counts: here(0),
      stopped: false,
      work: [{ kind: 'reports', here: 1, elsewhere: 0, sendable: 0 }],
      outdated: false,
      tried: false,
    },
    {
      counts: here(0),
      stopped: false,
      work: [{ kind: 'reports', here: 1, elsewhere: 1, sendable: 1 }],
      outdated: false,
      tried: false,
    },
  ]);
  expect(await reportStore.read(anna)).toHaveLength(1);
});

test('a change of organization asks about an Arbeitsnachweis written after the question, and only then', async () => {
  const { signIn, reportStore, leaving } = app();
  await signIn('anna');
  const write = (reportId: string) =>
    reportStore.write(anna, {
      reportId,
      jobId: REPORT,
      form: { ...newReportForm(reportId, 'Auftrag 1', new Date(0), null), texts: { title: 'Pumpe' } },
    });
  await write(REPORT);
  const asked: LeavingQuestion['work'][] = [];
  const ask = async ({ work }: LeavingQuestion): Promise<LeavingChoice> => {
    asked.push(work);
    return asked.length === 1 ? 'leave' : 'stay';
  };
  const rechecks: (() => Promise<boolean>)[] = [];
  const leave = (recheck: () => Promise<boolean>) => void rechecks.push(recheck);
  expect(await leaving({ scope: 'organization', to: OTHER_ORGANIZATION, ask, askUnsaved, leave })).toBe(true);
  expect(await rechecks[0]?.()).toBe(true);
  expect(asked).toHaveLength(1);
  await write(ORGANIZATION);
  expect(await rechecks[0]?.()).toBe(false);
  expect(asked[1]).toEqual([{ kind: 'reports', here: 2, elsewhere: 0, sendable: 0 }]);
});
