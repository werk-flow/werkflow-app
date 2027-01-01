import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { FIELD_SYNC_ME_PATH } from '@werkflow/contracts/me';
import { TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import { createFieldSyncClient } from '../api/field-sync-client';
import { ANSWER, WORDING } from '../customer-decisions/fixtures';
import { LAGER, LINE, newMaterialPhone, SEAL } from '../material/fixtures';
import { JOB, quiet, sessionOn } from '../photos/fixtures';
import { app, DONE } from '../visit-outcome/fixtures';
import type { RefreshResult } from './auth';
import {
  ANNA,
  BEN,
  meOf,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  scriptedAuth,
  THIS_APP,
  tokensOf,
} from './fixtures';
import { watchLosses } from './losses';
import { createSession } from './session';
import { createSessionStore } from './session-store';

// Whose unsent work a lost membership stops, with every kind of it in two organizations.

const NOW = new Date('2026-12-24T09:00:00.000Z');
const SIGNED_JOB = 'c0000000-0000-4000-8000-000000000002';
const BOTH = [ORGANIZATION, OTHER_ORGANIZATION];
const KINDS = ['reports', 'photos', 'decisions', 'material', 'outcomes'];

beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

/** A phone whose server lets each person into `memberships` of theirs, as `resolveFieldSyncContext` does. */
function sharedPhone() {
  const base = newMaterialPhone();
  const memberships = new Map([
    [ANNA, BOTH],
    [BEN, BOTH],
  ]);
  const phone: {
    memberships: typeof memberships;
    /** Takes the place of the server's answer to who is there. */
    answer: (() => Response | Promise<Response>) | null;
  } = { memberships, answer: null };
  const send = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!String(input).endsWith(FIELD_SYNC_ME_PATH)) return base.send(input, init);
    if (phone.answer) return phone.answer();
    const headers = new Headers(init?.headers);
    const person = headers.get('authorization')?.includes('ben') ? BEN : ANNA;
    const current = memberships.get(person) ?? [];
    const named = headers.get('x-werkflow-organization');
    const organization = current.find((id) => id === named) ?? current[0];
    if (!organization) return Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 });
    const me = meOf(person, organization);
    return Response.json({
      ...me,
      memberships: me.memberships.filter((membership) => current.includes(membership.organizationId)),
    });
  };
  return Object.assign(phone, base, { send: Object.assign(send, { preconnect: () => undefined }) });
}
type Phone = ReturnType<typeof sharedPhone>;
type Running = ReturnType<typeof app>;

/** One piece of every kind of work, made in the organization of the session. */
async function work(running: Running) {
  const { reports } = running;
  const report = await running.draft();
  expect(await reports.finish(report)).toBe(true);
  const signed = await running.draft(SIGNED_JOB);
  signed.form.visibility = 'customer_facing';
  expect(await reports.write(signed)).toBe(true);
  const preview = await reports.decisions.preview(signed, WORDING);
  const capture = preview?.capture({ ...ANSWER, decision: 'customer_refused' }, null);
  expect(await capture?.save()).toBe('on_device');
  await running.book('take', LINE);
  // Held behind the take on its line, so it is not in the box.
  await running.book('use', LINE);
  await running.report(DONE);
  await running.endClock();
}

