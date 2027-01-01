import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { createOutboxStore } from '../outbox/outbox-store';
import { createUnsentWork } from '../outbox/unsent-work';
import { meOf, OTHER_ORGANIZATION } from '../session/fixtures';
import { refusal } from '../material-messages';
import { anna, ben, JOB, quiet } from '../photos/fixtures';
import { app, LAGER, LINE, newMaterialPhone, offlinePhone, PIPE, SEAL } from './fixtures';

beforeEach(() => void setSystemTime(new Date('2026-12-24T12:00:00.000Z')));
afterEach(() => void setSystemTime());

const refused = (code: string, outcome = 'conflict') => ({ outcome, code });
/** The same phone after the app ended and started again. */
async function restarted(phone: ReturnType<typeof newMaterialPhone>) {
  const running = app(phone);
  await running.session.restore();
  await running.client.checkAccess();
  await quiet();
  return running;
}

describe('a booking', () => {
  test('made without signal survives a restart and is booked once, also when an answer is lost', async () => {
    const first = await offlinePhone();
    await first.save(first.begin('take'), 3);
    await first.save(first.begin('use'), 2);
    // The use stands on the take, so only the take lies in the box.
    expect(first.held()).toEqual(['take waiting', 'use held']);
    expect(await first.box.read(anna)).toHaveLength(1);

    const { phone } = first;
    phone.material.offline = false;
    phone.material.reply = () => 'lost';
    const second = await restarted(phone);
    expect(second.held()).toEqual(['take waiting', 'use held']);
    phone.material.reply = () => undefined;
    await second.comeBack();
    expect(second.booked()).toEqual(['take', 'use']);
    expect(second.held()).toEqual([]);
    expect(await second.box.read(anna)).toEqual([]);
  });

  test('saved twice by two taps on the same form is one booking', async () => {
    const { begin, save, held } = await offlinePhone();
    const draft = begin('take');
    expect(await Promise.all([save(draft), save(draft)])).toEqual(['on_device', 'on_device']);
    expect(held()).toEqual(['take waiting']);
  });

  test('takes nothing but the article from what its form was opened with', async () => {
    const { begin, save, store } = await offlinePhone();
    const first = begin('take');
    await save(first);
    const [old] = await store.read(anna);
    if (!old) throw new Error('Nothing is stored.');
    const second = begin('take', { article: old });
    await save(second);
    expect((await store.read(anna)).map(({ operationId }) => operationId)).toEqual([
      first.operationId,
      second.operationId,
    ]);
  });

  test('and its operation are stored together or not at all, and the form can save it again', async () => {
    const { phone, begin, save, store, box } = await offlinePhone();
    const draft = begin('take');
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO operations')) throw new Error('disk full');
    };
    expect(await save(draft)).toBe('not_saved');
    phone.database.phone.meddle = () => undefined;
    expect([await store.read(anna), await box.read(anna)]).toEqual([[], []]);
    expect(await save(draft)).toBe('on_device');
    expect(await box.read(anna)).toHaveLength(1);
  });

  test('stays its person’s and its organization’s, and no sign-out deletes it', async () => {
    const { begin, save, held, session, signIn, store, booked, phone } = await offlinePhone();
    await save(begin('take'));
    session.signOutHere();
    await quiet();
    phone.material.offline = false;
    await signIn('ben');
    expect([held(), booked()]).toEqual([[], []]);
    session.signOutHere();
    await quiet();
    phone.material.reply = () => 'cut';
    await signIn('anna');
    expect(held()).toEqual(['take waiting']);
    expect(await store.read({ ...anna, organizationId: OTHER_ORGANIZATION })).toEqual([]);
  });

  test('stands beside the server’s quantities until the pack was read after it', async () => {
    const { phone, begin, save, held, online } = await offlinePhone();
    await save(begin('take'));
    phone.material.pack = 'failed';
    await online();
    expect(held()).toEqual(['take recorded']);
    phone.material.pack = 'ok';
    await online();
    expect(held()).toEqual([]);
  });
});

