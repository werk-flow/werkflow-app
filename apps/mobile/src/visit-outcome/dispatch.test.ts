import { expect, test } from 'bun:test';
import {
  JOB_VISIT_OUTCOME_KIND,
  MATERIAL_BOOKING_KIND,
  TIME_TRANSITION_KIND,
} from '@werkflow/contracts/operations';
import { app as clockApp, BREAK, annaElsewhere } from '../outbox/fixtures';
import { createFieldWork } from '../session/field-work';
import { anna, JOB, newPhone, quiet } from '../photos/fixtures';
import { app, DONE, PARTIAL } from './fixtures';

async function sealed() {
  const running = app();
  await running.signIn('anna');
  running.phone.server.reply = () => 'cut';
  const id = await running.report(PARTIAL);
  expect(await running.standing()).toEqual([[id, 'sent', null]]);
  running.phone.server.away = true;
  running.phone.server.reply = () => undefined;
  return { ...running, id };
}

test('a sealed outcome lets a later booking pass but waits for time on every dispatch', async () => {
  const { phone, id, book, endClock, outbox, reported, visitOutcomes } = await sealed();
  await endClock();
  await book('take', crypto.randomUUID());
  phone.server.away = false;
  await visitOutcomes.send();
  await quiet();
  const kinds = () => phone.server.envelopes.map((row) => row.kind);
  expect(kinds()).toEqual([MATERIAL_BOOKING_KIND]);
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'time', stopped: false }]);
  await outbox.send();
  await quiet();
  expect(kinds()).toEqual([MATERIAL_BOOKING_KIND, TIME_TRANSITION_KIND, JOB_VISIT_OUTCOME_KIND]);
  expect(reported()).toEqual([[id, 'partial']]);
  expect(phone.server.envelopes.at(-1)?.payload).toEqual(PARTIAL);
});

test('restart sends later material before replaying the sealed outcome', async () => {
  const { phone, id, book, session } = await sealed();
  await book('take', crypto.randomUUID());
  session.setForeground(false);
  phone.server.away = false;
  const next = app(phone);
  await next.session.restore();
  await next.client.checkAccess();
  await quiet();
  expect(phone.server.envelopes.map((row) => row.kind)).toEqual([
    MATERIAL_BOOKING_KIND,
    JOB_VISIT_OUTCOME_KIND,
  ]);
  expect(next.reported()).toEqual([[id, 'partial']]);
});

test('a refused take holds a sealed outcome and removes the send offer', async () => {
  const { phone, book, send, visitOutcomes, reported, unsent, id } = await sealed();
  await book('take', crypto.randomUUID());
  phone.material.reply = () => ({ outcome: 'conflict', code: 'version_conflict' });
  phone.server.away = false;
  await send();
  await quiet();
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'material', stopped: true }]);
  expect(reported()).toEqual([]);
  expect(await unsent.count(anna)).toContainEqual({
    kind: 'outcomes',
    ids: [id],
    here: 1,
    elsewhere: 0,
    sendable: 0,
  });
});

test('an invalid replacement leaves the original payload intact', async () => {
  const { phone, signIn, report, visitOutcomes } = app();
  await signIn('anna');
  phone.server.away = true;
  const id = await report(PARTIAL);
  const invalid = visitOutcomes.press({ jobId: JOB, outcome: 'partial', openPoint: 'x' });
  if (!invalid) throw new Error('Expected a binding');
  expect(await visitOutcomes.save(invalid, id)).toBe('not_saved');
  expect(visitOutcomes.state().outcomes).toMatchObject([{ operationId: id, report: PARTIAL }]);
});

test('one job has one outcome regardless of UUID case', async () => {
  const { phone, signIn, report, visitOutcomes } = app();
  await signIn('anna');
  phone.server.away = true;
  await report({ ...PARTIAL, jobId: JOB.toUpperCase() });
  const second = visitOutcomes.press(DONE);
  if (!second) throw new Error('Expected a binding');
  expect(await visitOutcomes.save(second, null)).toBe('decided');
  expect(visitOutcomes.state().outcomes).toMatchObject([{ jobId: JOB, report: PARTIAL }]);
});

test('deletion that lost the race to sealing reports it without initiating another send', async () => {
  const { phone, id, visitOutcomes, reported, standing } = await sealed();
  phone.server.away = false;
  const result = await visitOutcomes.remove(id);
  await quiet();
  expect([result, reported()]).toEqual(['sealed', []]);
  expect(await standing()).toEqual([[id, 'sent', null]]);
});

test('a failed operation insert stays visible through reads until a retry attaches the same outcome', async () => {
  const { phone, signIn, report, visitOutcomes, reported } = app();
  await signIn('anna');
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('INSERT INTO operations')) throw new Error('disk full');
  };
  const id = await report();
  await visitOutcomes.refresh();
  expect(visitOutcomes.state()).toMatchObject({
    failed: true,
    outcomes: [{ operationId: id, state: 'saved' }],
  });
  expect(visitOutcomes.state()).toMatchObject({ readFailed: false, failedAttachments: new Set([id]) });
  expect(reported()).toEqual([]);
  phone.database.phone.meddle = () => undefined;
  await visitOutcomes.send();
  await quiet();
  expect(visitOutcomes.state().failed).toBe(false);
  expect(reported()).toEqual([[id, 'done']]);
});