/** Anna's and Ben's work in both organizations. Nothing of it reached the server, and Anna is in the second one. */
async function unsentInBoth() {
  const phone = sharedPhone();
  phone.server.reply = () => 'cut';
  const running = app(phone);
  for (const person of ['ben', 'anna'] as const) {
    await running.signIn(person);
    await work(running);
    expect(await running.client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
    await quiet();
    await work(running);
    if (person === 'ben') running.session.signOutHere();
    await quiet();
  }
  return { phone, running };
}

const rowsSchema = z.array(z.object({ kind: z.string(), stands: z.string(), pieces: z.number() }));
/** What the phone holds of a person in an organization, by kind: how it stands, and how many. */
async function held({ device }: Running, userId: string, organizationId: string) {
  const mine = 'WHERE user_id=?1 AND organization_id=?2';
  const rows = await device.useAfterRefusals((db) =>
    db.all(
      `SELECT kind, stands, count(*) AS pieces FROM (
        SELECT 'reports' AS kind, state || coalesce(' ' || reason, '') AS stands FROM reports ${mine}
        UNION ALL SELECT 'photos', 'kept' FROM photos ${mine}
        UNION ALL SELECT 'decisions', iif(lost_at IS NULL, 'open', 'lost') FROM customer_decisions ${mine}
        UNION ALL SELECT 'material', state || coalesce(' ' || reason, '') FROM material_bookings ${mine}
        UNION ALL SELECT 'outcomes', state || coalesce(' ' || reason, '') FROM visit_outcomes ${mine}
        UNION ALL SELECT 'time', 'kept' FROM time_events ${mine}
      ) GROUP BY kind, stands ORDER BY kind, stands`,
      [userId, organizationId],
    ),
  );
  return rowsSchema.parse(rows).map(({ kind, stands, pieces }) => `${pieces} ${kind} ${stands}`);
}
const TIME = '1 time kept';
const OPEN = [
  '1 decisions open',
  '1 material held',
  '1 material waiting',
  '1 outcomes saved',
  '2 photos kept',
  '2 reports ready',
  TIME,
];
const LOST = [
  '1 decisions lost',
  '2 material refused forbidden',
  '1 outcomes stopped forbidden',
  '2 photos kept',
  '2 reports stopped forbidden',
  TIME,
];

/** What the server got of a person, without their time: that stays theirs and goes when they are back. */
const sentOf = ({ server }: Phone, userId: string, organizationId: string) =>
  server.envelopes.filter(
    (envelope) =>
      envelope.actorUserId === userId &&
      envelope.organizationId === organizationId &&
      envelope.kind !== TIME_TRANSITION_KIND,
  );

/** Anna is let in again, with signal, and opens each of her organizations. */
async function backInBoth(phone: Phone): Promise<Running> {
  phone.memberships.set(ANNA, BOTH);
  phone.server.reply = () => undefined;
  const running = app(phone);
  await running.signIn('anna');
  await running.send();
  await quiet();
  expect(await running.client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
  await running.send();
  await quiet();
  return running;
}

/** The server names no organization for Anna any more, and the app asks it. */
async function loseEverything(phone: Phone, running: Running): Promise<void> {
  phone.memberships.set(ANNA, []);
  await running.client.checkAccess();
  await quiet();
}

/** The form of a take that makes its line. */
const take = ({ material }: Running) =>
  material.begin({
    jobId: JOB,
    jobLabel: 'Auftrag 1',
    action: 'take',
    lineId: null,
    article: SEAL,
    replaces: null,
  });

test.each(['at once', 'after a restart, because the database was full'])(
  'without any membership the work of every organization is lost %s, and only of that person',
  async (applied) => {
    const { phone, running } = await unsentInBoth();
    for (const id of BOTH) expect(await held(running, ANNA, id)).toEqual(OPEN);
    if (applied !== 'at once')
      phone.database.phone.meddle = (sql) => {
        if (/^\s*(UPDATE|DELETE|INSERT)/.test(sql)) throw new Error('database or disk is full');
      };
    await loseEverything(phone, running);
    expect(running.session.state()).toMatchObject({ status: 'signedOut' });
    if (applied !== 'at once') expect(await phone.database.parts.readRefusals()).toContain(ANNA);
    phone.database.phone.meddle = () => undefined;

    const next = applied === 'at once' ? running : app(phone);
    for (const id of BOTH) {
      expect(await held(next, ANNA, id)).toEqual(LOST);
      expect(await held(next, BEN, id)).toEqual(OPEN);
    }
    expect(await phone.database.parts.readRefusals()).toBeNull();

    // Nothing of it goes out when both organizations take her back.
    const back = await backInBoth(phone);
    for (const id of BOTH) expect(sentOf(phone, ANNA, id)).toEqual([]);

    // Seven days after the refusal it leaves the phone, whoever uses it. Time and Ben's work stay.
    phone.server.reply = () => 'cut';
    back.session.signOutHere();
    await quiet();
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS - 1));
    const before = app(phone);
    await quiet();
    for (const id of BOTH)
      expect((await held(before, ANNA, id)).filter((row) => row !== TIME)).toEqual(
        LOST.filter((row) => row !== TIME),
      );
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS));
    const after = app(phone);
    await quiet();
    for (const id of BOTH) {
      expect((await held(after, ANNA, id)).filter((row) => row !== TIME)).toEqual([]);
      expect(await held(after, BEN, id)).toEqual(OPEN);
    }
    expect(phone.disk.kept.size).toBe(4);
  },
);

