import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { bookingLine } from '../material-messages';
import { anna, JOB, quiet } from '../photos/fixtures';
import { packOf } from '../store/fixtures';
import { materialFacts } from '../visit-messages';
import { app, LINE, offlinePhone, PIPE } from './fixtures';
import { materialLines } from './lines';

beforeEach(() => void setSystemTime(new Date('2026-12-24T12:00:00.000Z')));
afterEach(() => void setSystemTime());

test('a take of one thousandth stays visible when the renewed pack replaces the offline booking', async () => {
  const { begin, save, online, packStore, material } = await offlinePhone();
  await save(begin('take', { article: PIPE, lineId: null }), 0.001);
  expect(material.state().bookings.map(bookingLine)).toEqual(['0,001 Meter entnommen · Hauptlager']);
  await online();
  expect(material.state().bookings).toEqual([]);
  expect((await packStore.read(anna, JOB))?.materialLines.items.flatMap(materialFacts)).toEqual([
    '0,001 Meter entnommen',
  ]);
});

test('a take of a replaced article neither holds nor moves a use of the new article', async () => {
  const { begin, save, phone, online, booked, store } = await offlinePhone();
  const old = begin('take');
  await save(old);
  phone.material.reply = () => ({ outcome: 'conflict', code: 'office_changed' });
  await online();
  phone.material.reply = () => undefined;
  await save(begin('take', { article: PIPE }));
  await quiet();
  await save(begin('use', { article: PIPE }));
  await quiet();
  expect(booked()).toEqual(['take', 'use']);
  phone.material.offline = true;
  await save(begin('take', { article: PIPE }));
  await save(begin('return', { article: PIPE }));
  await save(begin('take', { lineId: null, replaces: old.operationId }));
  expect(
    (await store.read(anna)).filter((row) => row.itemId === PIPE.itemId).map((row) => row.lineId),
  ).toEqual([LINE, LINE]);
});

test('the material server counts the worker in job totals and keeps jobs separate', async () => {
  const { begin, save, online, packStore } = await offlinePhone();
  await save(begin('take'), 3);
  await save(begin('use'));
  await save(begin('return'));
  await save({ ...begin('take', { lineId: null, article: PIPE }), jobId: crypto.randomUUID() });
  await online();
  expect((await packStore.read(anna, JOB))?.materialLines.items).toMatchObject([
    {
      id: LINE,
      takenQuantity: 3,
      jobTakenQuantity: 3,
      usedQuantity: 1,
      jobUsedQuantity: 1,
      returnedQuantity: 1,
      jobReturnedQuantity: 1,
    },
  ]);
});

test('a fresh pack after a lost reply counts a new line once, through replay', async () => {
  const { begin, save, phone, online, booked, packs, packStore, material, held } = await offlinePhone();
  const open = async () =>
    materialLines(await packStore.read(anna, JOB), material.state().bookings, JOB)[0]?.open;
  await save(begin('take', { lineId: null }), 3);
  phone.material.reply = () => 'lost';
  await online();
  await packs.reload(JOB);
  expect(booked()).toEqual(['take']);
  expect(held()).toEqual(['take waiting']);
  expect(await open()).toBe(3);
  expect((await packStore.read(anna, JOB))?.materialLines.items).toEqual([]);
  expect(material.state().bookings.map(({ quantity }) => quantity)).toEqual([3]);
  phone.material.reply = () => undefined;
  await online();
  expect(booked()).toEqual(['take']);
  expect(held()).toEqual([]);
  expect(await open()).toBe(3);
  expect((await packStore.read(anna, JOB))?.materialLines.items.map((line) => line.takenQuantity)).toEqual([
    3,
  ]);
});

test('an unanswered use keeps the previous quantities until the replay settles', async () => {
  const { begin, save, phone, online, packs, packStore, material } = await offlinePhone();
  await save(begin('take'), 5);
  await online();
  phone.material.reply = () => 'lost';
  await save(begin('use'), 2);
  await quiet();
  await packs.reload(JOB);
  const pack = await packStore.read(anna, JOB);
  expect(materialLines(pack, material.state().bookings, JOB)[0]?.open).toBe(3);
  expect(pack?.materialLines.items[0]?.takenQuantity).toBe(5);
  expect(material.state().bookings).toMatchObject([{ action: 'use', quantity: 2, state: 'waiting' }]);
  expect(pack?.materialLines.items[0]?.usedQuantity).toBe(0);
  const line = pack?.materialLines.items[0];
  if (!pack || !line) throw new Error('Missing line');
  line.plannedQuantity = 8;
  line.usedQuantity = line.jobUsedQuantity = 2;
  const updated = await packStore.save(pack, '1', await packStore.recorded(anna));
  expect(updated.pack.materialLines.items[0]).toMatchObject({
    plannedQuantity: 8,
    usedQuantity: 0,
    jobUsedQuantity: 0,
  });
  phone.material.reply = () => undefined;
  await online();
  expect((await packStore.read(anna, JOB))?.materialLines.items[0]?.usedQuantity).toBe(2);
});