describe('a refused take', () => {
  /** A take that makes its line, with a use on it, after the server refused the take. */
  async function refusedTake(code = 'version_conflict', lineId: string | null = null) {
    const running = await offlinePhone();
    const take = running.begin('take', { lineId });
    await running.save(take, 3);
    await running.save(running.begin('use', { lineId: take.lineId }), 2);
    running.phone.material.reply = ({ action }) => (action === 'take' ? refused(code) : undefined);
    await running.online();
    running.phone.material.reply = () => undefined;
    return { ...running, take };
  }

  test('stays with its reason and holds back what stands on it, and the pack is read again', async () => {
    const { held, booked, box, phone } = await refusedTake('office_changed');
    expect(held()).toEqual(['take refused office_changed', 'use held']);
    expect(booked()).toEqual([]);
    expect(await box.read(anna)).toEqual([]);
    expect(phone.material.reads).toContain('pack');
  });

  test('made anew goes out under new ids, and what stands on it follows to the new line', async () => {
    const { take, begin, save, booked, held, phone } = await refusedTake('idempotency_conflict');
    const anew = begin('take', { lineId: null, replaces: take.operationId });
    await save(anew, 1);
    await quiet();
    expect(booked()).toEqual(['take', 'use']);
    expect([...phone.material.booked.values()].map(({ lineId }) => lineId)).toEqual([
      anew.lineId,
      anew.lineId,
    ]);
    expect(anew.lineId).not.toBe(take.lineId);
    expect(held()).toEqual([]);
  });

  test('that would have made its line takes with it what stands on it when it is deleted', async () => {
    const { take, material, booked, held } = await refusedTake();
    expect(await material.remove(take.operationId)).toBe(true);
    await quiet();
    expect([held(), booked()]).toEqual([[], []]);
  });

  test('on a line of the job lets the rest go out when it is deleted: the server decides', async () => {
    const { take, material, booked, held } = await refusedTake('version_conflict', LINE);
    await material.remove(take.operationId);
    await quiet();
    expect([held(), booked()]).toEqual([[], ['use']]);
  });

  test('holds nothing of another line back', async () => {
    const { begin, save, phone, online, booked } = await offlinePhone();
    await save(begin('take'));
    await save(begin('take', { lineId: null, article: PIPE }));
    phone.material.reply = (payload) =>
      payload.itemId === SEAL.itemId ? refused('version_conflict') : undefined;
    await online();
    expect(booked()).toEqual(['take']);
  });
});

test('only a refused booking can be deleted: one that waits may be with the server already', async () => {
  const { begin, save, material, held } = await offlinePhone();
  const draft = begin('take');
  await save(draft);
  await material.remove(draft.operationId);
  expect(held()).toEqual(['take waiting']);
});

test('each code of the server stays on the phone until its person decides', async () => {
  for (const code of ['forbidden', 'not_found', 'idempotency_conflict', 'invalid'] as const) {
    const { begin, save, phone, online, held } = await offlinePhone();
    await save(begin('return'));
    phone.material.reply = () => refused(code, 'rejected');
    await online();
    await online();
    expect(held()).toEqual([`return refused ${code}`]);
  }
});

test('a booking stopped with its person’s access names the day in Berlin on which the phone deletes it', async () => {
  // In Berlin it is the 25th already.
  const lostAt = new Date('2026-12-24T23:30:00.000Z');
  setSystemTime(lostAt);
  const { begin, save, phone, client, signIn, store, comeBack } = await offlinePhone();
  for (const action of ['take', 'use', 'return'] as const) await save(begin(action));
  phone.material.offline = false;
  phone.server.members.delete(anna.userId);
  await client.checkAccess();
  await quiet();
  phone.server.members.add(anna.userId);
  await signIn('anna');

  const lost = await store.read(anna);
  expect(lost.map(({ action }) => action)).toEqual(['take', 'use', 'return']);
  for (const booking of lost) expect(refusal(booking)).toContain('am 01.01.2027 von diesem Gerät gelöscht');
  setSystemTime(new Date('2026-12-31T22:59:59.999Z'));
  await comeBack();
  expect(await store.read(anna)).toHaveLength(3);
  setSystemTime(new Date('2026-12-31T23:30:00.000Z'));
  await comeBack();
  expect(await store.read(anna)).toEqual([]);
});

test('a stored booking whose note the database cannot hold is refused, stays readable and holds nothing back', async () => {
  const first = await offlinePhone();
  const take = first.begin('take');
  await first.material.save(take, { quantity: 1, place: LAGER, note: 'Rest' });
  await first.save(first.begin('take', { lineId: null, article: PIPE }));
  // An earlier app version kept such a note, as JSON in the booking and in its operation.
  const { phone } = first;
  for (const [table, column] of [
    ['material_bookings', 'booking'],
    ['operations', 'payload'],
  ])
    phone.database.phone.file?.sqlite.run(
      `UPDATE ${table} SET ${column} = replace(${column}, '"Rest"', '"Rest\\u0000\\ud83d"')`,
    );
  const next = await restarted(phone);
  expect(next.held()).toEqual(['take waiting', 'take waiting']);
  phone.material.offline = false;
  await next.comeBack();
  expect([...phone.material.booked.values()].map(({ itemId }) => itemId)).toEqual([PIPE.itemId]);
  expect(await next.box.read(anna)).toEqual([]);
  const again = await restarted(phone);
  expect(again.held()).toEqual(['take refused invalid']);
  expect(again.material.state().bookings[0]?.note).toBe('Rest\u0000\ud83d');
  // Its person makes it anew with another note.
  const anew = again.begin('take', { replaces: take.operationId });
  expect(await again.material.save(anew, { quantity: 1, place: LAGER, note: 'Rest' })).toBe('on_device');
  await quiet();
  expect(again.booked()).toEqual(['take', 'take']);
});

