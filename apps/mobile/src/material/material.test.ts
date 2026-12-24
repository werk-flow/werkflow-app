import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { createOutboxStore } from '../outbox/outbox-store';
import { createUnsentWork } from '../outbox/unsent-work';
import { OTHER_ORGANIZATION } from '../session/fixtures';
import { anna, ben, quiet } from '../photos/fixtures';
import { createOutcomeStore } from '../visit-outcome/outcome-store';
import { app, LINE, newMaterialPhone, offlinePhone, PIPE, SEAL } from './fixtures';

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
  const { begin, save, device, phone, online } = await offlinePhone();
  const work = createUnsentWork(device, createOutboxStore(device), createOutcomeStore(device));
  await save(begin('take'));
  await save(begin('use'));
  expect(await work.count(anna)).toEqual([{ kind: 'material', here: 2, elsewhere: 0, sendable: 1 }]);
  expect(await work.count({ ...anna, organizationId: OTHER_ORGANIZATION })).toEqual([
    { kind: 'material', here: 0, elsewhere: 2, sendable: 0 },
  ]);
  expect(await work.count(ben)).toEqual([]);
  expect(await work.held()).toEqual(['material']);
  phone.material.pack = 'failed';
  await online();
  expect(await work.count(anna)).toEqual([]);
  expect(await work.held()).toEqual([]);
});