test('unsent time of every organization outlives the membership and its person still sees it', async () => {
  const { phone, running } = await unsentInBoth();
  await loseEverything(phone, running);
  setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS));
  phone.memberships.set(ANNA, BOTH);
  const next = app(phone);
  await next.signIn('anna');
  for (const organizationId of BOTH)
    expect(await next.unsent.count({ userId: ANNA, organizationId })).toMatchObject([
      { kind: 'time', here: 1, elsewhere: 1 },
    ]);
});

test('one lost membership of two stops the work of that organization alone, and the other’s goes out', async () => {
  const { phone, running } = await unsentInBoth();
  phone.memberships.set(ANNA, [ORGANIZATION]);
  await running.client.checkAccess();
  await quiet();
  expect(running.session.state()).toMatchObject({ status: 'signedOut' });
  expect(await held(running, ANNA, OTHER_ORGANIZATION)).toEqual(LOST);
  expect(await held(running, ANNA, ORGANIZATION)).toEqual(OPEN);

  const next = await backInBoth(phone);
  expect(sentOf(phone, ANNA, OTHER_ORGANIZATION)).toEqual([]);
  // Two photos, two reports, a decision, two bookings and how the visit ended.
  expect(sentOf(phone, ANNA, ORGANIZATION)).toHaveLength(8);
  const left = await next.unsent.count({ userId: ANNA, organizationId: ORGANIZATION }, 'organization');
  expect(left.filter(({ kind }) => KINDS.includes(kind))).toEqual([]);
});