for (const statement of ['BEGIN IMMEDIATE', 'DELETE FROM operations', 'UPDATE material_bookings']) {
  test(`recovery after a failed ${statement} shows the refusal and renews the pack`, async () => {
    const { signIn, phone, begin, save, held, box, store } = app();
    await signIn('anna');
    phone.material.reads.length = 0;
    phone.material.reply = () => {
      answered = true;
      return { outcome: 'conflict', code: 'version_conflict' };
    };
    let answered = false;
    let failed = false;
    phone.database.phone.meddle = (sql) => {
      if (
        answered &&
        !failed &&
        sql.includes(statement) &&
        (!statement.startsWith('UPDATE') || sql.includes("state='refused'"))
      ) {
        failed = true;
        throw new Error('disk full');
      }
    };
    await save(begin('take'));
    await quiet();
    expect(failed).toBe(true);
    expect(await box.read(anna)).toEqual([]);
    expect((await store.read(anna))[0]?.state).toBe('refused');
    expect(held()).toEqual(['take refused version_conflict']);
    expect(phone.material.reads).toContain('pack');
  });
}

for (const statement of ['INTO work_packs', 'DELETE FROM material_bookings']) {
  test(`a failed ${statement} keeps the old pack and recorded booking together`, async () => {
    const { begin, save, phone, online, held, packStore, booked } = await offlinePhone();
    await save(begin('take'), 1);
    await online();
    const taken = async () => (await packStore.read(anna, JOB))?.materialLines.items[0]?.takenQuantity;
    expect(await taken()).toBe(1);
    phone.material.offline = true;
    await save(begin('take'), 3);
    await quiet();
    phone.database.phone.meddle = (sql) => {
      if (sql.includes(statement)) throw new Error('disk full');
    };
    await online();
    expect(booked()).toEqual(['take', 'take']);
    expect(await taken()).toBe(1);
    expect(held()).toEqual(['take recorded']);
    phone.database.phone.meddle = () => undefined;
    await online();
    expect(await taken()).toBe(4);
    expect(held()).toEqual([]);
  });
}

test('an operation read that recovers a deferred refusal updates the screen and pack', async () => {
  const { begin, save, phone, operations, held, store } = await offlinePhone();
  await save(begin('take'));
  await quiet();
  phone.material.reply = () => ({ outcome: 'conflict', code: 'version_conflict' });
  let writes = 0;
  phone.database.phone.meddle = (sql) => {
    if (sql.includes("state='refused'") && ++writes <= 2) throw new Error('disk full');
  };
  phone.material.offline = false;
  await operations.send();
  expect(writes).toBe(2);
  expect(held()).toEqual(['take waiting']);
  await operations.send();
  await quiet();
  expect((await store.read(anna))[0]?.state).toBe('refused');
  expect(held()).toEqual(['take refused version_conflict']);
  expect(phone.material.reads).toContain('pack');
});

test('losing access to one job does not block the next job’s pack renewal', async () => {
  const { begin, save, phone, online, held } = await offlinePhone();
  const other = crypto.randomUUID();
  await save(begin('take'));
  await save({ ...begin('take'), jobId: other });
  phone.material.reply = (payload) =>
    payload.action === 'take' && payload.jobId === JOB
      ? { outcome: 'rejected', code: 'forbidden' }
      : { outcome: 'conflict', code: 'version_conflict' };
  phone.material.deniedJob = JOB;
  await online();
  expect(held()).toEqual(['take refused forbidden', 'take refused version_conflict']);
  expect(phone.material.reads).toContain(other);
  phone.material.reads.length = 0;
  await online();
  expect(phone.material.reads).not.toContain('pack');
});

test('a take accepted after the job left today needs no offline pack or further refresh', async () => {
  const { begin, save, phone, online, held, booked, packStore, store, session } = await offlinePhone();
  const jobId = crypto.randomUUID();
  await save({ ...begin('take', { lineId: null }), jobId }, 3);
  await online();
  expect(booked()).toEqual(['take']);
  expect(phone.material.reads).toContain(jobId);
  expect(await packStore.read(anna, jobId)).toBeNull();
  phone.material.reads.length = 0;
  await online();
  expect(phone.material.reads).toEqual([]);
  expect(held()).toEqual([]);
  session.signOutHere();
  await quiet();
  expect(await store.read(anna)).toEqual([]);
});

