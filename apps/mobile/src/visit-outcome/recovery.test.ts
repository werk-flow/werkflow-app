import { expect, test } from 'bun:test';
import { TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import { anna, JOB, quiet } from '../photos/fixtures';
import { packOf } from '../store/fixtures';
import { app, DONE, NOT_POSSIBLE, PARTIAL } from './fixtures';

test('a refusal and its gates survive a full database and restart without another send', async () => {
  const first = app();
  const { phone, visitOutcomes } = first;
  await first.signIn('anna');
  const pressed = visitOutcomes.press(DONE);
  if (!pressed) throw new Error('Expected a binding');
  const { operationId } = pressed;
  phone.server.reply = () =>
    Response.json({
      results: [
        { operationId, outcome: 'conflict', code: 'completion_blocked', gates: ['missing_evidence'] },
      ],
    });
  phone.database.phone.meddle = (sql) => {
    if (sql.includes("UPDATE visit_outcomes SET state='stopped'")) throw new Error('disk full');
  };
  await visitOutcomes.save(pressed, null);
  await quiet();
  expect(await phone.database.parts.readRefusals()).toContain(operationId);
  expect(visitOutcomes.state().arrived).toEqual([]);
  first.session.setForeground(false);
  phone.database.phone.meddle = () => undefined;
  phone.server.reply = () => undefined;
  const second = app(phone);
  await second.session.restore();
  await second.client.checkAccess();
  await quiet();
  expect(second.visitOutcomes.state().outcomes).toMatchObject([
    { operationId, state: 'stopped', reason: 'completion_blocked', gates: ['missing_evidence'] },
  ]);
  expect(second.reported()).toEqual([]);
  await second.endClock();
  expect(phone.server.envelopes.map((row) => row.kind)).toEqual([TIME_TRANSITION_KIND]);
});

test('a rolled-back settlement shows no arrival and the next send replays the operation', async () => {
  const { phone, signIn, report, reported, visitOutcomes, standing, comeBack } = app();
  await signIn('anna');
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('DELETE FROM operations')) throw new Error('disk full');
  };
  const id = await report(DONE);
  expect(visitOutcomes.state().arrived).toEqual([]);
  expect(await standing()).toEqual([[id, 'sent', null]]);
  phone.database.phone.meddle = () => undefined;
  await comeBack();
  expect(new Set(reported().map(([op]) => op))).toEqual(new Set([id]));
  expect(visitOutcomes.state().arrived).toMatchObject([{ report: DONE }]);
});

test.each(['INTO work_packs', 'DELETE FROM visit_outcomes'])(
  'a failed %s cannot separate a recorded outcome from its pack',
  async (statement) => {
    const { phone, signIn, packStore, report, standing, unsent } = app();
    await signIn('anna');
    phone.material.pack = 'failed';
    const old = { ...packOf(JOB), validUntil: '2099-01-01T00:00:00.000Z' };
    const fresh = { ...old, executionState: 'execution_complete' };
    const before = await packStore.recorded(anna);
    const id = await report(DONE);
    await packStore.save(old, '1', before);
    expect(await standing()).toEqual([[id, 'recorded', null]]);
    expect(await unsent.held()).toEqual([]);
    const after = await packStore.recorded(anna);
    phone.database.phone.meddle = (sql) => {
      if (sql.includes(statement)) throw new Error('disk full');
    };
    expect((await packStore.save(fresh, '2', after)).notStored).toBe(true);
    expect(await packStore.read(anna, JOB)).toEqual(old);
    expect(await standing()).toEqual([[id, 'recorded', null]]);
    phone.database.phone.meddle = () => undefined;
    await packStore.save(fresh, '2', after);
    expect(await packStore.read(anna, JOB)).toEqual(fresh);
    expect(await standing()).toEqual([]);
  },
);

test.each(['saved', 'sent'])('membership loss stops a %s outcome even after rejoining', async (state) => {
  const { phone, signIn, report, reported, client, standing, box } = app();
  await signIn('anna');
  phone.server.away = state === 'saved';
  phone.server.reply = () => 'cut';
  const id = await report(PARTIAL);
  expect(await standing()).toEqual([[id, state, null]]);
  phone.server.away = false;
  phone.server.members.delete(anna.userId);
  await client.checkAccess();
  phone.server.members.add(anna.userId);
  phone.server.reply = () => undefined;
  await signIn('anna');
  expect(await standing()).toEqual([[id, 'stopped', 'forbidden']]);
  expect(await box.read(anna)).toEqual([]);
  expect(reported()).toEqual([]);
});

test.each([DONE, PARTIAL, NOT_POSSIBLE])(
  '$outcome waits for submitted evidence and time, including over a version block',
  async (payload) => {
    const {
      phone,
      signIn,
      endClock,
      reports,
      draft,
      report,
      visitOutcomes,
      session,
      unsent,
      send,
      reported,
    } = app();
    await signIn('anna');
    phone.server.away = true;
    await endClock();
    expect(await reports.finish(await draft())).toBe(true);
    await report(payload);
    expect(visitOutcomes.state().outcomes?.[0]?.ahead.map((item) => item.what)).toEqual([
      'time',
      'reports',
      'photos',
    ]);
    const binding = session.binding();
    if (!binding) throw new Error('Expected a binding');
    session.checked(binding, 'outdated');
    phone.server.away = false;
    await send();
    expect(await unsent.held()).toContain('outcomes');
    expect(reported()).toEqual([]);
  },
);