describe('an organization that is not open', () => {
  /** Anna is in the second organization, and only the first one removes her. */
  const loseTheOther = (phone: Phone) => void phone.memberships.set(ANNA, [OTHER_ORGANIZATION]);
  const check = async ({ client }: Running) => {
    await client.checkAccess();
    await quiet();
  };
  const choose = async ({ client }: Running, organizationId: string) => {
    expect(await client.chooseOrganization(organizationId)).toBe('chosen');
    await quiet();
  };
  const restart = async (phone: Phone): Promise<Running> => {
    const next = app(phone);
    await next.session.restore();
    return next;
  };

  test.each([
    'at once',
    'from the first answer after a restart',
    'after a restart, as the database was full',
  ])('its work is lost %s, and the open one’s goes out in the same session', async (applied) => {
    const { phone, running } = await unsentInBoth();
    loseTheOther(phone);
    let next = running;
    if (applied.startsWith('from')) {
      // An app version from before this rule had the same list and stopped nothing.
      const old = sessionOn(phone);
      await old.session.restore();
      await old.client.checkAccess();
      await quiet();
      next = await restart(phone);
      expect(await held(next, ANNA, ORGANIZATION)).toEqual(OPEN);
      await check(next);
    } else if (applied === 'at once') await check(next);
    else {
      phone.database.phone.meddle = (sql) => {
        if (/^\s*(UPDATE|DELETE|INSERT)/.test(sql)) throw new Error('database or disk is full');
      };
      await check(next);
      expect(await phone.database.parts.readRefusals()).toContain(ORGANIZATION);
      phone.database.phone.meddle = () => undefined;
      next = await restart(phone);
    }
    expect(await held(next, ANNA, ORGANIZATION)).toEqual(LOST);
    expect(await held(next, ANNA, OTHER_ORGANIZATION)).toEqual(OPEN);
    for (const id of BOTH) expect(await held(next, BEN, id)).toEqual(OPEN);
    expect(await phone.database.parts.readRefusals()).toBeNull();

    phone.server.reply = () => undefined;
    await check(next);
    await next.send();
    await quiet();
    expect(next.session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    expect(sentOf(phone, ANNA, OTHER_ORGANIZATION)).toHaveLength(8);

    // Nothing of it goes out when the organization takes her back.
    phone.memberships.set(ANNA, BOTH);
    await choose(next, ORGANIZATION);
    await next.send();
    await quiet();
    expect(sentOf(phone, ANNA, ORGANIZATION)).toEqual([]);
    expect((await held(next, ANNA, ORGANIZATION)).filter((row) => row !== TIME)).toEqual(
      LOST.filter((row) => row !== TIME),
    );
  });

  test('its work leaves the phone seven days later, but for unsent time and another person’s work', async () => {
    const { phone, running } = await unsentInBoth();
    loseTheOther(phone);
    await check(running);
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS - 1));
    await running.comeBack();
    expect(await held(running, ANNA, ORGANIZATION)).toEqual(LOST);
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS));
    await running.comeBack();
    expect(await held(running, ANNA, ORGANIZATION)).toEqual([TIME]);
    expect(await held(running, BEN, ORGANIZATION)).toEqual(OPEN);
  });

  test.each<[string, () => Response]>([
    [
      'no signal',
      () => {
        throw new Error('no connection');
      },
    ],
    ['a fault of the server', () => Response.json({}, { status: 503 })],
    ['an unreadable answer', () => Response.json({ userId: ANNA, organizationId: OTHER_ORGANIZATION })],
    ['another person’s answer', () => Response.json({ ...meOf(BEN, OTHER_ORGANIZATION), memberships: [] })],
    [
      'a list without its own organization',
      () => Response.json({ ...meOf(ANNA, OTHER_ORGANIZATION), memberships: [] }),
    ],
    [
      'another organization that its own list lacks',
      () => {
        const me = meOf(ANNA, ORGANIZATION);
        const memberships = me.memberships.filter((one) => one.organizationId === OTHER_ORGANIZATION);
        return Response.json({ ...me, memberships });
      },
    ],
  ])('%s stops nothing, also when the phone last heard of one organization', async (_, answer) => {
    const { phone } = await unsentInBoth();
    loseTheOther(phone);
    const old = sessionOn(phone);
    await old.session.restore();
    await old.client.checkAccess();
    await quiet();
    phone.answer = answer;
    const next = await restart(phone);
    await check(next);
    for (const id of BOTH) expect(await held(next, ANNA, id)).toEqual(OPEN);
    expect(next.session.state()).toMatchObject({ status: 'signedIn' });
  });

  const TABLES = ['reports', 'customer_decisions', 'material_bookings', 'visit_outcomes'];
  test.each([
    ['reports', '2 reports stopped forbidden'],
    ['customer_decisions', '1 decisions lost'],
    ['material_bookings', '2 material refused forbidden'],
    ['visit_outcomes', '1 outcomes stopped forbidden'],
  ])('it is found by its %s alone', async (kind, lost) => {
    const { phone, running } = await unsentInBoth();
    await running.device.use(async (db) => {
      for (const table of TABLES)
        if (table !== kind)
          await db.run(`DELETE FROM ${table} WHERE user_id=? AND organization_id=?`, [ANNA, ORGANIZATION]);
    });
    loseTheOther(phone);
    await check(running);
    const left = await held(running, ANNA, ORGANIZATION);
    expect(left.filter((row) => row !== TIME && !row.includes('photos'))).toEqual([lost]);
  });

  test.each([
    ['the next comparison', /json_each\(\?\)/],
    ['all that follows', /./],
  ])('a loss found before the store locks %s stays found after a restart', async (_, locked) => {
    const { phone, running } = await unsentInBoth();
    loseTheOther(phone);
    phone.database.phone.meddle = () => {
      throw new Error('database is locked');
    };
    await check(running);
    phone.memberships.set(ANNA, BOTH);
    let comparisons = 0;
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('json_each(?)')) comparisons += 1;
      if (comparisons > 1 && locked.test(sql)) throw new Error('database is locked');
    };
    await check(running);
    expect(comparisons).toBeGreaterThan(1);
    phone.database.phone.meddle = () => undefined;
    const next = await restart(phone);
    await check(next);
    expect(await held(next, ANNA, ORGANIZATION)).toEqual(LOST);
    expect(await held(next, ANNA, OTHER_ORGANIZATION)).toEqual(OPEN);
  });

  const onlySecond = () => {
    const me = meOf(ANNA, OTHER_ORGANIZATION);
    const memberships = me.memberships.filter((one) => one.organizationId === OTHER_ORGANIZATION);
    return Response.json({ ...me, memberships });
  };

  test('a choice it refuses stops its work, although the phone hears nothing more before the return', async () => {
    const { phone, running } = await unsentInBoth();
    const answers = [onlySecond()];
    phone.answer = () => {
      const answer = answers.shift();
      if (!answer) throw new Error('no connection');
      return answer;
    };
    expect(await running.client.chooseOrganization(ORGANIZATION)).toBe('failed');
    await quiet();
    expect(await held(running, ANNA, ORGANIZATION)).toEqual(LOST);
    expect(await held(running, ANNA, OTHER_ORGANIZATION)).toEqual(OPEN);
  });

  test('a choice stops the work of the organization she left, although she would stay at the final count', async () => {
    const { phone, running } = await unsentInBoth();
    phone.memberships.set(ANNA, [ORGANIZATION]);
    await running.client.chooseOrganization(ORGANIZATION, async (leave) => {
      leave(async () => false);
      return true;
    });
    await quiet();
    expect(await held(running, ANNA, OTHER_ORGANIZATION)).toEqual(LOST);
    expect(await held(running, ANNA, ORGANIZATION)).toEqual(OPEN);
  });

  test('an answer from before a newer confirmation stops no work', async () => {
    const { phone, running } = await unsentInBoth();
    const me = meOf(ANNA, ORGANIZATION);
    const memberships = me.memberships.filter((one) => one.organizationId === ORGANIZATION);
    const late = Promise.withResolvers<Response>();
    phone.answer = () => late.promise;
    const choice = running.client.chooseOrganization(ORGANIZATION);
    await quiet();
    phone.answer = null;
    await check(running);
    late.resolve(Response.json({ ...me, memberships }));
    expect(await choice).toBe('chosen');
    await quiet();
    for (const id of BOTH) expect(await held(running, ANNA, id)).toEqual(OPEN);
  });

  test.each(['alone', 'with a check still running'])(
    'a replaced choice overtaken by a confirmation asks once more %s and stops only the lost work',
    async (timing) => {
      const { phone, running } = await unsentInBoth();
      const late = Promise.withResolvers<Response>();
      phone.answer = () => late.promise;
      const choice = running.client.chooseOrganization(ORGANIZATION);
      await quiet();
      phone.answer = null;
      await check(running);
      await choose(running, OTHER_ORGANIZATION);

      const older = Promise.withResolvers<Response>();
      phone.answer = () => older.promise;
      const pending = timing === 'alone' ? null : running.client.checkAccess();
      await quiet();
      const fresh = Promise.withResolvers<Response>();
      let requests = 0;
      phone.answer = () => {
        requests += 1;
        return fresh.promise;
      };
      late.resolve(onlySecond());
      expect(await choice).toBe('replaced');
      older.resolve(Response.json(meOf(ANNA, OTHER_ORGANIZATION)));
      await pending;
      await quiet();
      expect(requests).toBe(1);
      expect(await held(running, ANNA, ORGANIZATION)).toEqual(OPEN);
      fresh.resolve(onlySecond());
      await quiet();
      expect(requests).toBe(1);
      expect(running.session.binding()?.organizationId).toBe(OTHER_ORGANIZATION);
      expect(await held(running, ANNA, ORGANIZATION)).toEqual(LOST);
      expect(await held(running, ANNA, OTHER_ORGANIZATION)).toEqual(OPEN);

      phone.answer = null;
      phone.server.reply = () => undefined;
      await choose(running, ORGANIZATION);
      await running.send();
      await quiet();
      expect(sentOf(phone, ANNA, ORGANIZATION)).toEqual([]);
    },
  );

  test.each(['check', 'choice'])(
    'a %s repeated after the return during renewal stops lost work without a third request',
    async (action) => {
      const { phone, running } = await unsentInBoth();
      const renewal = Promise.withResolvers<RefreshResult>();
      const { auth, calls } = scriptedAuth({ refresh: () => renewal.promise });
      const session = createSession({ store: createSessionStore(phone.vault), auth });
      await session.restore();
      watchLosses(session, (loss) => {
        if ('memberships' in loss) void running.device.revokeUnlisted(loss);
      });
      const client = createFieldSyncClient({
        session,
        app: THIS_APP,
        backendUrl: 'https://server.example.test',
        send: phone.send,
      });
      let requests = 0;
      phone.answer = () => {
        requests += 1;
        if (requests === 1)
          return Response.json({ outcome: 'retry', code: 'unauthenticated' }, { status: 401 });
        if (requests === 2) return onlySecond();
        throw new Error('no connection');
      };
      const pending = action === 'check' ? client.checkAccess() : client.chooseOrganization(ORGANIZATION);
      await quiet();
      expect(calls).toEqual(['refresh refresh-anna']);
      session.setForeground(false);
      session.setForeground(true);
      renewal.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
      await pending;
      await quiet();
      expect(requests).toBe(2);
      expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
      expect(await held(running, ANNA, ORGANIZATION)).toEqual(LOST);
      expect(await held(running, ANNA, OTHER_ORGANIZATION)).toEqual(OPEN);
    },
  );

  test('a loss the store could not look at stops the work although the organization takes her back first', async () => {
    const { phone, running } = await unsentInBoth();
    loseTheOther(phone);
    phone.database.phone.meddle = () => {
      throw new Error('database is locked');
    };
    await check(running);
    phone.database.phone.meddle = () => undefined;
    phone.memberships.set(ANNA, BOTH);
    phone.server.reply = () => undefined;
    await choose(running, ORGANIZATION);
    await running.send();
    await quiet();
    expect(sentOf(phone, ANNA, ORGANIZATION)).toEqual([]);
  });

  test.each(['a check', 'the choice of the other one'])(
    'what was open in it saves nothing after %s, and what its person opens after the return does',
    async (told) => {
      const phone = sharedPhone();
      phone.server.reply = () => 'cut';
      const running = app(phone);
      await running.signIn('anna');
      const booking = take(running);
      const outcome = running.visitOutcomes.press(DONE);
      const signed = await running.draft(SIGNED_JOB);
      signed.form.visibility = 'customer_facing';
      expect(await running.reports.write(signed)).toBe(true);
      const preview = await running.reports.decisions.preview(signed, WORDING);
      const decision = preview?.capture({ ...ANSWER, decision: 'customer_refused' }, null);
      phone.database.phone.meddle = (sql) => {
        if (sql.startsWith('INSERT INTO reports')) throw new Error('database or disk is full');
      };
      const typed = running.reports.start({ jobId: JOB, jobLabel: 'Auftrag 1', startedAt: null });
      if (!booking || !outcome || !decision || !typed) throw new Error('Nobody is signed in.');
      typed.form.texts = { title: 'Nur im Speicher' };
      expect(await running.reports.write(typed)).toBe(false);
      phone.database.phone.meddle = () => undefined;

      if (told === 'a check') await choose(running, OTHER_ORGANIZATION);
      loseTheOther(phone);
      if (told === 'a check') await check(running);
      else await choose(running, OTHER_ORGANIZATION);
      const saveAll = async () => [
        await running.material.save(booking, { quantity: 1, place: LAGER, note: '' }),
        await running.visitOutcomes.save(outcome, null),
        await decision.save(),
        (await running.reports.addPhotos(signed, [running.cached()])).problem,
        await running.reports.write(typed),
      ];
      const refused = ['not_saved', 'not_saved', 'not_saved', 'not_saved', false];
      expect(await saveAll()).toEqual<unknown>(refused);
      phone.memberships.set(ANNA, BOTH);
      await choose(running, ORGANIZATION);
      expect(await saveAll()).toEqual<unknown>(refused);
      expect(phone.disk.cache.size).toBe(0);
      expect(await held(running, ANNA, ORGANIZATION)).toEqual([
        '1 photos kept',
        '1 reports stopped forbidden',
      ]);

      await running.book('take', LINE);
      await running.report(DONE);
      await running.draft();
      expect(await held(running, ANNA, ORGANIZATION)).toEqual([
        '1 material waiting',
        '1 outcomes saved',
        '2 photos kept',
        '1 reports draft',
        '1 reports stopped forbidden',
      ]);
    },
  );
});

