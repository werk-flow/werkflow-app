import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import { anna, quiet } from '../photos/fixtures';
import { app, DONE } from '../visit-outcome/fixtures';
import { previewing, waitingDecision } from './fixtures';

afterEach(() => void setSystemTime());

for (const sealed of [false, true])
  test(`a ${sealed ? 'sealed' : 'saved'} outcome waits after draft acceptance, without blocking another job or restarting itself`, async () => {
    const {
      phone,
      report,
      capture,
      reported,
      visitOutcomes,
      comeBack,
      device,
      decisions,
      id,
      reports,
      unsent,
    } = await previewing();
    if (sealed) {
      phone.server.away = false;
      phone.server.reply = () => 'cut';
    }
    const outcomeId = await report();
    expect(visitOutcomes.state().outcomes?.[0]?.state).toBe(sealed ? 'sent' : 'saved');
    phone.server.away = true;
    phone.server.reply = (what) => (what === 'POST uploads' ? 'cut' : undefined);
    expect(await capture.save()).toBe('on_device');
    const other = await report({ ...DONE, jobId: crypto.randomUUID() });
    phone.server.away = false;
    await comeBack();
    expect(reported()).toEqual([[other, 'done']]);
    expect(await decisions.status(id)).toMatchObject({ progress: 'ticket' });
    const waiting = visitOutcomes.state().outcomes?.[0];
    expect(waiting?.ahead).toEqual([{ what: 'decisions', stopped: false }]);
    expect(await unsent.count(anna)).toEqual([
      { kind: 'decisions', ids: [capture.operationId], here: 1, elsewhere: 0, sendable: 1 },
      { kind: 'outcomes', ids: [outcomeId], here: 1, elsewhere: 0, sendable: 1 },
    ]);
    let passes = 0;
    let sending = false;
    visitOutcomes.subscribe(() => {
      const now = visitOutcomes.state().sending;
      if (now && !sending) passes++;
      sending = now;
    });
    await reports.refresh();
    await quiet();
    expect(passes).toBe(0);
    // Stand in for the decision receipt. A list refresh alone never starts a send.
    await device.use((db) =>
      db.run('DELETE FROM customer_decisions WHERE operation_id=?', [capture.operationId]),
    );
    await visitOutcomes.refresh();
    await quiet();
    expect(reported()).toEqual([[other, 'done']]);
    await reports.refresh();
    await quiet();
    expect(reported()).toEqual([
      [other, 'done'],
      [outcomeId, 'done'],
    ]);
    expect(passes).toBe(1);
  });

test('an old decision stays for its recorder and holds the visit even without its report', async () => {
  const { report, phone, comeBack, decisions, device, id, capture, unsent, reported, outcomeStore } =
    await previewing();
  await capture.save();
  phone.server.reply = (what) => (what === 'POST uploads' ? 'cut' : undefined);
  phone.server.away = false;
  await comeBack();
  await device.use((db) => db.run('UPDATE customer_decisions SET captured_at=?', ['2001-01-01T00:00:00Z']));
  const outcomeId = await report();
  expect(await decisions.status(id)).toMatchObject({ expired: true });
  expect((await outcomeStore.read(anna))[0]?.ahead).toEqual([{ what: 'decisions', stopped: true }]);
  expect(await unsent.count(anna)).toEqual([
    { kind: 'decisions', ids: [capture.operationId], here: 1, elsewhere: 0, sendable: 0 },
    { kind: 'outcomes', ids: [outcomeId], here: 1, elsewhere: 0, sendable: 0 },
  ]);
  expect(reported()).toEqual([]);
});

test('a matching decision receipt after the seven-day limit releases the visit', async () => {
  setSystemTime(new Date('2026-12-27T09:30:01.123Z'));
  const { phone, session, report, wire, office, id } = await waitingDecision();
  phone.server.away = true;
  const visit = await report();
  session.signOutHere();
  await quiet();
  setSystemTime(new Date('2027-01-03T09:30:01.122Z'));
  phone.server.away = false;
  wire.intercept = ({ step }, deliver) => {
    if (step !== 'decision') return;
    const receipt = deliver();
    setSystemTime(new Date('2027-01-03T09:30:01.124Z'));
    return receipt;
  };
  const next = app(phone);
  await next.signIn('anna');
  expect(office.arrived().decisions).toBe(1);
  expect(await next.reports.decisions.status(id)).toBeNull();
  expect(next.reported()).toEqual([[visit, 'done']]);
});

for (const result of ['accepted', 'unavailable', 'refused'])
  test(`saving a visit delivers its newly accepted draft's decision once when ${result}`, async () => {
    const { wire, reports, report, reported, steps, decisions, id } = await waitingDecision();
    wire.intercept = () => new Response(null, { status: 503 });
    await reports.send();
    expect(await decisions.status(id)).toMatchObject({ progress: 'draft_sealed' });
    const before = steps().length;
    wire.intercept = ({ step, operation }) => {
      if (step !== 'decision') return;
      if (result === 'unavailable') return new Response(null, { status: 503 });
      if (result === 'refused')
        return Response.json({
          results: [{ operationId: operation?.operationId, outcome: 'conflict', code: 'office_changed' }],
        });
    };
    const visit = await report();
    await reports.refresh();
    await quiet();
    expect(steps().slice(before)).toEqual(['draft', 'ticket', 'PUT', 'register', 'decision']);
    expect(reported()).toEqual(result === 'accepted' ? [[visit, 'done']] : []);
    if (result !== 'accepted')
      expect(await decisions.status(id)).toMatchObject({
        progress: result === 'refused' ? 'office_changed' : 'deciding',
      });
  });

test('handover waits for a decision started by a late time receipt and the visit it releases', async () => {
  const { phone, report, reported, endClock, client, wire, send, steps, office, unsent } =
    await waitingDecision();
  phone.server.away = true;
  await endClock();
  const same = await report();
  const other = await report({ ...DONE, jobId: crypto.randomUUID() });
  phone.server.away = false;
  const time = Promise.withResolvers<void>();
  const request = client.request;
  client.request = async (binding, asked, schema) => {
    if (asked.body?.includes(TIME_TRANSITION_KIND)) await time.promise;
    return request(binding, asked, schema);
  };
  wire.intercept = ({ step }) => (step === 'draft' ? new Response(null, { status: 503 }) : undefined);
  const leaving = send().then(reported);
  await quiet();
  expect(steps().at(-1)).toBe('draft');
  const ticket = Promise.withResolvers<void>();
  wire.intercept = ({ step }, deliver) => (step === 'ticket' ? ticket.promise.then(deliver) : undefined);
  time.resolve();
  await quiet();
  expect(steps().at(-1)).toBe('ticket');
  expect(reported()).toEqual([[other, 'done']]);
  ticket.resolve();
  expect(await leaving).toEqual([
    [other, 'done'],
    [same, 'done'],
  ]);
  expect(await unsent.count(anna)).toEqual([]);
  expect(office.arrived().decisions).toBe(1);
  expect(steps().filter((step) => step === 'ticket')).toHaveLength(1);
});