describe('the recent articles', () => {
  test('are asked for once at the start, again after three hours, and once after a round of bookings', async () => {
    const { phone, comeBack, begin, save, signIn } = app();
    const asked = () => phone.material.reads.filter((read) => read === 'recent').length;
    await signIn('anna');
    await comeBack();
    expect(asked()).toBe(1);
    await restarted(phone);
    expect(asked()).toBe(1);
    // As old as three hours later, without a session that ended meanwhile.
    phone.database.phone.file?.sqlite.run('UPDATE material_recent SET saved_at = saved_at - 10800000');
    await restarted(phone);
    expect(asked()).toBe(2);
    phone.material.offline = true;
    for (const quantity of [1, 2, 3]) await save(begin('take'), quantity);
    phone.material.offline = false;
    phone.material.reads.length = 0;
    await comeBack();
    expect(phone.material.reads.toSorted()).toEqual(['pack', 'recent']);
  });

  test('are there without signal after a restart, and go with the session', async () => {
    const { phone, session, material } = await offlinePhone();
    expect(material.state().recent?.articles.map(({ id }) => id)).toEqual([SEAL.itemId]);
    const later = await restarted(phone);
    expect(later.material.state().recent?.articles).toHaveLength(1);
    session.signOutHere();
    await quiet();
    const file = phone.database.phone.file;
    expect(file?.sqlite.query('SELECT count(*) AS count FROM material_recent').get()).toEqual({ count: 0 });
  });

  test('drop what this app does not know, so no supplier detail reaches the phone', async () => {
    const { phone, signIn, material } = app();
    phone.material.articles = phone.material.articles.map((article) => ({
      ...article,
      supplierName: 'Großhandel Muster',
    }));
    await signIn('anna');
    expect(material.state().recent?.articles).toHaveLength(1);
    expect(JSON.stringify(material.state().recent)).not.toContain('Großhandel');
  });
});

test('counts what waits here and elsewhere, and nothing the server has', async () => {
  const { begin, save, device, store, phone, online } = await offlinePhone();
  const work = createUnsentWork(device, createOutboxStore(device));
  await save(begin('take'));
  await save(begin('use'));
  const ids = (await store.read(anna)).map(({ operationId }) => operationId);
  expect(ids).toHaveLength(2);
  expect(await work.count(anna)).toEqual([{ kind: 'material', ids, here: 2, elsewhere: 0, sendable: 1 }]);
  expect(await work.count({ ...anna, organizationId: OTHER_ORGANIZATION })).toEqual([
    { kind: 'material', ids, here: 0, elsewhere: 2, sendable: 0 },
  ]);
  expect(await work.count(ben)).toEqual([]);
  expect(await work.held()).toEqual(['material']);
  phone.material.pack = 'failed';
  await online();
  expect(await work.count(anna)).toEqual([]);
  expect(await work.held()).toEqual([]);
});

test('a refusal survives a failed write and a restart without another attempt', async () => {
  const { begin, save, phone, online } = await offlinePhone();
  await save(begin('take'));
  await save(begin('use'));
  phone.material.reply = () => refused('office_changed');
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('UPDATE material_bookings')) throw new Error('disk full');
  };
  await online();
  phone.database.phone.meddle = () => undefined;
  phone.material.reply = () => undefined;
  const next = await restarted(phone);
  expect(next.booked()).toEqual([]);
  expect(next.held()).toEqual(['take refused office_changed', 'use held']);
  expect(await next.box.read(anna)).toEqual([]);
});

test('a failed settlement never announces arrival or starts a second send', async () => {
  const { begin, save, phone, held, operations, online, booked } = await offlinePhone();
  await save(begin('take'));
  await quiet();
  let attempts = 0;
  phone.material.reply = () => (++attempts === 1 ? undefined : 'cut');
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('DELETE FROM operations')) throw new Error('disk full');
  };
  phone.material.offline = false;
  await operations.send();
  await quiet();
  expect(held()).toEqual(['take waiting']);
  expect(attempts).toBe(1);
  expect(phone.material.reads).toEqual([]);
  phone.database.phone.meddle = () => undefined;
  phone.material.reply = () => undefined;
  await online();
  expect(booked()).toEqual(['take']);
  expect(held()).toEqual([]);
});