for (const end of ['access lost', 'expired', 'sign-out', 'organization change'] as const) {
  test(`only recorded bookings go with the pack at ${end}`, async () => {
    const { begin, save, phone, online, held, store, packStore, session, packs } = await offlinePhone();
    await save(begin('take'));
    await online();
    phone.material.pack = 'failed';
    await save(begin('take'));
    await quiet();
    phone.material.reply = () => ({ outcome: 'conflict', code: 'office_changed' });
    await save(begin('take'));
    await quiet();
    phone.material.offline = true;
    await save(begin('use'));
    await save(begin('take', { lineId: null }));
    await quiet();
    expect(held()).toEqual(['take recorded', 'take refused office_changed', 'use held', 'take waiting']);
    if (end === 'sign-out') session.signOutHere();
    if (end === 'access lost') await packs.refuse(JOB);
    if (end === 'expired') {
      setSystemTime(new Date('2026-12-25T01:00:00.000Z'));
      await packStore.kept(anna);
    }
    if (end === 'organization change') await packStore.kept({ ...anna, organizationId: crypto.randomUUID() });
    await quiet();
    expect(await packStore.read(anna, JOB)).toBeNull();
    expect((await store.read(anna)).map((row) => row.state)).toEqual(['refused', 'held', 'waiting']);
  });
}

test('a fresh pack retires a recorded adjustment after the office replaced the article', async () => {
  const { begin, save, phone, online, held, packStore } = await offlinePhone();
  phone.material.pack = 'failed';
  await save(begin('take'));
  await online();
  expect(held()).toEqual(['take recorded']);
  const pack = packOf(JOB, anna);
  pack.materialLines.items = [
    {
      ...PIPE,
      id: LINE,
      plannedQuantity: 2,
      preferredLocation: null,
      takenQuantity: 0,
      usedQuantity: 0,
      returnedQuantity: 0,
      jobTakenQuantity: 0,
      jobUsedQuantity: 0,
      jobReturnedQuantity: 0,
    },
  ];
  await packStore.save(pack, '1', await packStore.recorded(anna));
  expect(held()).toEqual([]);
});

test('a single failed read after save cannot hide the job that needs a fresh pack', async () => {
  const { begin, save, phone, held } = await offlinePhone();
  let inserted = false;
  let failed = false;
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('INSERT INTO operations')) inserted = true;
    if (inserted && !failed && sql.startsWith('SELECT position') && sql.includes('FROM material_bookings')) {
      failed = true;
      throw new Error('locked');
    }
  };
  phone.material.offline = false;
  phone.material.reply = () => ({ outcome: 'conflict', code: 'office_changed' });
  expect(await save(begin('use'))).toBe('on_device');
  await quiet();
  expect(failed).toBe(true);
  expect(held()).toEqual(['use refused office_changed']);
  expect(phone.material.reads).toContain('pack');
});

test('a failed pack removal keeps its recorded adjustments until cleanup commits', async () => {
  const { begin, save, phone, online, held, packStore, store } = await offlinePhone();
  await save(begin('take'));
  await online();
  phone.material.pack = 'failed';
  await save(begin('take'));
  await quiet();
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('DELETE FROM work_packs')) throw new Error('device busy');
  };
  await expect(packStore.remove(anna, [JOB])).rejects.toThrow('device busy');
  expect(await packStore.read(anna, JOB)).not.toBeNull();
  expect(await store.read(anna)).toHaveLength(1);
  expect(held()).toEqual(['take recorded']);
  phone.database.phone.meddle = () => undefined;
  await packStore.remove(anna, [JOB]);
  expect(await packStore.read(anna, JOB)).toBeNull();
  expect(held()).toEqual([]);
});

test('a truncated pack outside today cannot leave a recorded booking cached by itself', async () => {
  const { begin, save, phone, online, held, packStore } = await offlinePhone();
  const jobId = crypto.randomUUID();
  await save({ ...begin('take', { lineId: null }), jobId });
  phone.material.pack = 'failed';
  await online();
  expect(held()).toEqual(['take recorded']);
  const pack = packOf(jobId, anna);
  pack.materialLines = { items: [], overflow: true };
  await packStore.save(pack, null, await packStore.recorded(anna));
  expect(held()).toEqual([]);
  expect(await packStore.read(anna, jobId)).toBeNull();
});

for (const statement of ['SELECT position, operation_id, line_id', 'INSERT OR REPLACE INTO work_packs']) {
  test(`a refusal still needs fresh quantities after reconciliation fails at ${statement}`, async () => {
    const { phone, save, begin, online, packStore, held } = await offlinePhone();
    const take = begin('take');
    await save(take, 5);
    await online();
    const { booked, reads } = phone.material;
    const first = booked.get(take.operationId);
    if (!first) throw new Error('The server did not receive the take.');
    booked.set(crypto.randomUUID(), { ...first, quantity: 3 });
    phone.material.reply = () => ({ outcome: 'conflict', code: 'version_conflict' });
    reads.length = 0;
    let failed = false;
    phone.database.phone.meddle = (sql) => {
      if (!failed && reads.includes('pack') && sql.startsWith(statement)) {
        failed = true;
        throw new Error('locked');
      }
    };
    await save(begin('take'));
    await quiet();
    expect(failed).toBe(true);
    expect(held()).toEqual(['take refused version_conflict']);
    const taken = async () => (await packStore.read(anna, JOB))?.materialLines.items[0]?.takenQuantity;
    expect(await taken()).toBe(5);
    await online();
    expect(await taken()).toBe(8);
  });
}
