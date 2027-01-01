import { expect, test } from 'bun:test';
import { createFieldSyncClient } from '../api/field-sync-client';
import { accepted, app, CLOCKED_OUT, clockOf } from '../outbox/fixtures';
import { anna, JOB, newPhone, quiet } from '../photos/fixtures';
import { createFieldWork } from '../session/field-work';
import { meOf, OTHER_ORGANIZATION, THIS_APP } from '../session/fixtures';
import { PARTIAL } from './fixtures';

async function withClock() {
  const running = app();
  running.server.clock = (...asked) => clockOf(...asked, 3, CLOCKED_OUT);
  const phone = newPhone();
  const { request, putSignature } = createFieldSyncClient({
    session: running.session,
    app: THIS_APP,
    backendUrl: 'https://server.example.test',
    send: phone.send,
  });
  const { visitOutcomes, unsent } = createFieldWork({
    ...running,
    client: { request, putSignature, checkAccess: running.client.checkAccess },
    outboxStore: running.store,
    unsentTime: running.unsent,
    files: phone.files,
    platform: phone.platform,
    packs: { renew: async () => 'ok' },
    createId: () => crypto.randomUUID(),
    onOutcomeAnswered: () => undefined,
  });
  await running.signIn('anna');
  await quiet();
  async function start() {
    running.phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk full');
    };
    await running.clock.act({ kind: 'work', allocationKind: 'job', jobId: JOB });
    running.phone.database.phone.meddle = () => undefined;
    expect(running.clock.state().unsaved?.action).toBe('start');
  }
  async function report() {
    const entry = visitOutcomes.press(PARTIAL);
    if (!entry) throw new Error('No session');
    expect(await visitOutcomes.save(entry, null)).toBe('on_device');
    await quiet();
    return entry.operationId;
  }
  return { ...running, visitOutcomes, unsent, start, report, outcomes: phone.server };
}

test('an unsaved start holds a partial outcome until the start is saved and sent', async () => {
  const { start, report, clock, visitOutcomes, outcomes, unsent, server } = await withClock();
  await start();
  const operationId = await report();
  expect(outcomes.envelopes).toEqual([]);
  expect(visitOutcomes.state().outcomes).toMatchObject([
    { state: 'saved', ahead: [{ what: 'time', stopped: true }] },
  ]);
  expect(await unsent.count(anna)).toContainEqual({
    kind: 'outcomes',
    ids: [operationId],
    here: 1,
    elsewhere: 0,
    sendable: 0,
  });
  const recorded = Promise.withResolvers<ReturnType<typeof accepted>>();
  server.reply = () => recorded.promise;
  expect(await clock.saveAgain()).toBe(true);
  await quiet();
  expect(server.sent).toHaveLength(1);
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'time', stopped: false }]);
  expect(outcomes.envelopes).toEqual([]);
  recorded.resolve(accepted(1));
  await quiet();
  expect(outcomes.envelopes).toMatchObject([{ operationId }]);
});

test('a sealed outcome waits for an unsaved start until its person gives it up and returns', async () => {
  const { start, report, clock, visitOutcomes, outcomes, session, signIn } = await withClock();
  outcomes.away = true;
  const operationId = await report();
  expect(visitOutcomes.state().outcomes).toMatchObject([{ state: 'sent' }]);
  await start();
  await quiet();
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'time', stopped: true }]);
  outcomes.away = false;
  await visitOutcomes.send();
  await quiet();
  expect(outcomes.envelopes).toEqual([]);
  clock.giveUp(clock.retainedTaps(), null);
  session.signOutHere();
  await signIn('anna');
  await quiet();
  expect(outcomes.envelopes).toMatchObject([{ operationId }]);
});

test('an unsaved start holds no outcome of another organization or person', async () => {
  const { start, report, session, signIn, outcomes, clock } = await withClock();
  await start();
  const binding = session.binding();
  if (!binding) throw new Error('No session');
  session.choose(binding, meOf(anna.userId, OTHER_ORGANIZATION));
  await quiet();
  const elsewhere = await report();
  expect(clock.retainedTaps()).toHaveLength(1);
  session.signOutHere();
  await signIn('ben');
  const other = await report();
  expect(outcomes.envelopes.map(({ operationId }) => operationId)).toEqual([elsewhere, other]);
});