test('a booking made after the return goes out past the lost bookings on its line', async () => {
  const { phone, running } = await unsentInBoth();
  await loseEverything(phone, running);
  const back = await backInBoth(phone);
  const use = await back.book('use', LINE);
  const sent = () => sentOf(phone, ANNA, OTHER_ORGANIZATION).map(({ operationId }) => operationId);
  expect(sent()).toEqual([use]);
  setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS));
  await back.comeBack();
  expect(back.material.state().bookings.filter(({ state }) => state === 'refused')).toEqual([]);
  expect(sent()).toEqual([use]);
});

test.each(['by hand', 'by time'])(
  'a take of a new line that was lost takes nothing with it when it is deleted %s',
  async (deleted) => {
    const phone = sharedPhone();
    phone.memberships.set(ANNA, [ORGANIZATION]);
    // The server books the take, and its answer is lost.
    phone.material.reply = () => 'lost';
    const running = app(phone);
    await running.signIn('anna');
    const begun = take(running);
    if (!begun) throw new Error('Nobody is signed in.');
    await running.material.save(begun, { quantity: 2, place: LAGER, note: '' });
    await quiet();
    await loseEverything(phone, running);

    phone.memberships.set(ANNA, [ORGANIZATION]);
    phone.server.reply = () => 'cut';
    await running.signIn('anna');
    const use = await running.book('use', begun.lineId);
    const shown = running.material.state().bookings;
    expect(shown.map(({ action, state }) => [action, state])).toEqual([
      ['take', 'refused'],
      ['use', 'waiting'],
    ]);
    const [lost] = shown;
    if (!lost) throw new Error('No lost take.');
    if (deleted === 'by hand') expect(await running.material.remove(lost.operationId)).toBe(true);
    else {
      setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS));
      await running.comeBack();
    }
    expect(running.material.state().bookings).toMatchObject([{ operationId: use, state: 'waiting' }]);
  },
);