test('a late save after handover belongs to the opening organization even on a blocked app', async () => {
  const { session, begin, save, device, material, held, booked, phone, store } = await offlinePhone();
  const draft = begin('take');
  const binding = session.binding();
  if (!binding) throw new Error('No session');
  session.choose(binding, meOf(anna.userId, OTHER_ORGANIZATION));
  const other = session.binding();
  if (!other) throw new Error('No organization');
  session.checked(other, 'outdated');
  session.signOutHere();
  await quiet();
  const work = createUnsentWork(device, createOutboxStore(device));
  const seen: unknown[] = [];
  const notice = work.watch(material.subscribe, (kinds) => seen.push(kinds));
  await quiet();
  phone.material.offline = false;
  await save(draft);
  await quiet();
  expect(seen.at(-1)).toEqual(['material']);
  notice.end();
  expect([held(), booked()]).toEqual([[], []]);
  expect(await store.read(anna)).toHaveLength(1);
  expect(await store.read({ ...anna, organizationId: OTHER_ORGANIZATION })).toEqual([]);
});

test('a refused take cannot move a held use onto a different article', async () => {
  const { begin, save, held, phone, online, box } = await offlinePhone();
  const take = begin('take');
  await save(take);
  await save(begin('use'));
  phone.material.reply = () => refused('office_changed');
  await online();
  phone.material.offline = true;
  expect(await save(begin('take', { article: PIPE, lineId: null, replaces: take.operationId }))).toBe(
    'not_saved',
  );
  expect(held()).toEqual(['take refused office_changed', 'use held']);
  expect(await box.read(anna)).toEqual([]);
});

test('an offline first membership check does not leave material loading', async () => {
  const { session, phone, client, packs, material, begin } = app();
  phone.server.away = true;
  await session.signIn('anna@example.test', 'x');
  await client.checkAccess();
  packs.watch(JOB);
  await material.refresh();
  await quiet();
  expect(session.binding()?.organizationId).toBeNull();
  expect(material.state().read).toBe('unavailable');
  phone.server.away = false;
  await client.checkAccess();
  await quiet();
  expect(begin('take')).toBeDefined();
  expect(material.state().read).toBe('ready');
});

test('a failed first read keeps the list unavailable until a retry restores the bookings', async () => {
  const first = await offlinePhone();
  await first.save(first.begin('take'));
  const { phone } = first;
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('FROM material_bookings') && sql.startsWith('SELECT position'))
      throw new Error('locked');
  };
  const again = await restarted(phone);
  expect(again.material.state()).toMatchObject({ read: 'failed', bookings: [] });
  phone.database.phone.meddle = () => undefined;
  await again.material.refresh();
  expect(again.material.state().read).toBe('ready');
  expect(again.held()).toEqual(['take waiting']);
});

test('the material fixture sends a report whose title names a booking operation as a report', async () => {
  const { phone, reports, signIn, begin } = app();
  await signIn('anna');
  const { jobId, jobLabel } = begin('take');
  const report = reports.start({ jobId, jobLabel, startedAt: null });
  if (!report) throw new Error('No session');
  report.form.texts.title = 'Test material.booking';
  report.form.texts.performedWork = 'Pumpe getauscht';
  expect(await reports.finish(report)).toBe(true);
  await quiet();
  expect([...phone.server.drafts.values()]).toMatchObject([{ title: 'Test material.booking' }]);
  expect(phone.material.booked.size).toBe(0);
});

test('recent articles distinguish an unanswered request from an empty list and retry', async () => {
  const phone = newMaterialPhone();
  const { material, signIn } = app(phone);
  const articles = phone.material.articles;
  phone.material.articles = articles.map((item) => ({ ...item, id: 'invalid' }));
  await signIn('anna');
  material.settled();
  await quiet();
  expect(material.state().recentFailed).toBe(true);
  phone.material.articles = articles;
  await material.retryRecent();
  expect(material.state().recentFailed).toBe(false);
  expect(material.state().recent?.articles).toEqual(articles);
});

test('the catalog search never splits an emoji at the query limit', async () => {
  const { material, signIn, phone } = app();
  await signIn('anna');
  for (const length of [78, 79]) {
    const prefix = 'a'.repeat(length);
    await material.search(prefix + '😀');
    expect(phone.material.reads.at(-1)).toBe('search ' + prefix + (length === 78 ? '😀' : ''));
  }
});