test.each(['expired', 'unreadable'])(
  'an %s submitted report needs the author before an outcome can go',
  async (problem) => {
    const { phone, signIn, reports, draft, report, unsent, visitOutcomes, device } = app();
    await signIn('anna');
    phone.server.reply = () => (phone.server.documents.length ? 'cut' : undefined);
    await reports.finish(await draft());
    await quiet();
    const id = await report();
    await device.use((db) =>
      db.exec(
        problem === 'expired'
          ? "UPDATE reports SET since='2001-01-01T00:00:00.000Z'"
          : "UPDATE reports SET form='{}'",
      ),
    );
    await visitOutcomes.refresh();
    expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'reports', stopped: true }]);
    expect(await unsent.count(anna)).toContainEqual({
      kind: 'outcomes',
      ids: [id],
      here: 1,
      elsewhere: 0,
      sendable: 0,
    });
  },
);

for (const renewal of [false, true])
  test(`a booking saved while waiting for ${renewal ? 'a 401 retry' : 'the token'} goes before the sealed outcome`, async () => {
    const { phone, session, book, visitOutcomes, id, box } = await sealed();
    const [original] = await box.read(anna);
    const token = session.accessToken;
    const ready = Promise.withResolvers<void>();
    let waiting = false;
    session.accessToken = async (binding, refused) => {
      if (!!refused === renewal) {
        waiting = true;
        await ready.promise;
      }
      return token(binding);
    };
    phone.server.away = false;
    if (renewal)
      phone.server.reply = () => {
        phone.server.reply = () => undefined;
        return Response.json({ outcome: 'retry', code: 'unauthenticated' }, { status: 401 });
      };
    const sending = visitOutcomes.send();
    await quiet();
    expect(waiting).toBe(true);
    const booking = await book('take', crypto.randomUUID());
    expect(await box.read(anna)).toHaveLength(2);
    ready.resolve();
    await sending;
    await quiet();
    expect(phone.server.envelopes.map(({ operationId }) => operationId)).toEqual([booking, id]);
    expect(phone.server.envelopes[1]).toMatchObject({
      operationId: id,
      capturedAt: original?.capturedAt,
      payload: PARTIAL,
    });
  });

test('refreshing the real clock after an access check does not retry a failed operation insert', async () => {
  const running = clockApp();
  const { visitOutcomes } = createFieldWork({
    ...running,
    outboxStore: running.store,
    unsentTime: running.unsent,
    files: newPhone().files,
    platform: 'android',
    packs: { renew: async () => 'ok' },
    createId: () => crypto.randomUUID(),
    onOutcomeAnswered: () => undefined,
  });
  await running.signIn('anna');
  await quiet();
  let attempts = 0;
  const before = running.server.clocksRead;
  running.phone.database.phone.meddle = (sql) => {
    if (!sql.includes('INSERT INTO operations')) return;
    attempts++;
    // Bound a feedback loop even on a broken build.
    if (attempts === 4) running.session.setForeground(false);
    throw new Error('disk full');
  };
  const entry = visitOutcomes.press(DONE);
  if (!entry) throw new Error('No session');
  await visitOutcomes.save(entry, null);
  await quiet();
  expect(running.server.clocksRead).toBeGreaterThan(before);
  expect(attempts).toBe(1);
  expect(visitOutcomes.state().failed).toBe(true);
});

test('a refused photo refreshes the waiting outcome even when its report stays ready', async () => {
  const { phone, reports, draft, visitOutcomes, outcomeStore } = await sealed();
  await reports.finish(await draft());
  await quiet();
  phone.server.away = false;
  phone.server.reply = () => Response.json({ outcome: 'rejected', code: 'invalid' }, { status: 400 });
  await reports.send();
  await quiet();
  const [stored] = await outcomeStore.read(anna);
  expect(stored?.ahead).toContainEqual({ what: 'photos', stopped: true });
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual(stored?.ahead);
});

test('before choosing an organization only its own stopped time holds an outcome', async () => {
  const { server, signIn, press, outbox, outcomeStore, work } = clockApp();
  server.reply = () => ({ outcome: 'rejected', code: 'forbidden' });
  await signIn('anna');
  await outbox.save(press('switch', BREAK));
  await quiet();
  const unknown = { ...anna, organizationId: '' };
  const counts = async () => (await work.count(unknown)).find(({ kind }) => kind === 'outcomes');
  for (const owner of [anna, annaElsewhere]) {
    await outcomeStore.save(
      { owner, operationId: crypto.randomUUID(), capturedAt: '2026-12-24T11:00:00.000Z', report: DONE },
      null,
    );
    expect(await counts()).toMatchObject(
      owner === anna ? { here: 1, sendable: 0 } : { here: 2, sendable: 1 },
    );
  }
});

test('an accepted outcome stays distinguishable from a failed deletion after pack replacement', async () => {
  const { signIn, report, standing, visitOutcomes } = app();
  await signIn('anna');
  const id = await report();
  expect(await standing()).toEqual([]);
  expect(await visitOutcomes.remove(id)).toBe('sealed');
});