describe('what was open when the membership was lost', () => {
  const start = ({ reports }: Running, title: string, jobId = JOB) => {
    const report = reports.start({ jobId, jobLabel: 'Auftrag 1', startedAt: null });
    if (!report) throw new Error('Nobody is signed in.');
    report.form.texts = { title };
    return report;
  };
  const fullFor = (phone: Phone) =>
    void (phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('INSERT INTO reports')) throw new Error('database or disk is full');
    });
  const reportsOf = async (running: Running, userId = ANNA, organizationId = ORGANIZATION) =>
    (await held(running, userId, organizationId)).filter((row) => row.includes('reports'));

  test('text the full store did not take never becomes a report again', async () => {
    const phone = sharedPhone();
    const running = app(phone);
    await running.signIn('anna');
    fullFor(phone);
    const typed = start(running, 'Nur im Speicher');
    const pictured = start(running, 'Mit Foto', SIGNED_JOB);
    expect(await running.reports.write(typed)).toBe(false);
    expect((await running.reports.addPhotos(pictured, [running.cached()])).left).toHaveLength(1);
    await loseEverything(phone, running);
    phone.database.phone.meddle = () => undefined;
    // The picker's original goes too.
    expect(phone.disk.cache.size).toBe(0);

    phone.memberships.set(ANNA, BOTH);
    await running.signIn('anna');
    for (const { jobId, reportId } of [typed, pictured])
      expect(running.reports.opening({ jobId, jobLabel: 'Auftrag 1', startedAt: null })?.reportId).not.toBe(
        reportId,
      );
    for (const late of [typed, pictured]) expect(await running.reports.write(late)).toBe(false);
    expect((await running.reports.addPhotos(pictured, [running.cached()])).problem).toBe('not_saved');
    expect(await reportsOf(running)).toEqual([]);
  });

  test.each(['lost', 'deleted'])(
    'a picker that answers once its report is %s leaves no original',
    async (end) => {
      const phone = sharedPhone();
      const running = app(phone);
      await running.signIn('anna');
      const report = start(running, 'Kamera offen');
      report.form.picking = true;
      expect(await running.reports.write(report)).toBe(true);
      if (end === 'lost') await loseEverything(phone, running);
      else expect(await running.reports.remove(report.reportId)).toBe(true);
      const late = await running.reports.addPhotos(report, [running.cached()], true);
      expect(late).toEqual({ problem: 'not_saved', left: [] });
      expect(phone.disk.cache.size).toBe(0);
    },
  );

  test('a store that is full at the import and at the loss leaves no original', async () => {
    const phone = sharedPhone();
    const running = app(phone);
    await running.signIn('anna');
    const report = start(running, 'Kein Platz');
    expect(await running.reports.write(report)).toBe(true);
    phone.database.phone.meddle = (sql) => {
      if (/^(INSERT|UPDATE|DELETE)/.test(sql)) throw new Error('database or disk is full');
    };
    expect((await running.reports.addPhotos(report, [running.cached()])).left).toHaveLength(1);
    await loseEverything(phone, running);
    expect(phone.disk.cache.size).toBe(0);
  });

  test('a picture refused while its report is being deleted leaves the import that the report keeps', async () => {
    const phone = sharedPhone();
    const running = app(phone);
    await running.signIn('anna');
    const report = start(running, 'Bleibt');
    expect(await running.reports.write(report)).toBe(true);
    const full = (sql: string) => {
      if (sql.startsWith('INSERT OR IGNORE INTO photo_cleanup')) throw new Error('database or disk is full');
    };
    phone.database.phone.meddle = full;
    const { left } = await running.reports.addPhotos(report, [running.cached()]);
    const removed = running.reports.remove(report.reportId);
    expect((await running.reports.savePhotos(left)).problem).toBe('not_saved');
    expect(await removed).toBe(false);
    expect(phone.disk.cache.size).toBe(1);
    phone.database.phone.meddle = () => undefined;
    expect(await running.reports.savePhotos(left)).toEqual({ problem: null, left: [] });
  });

  test('text still queued behind a failed write makes no report', async () => {
    const phone = sharedPhone();
    const running = app(phone);
    await running.signIn('anna');
    const binding = running.session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    let failed = false;
    phone.database.phone.meddle = (sql) => {
      if (failed || !sql.startsWith('INSERT INTO reports')) return;
      failed = true;
      running.session.end(binding, 'no_membership');
      throw new Error('database or disk is full');
    };
    const written = await Promise.all([
      running.reports.write(start(running, 'Zuerst')),
      running.reports.write(start(running, 'Dahinter', SIGNED_JOB)),
    ]);
    await quiet();
    expect(written).toEqual([false, false]);
    expect(await reportsOf(running)).toEqual([]);
  });

  test('text of another person and of a remaining organization stays', async () => {
    const phone = sharedPhone();
    const running = app(phone);
    fullFor(phone);
    await running.signIn('ben');
    const bens = start(running, 'Von Ben');
    await running.reports.write(bens);
    running.session.signOutHere();
    await running.signIn('anna');
    const annas = start(running, 'Von Anna');
    await running.reports.write(annas);
    const booking = take(running);
    if (!booking) throw new Error('Nobody is signed in.');
    expect(await running.client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
    phone.memberships.set(ANNA, [ORGANIZATION]);
    await running.client.checkAccess();
    await quiet();
    phone.database.phone.meddle = () => undefined;
    expect(await running.reports.write(annas)).toBe(true);
    expect(await reportsOf(running)).toEqual(['1 reports draft']);
    expect(await running.material.save(booking, { quantity: 1, place: LAGER, note: '' })).toBe('on_device');

    await running.signIn('anna');
    await loseEverything(phone, running);
    expect(await running.reports.write(bens)).toBe(true);
    expect(await reportsOf(running, BEN)).toEqual(['1 reports draft']);
  });

  test('a form saves nothing after the loss, not even once its person is back', async () => {
    const phone = sharedPhone();
    phone.server.reply = () => 'cut';
    const running = app(phone);
    await running.signIn('anna');
    const booking = take(running);
    const outcome = running.visitOutcomes.press(DONE);
    const signed = await running.draft(SIGNED_JOB);
    signed.form.visibility = 'customer_facing';
    expect(await running.reports.write(signed)).toBe(true);
    const preview = await running.reports.decisions.preview(signed, WORDING);
    const decision = preview?.capture({ ...ANSWER, decision: 'customer_refused' }, null);
    if (!booking || !outcome || !decision) throw new Error('Nobody is signed in.');
    const saveAll = async () => [
      await running.material.save(booking, { quantity: 1, place: LAGER, note: '' }),
      await running.visitOutcomes.save(outcome, null),
      await decision.save(),
      (await running.reports.addPhotos(signed, [running.cached()])).problem,
    ];
    await loseEverything(phone, running);
    const refused = ['not_saved', 'not_saved', 'not_saved', 'not_saved'];
    expect(await saveAll()).toEqual<unknown>(refused);
    phone.memberships.set(ANNA, BOTH);
    await running.signIn('anna');
    expect(await saveAll()).toEqual<unknown>(refused);
    expect(await held(running, ANNA, ORGANIZATION)).toEqual(['1 photos kept', '1 reports stopped forbidden']);
  });
});
