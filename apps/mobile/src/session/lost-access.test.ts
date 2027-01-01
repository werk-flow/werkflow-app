import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { FIELD_SYNC_ME_PATH } from '@werkflow/contracts/me';
import { TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import { ANSWER, WORDING } from '../customer-decisions/fixtures';
import { LAGER, LINE, newMaterialPhone, SEAL } from '../material/fixtures';
import { JOB, quiet } from '../photos/fixtures';
import { app, DONE } from '../visit-outcome/fixtures';
import { ANNA, BEN, meOf, ORGANIZATION, OTHER_ORGANIZATION } from './fixtures';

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
  const send = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!String(input).endsWith(FIELD_SYNC_ME_PATH)) return base.send(input, init);
    const headers = new Headers(init?.headers);
    const person = headers.get('authorization')?.includes('ben') ? BEN : ANNA;
    const current = memberships.get(person) ?? [];
    const named = headers.get('x-werkflow-organization');
    const organization = current.find((id) => id === named) ?? current[0];
    return organization
      ? Response.json(meOf(person, organization))
      : Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 });
  };
  return { ...base, memberships, send: Object.assign(send, { preconnect: () => undefined }) };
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
