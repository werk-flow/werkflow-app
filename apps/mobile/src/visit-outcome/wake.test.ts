import { expect, test } from 'bun:test';
import { anna, quiet } from '../photos/fixtures';
import { app } from './fixtures';

const LIST_OUTCOMES = 'SELECT job_id, operation_id, captured_at, payload';

test('a missing upload cannot start another pass while the photo still holds the outcome', async () => {
  const { signIn, phone, reports, draft, report, send, session, visitOutcomes, reported } = app();
  await signIn('anna');
  phone.server.away = true;
  await reports.finish(await draft());
  await report();
  // Storage acknowledges PUT without keeping the bytes. Registration always answers upload_missing.
  phone.disk.transfer = async () => 200;
  let registrations = 0;
  let sending = false;
  let passes = 0;
  visitOutcomes.subscribe(() => {
    const next = visitOutcomes.state().sending;
    if (next && !sending) passes++;
    sending = next;
  });
  phone.server.reply = (what) => {
    // Bound a feedback loop even when the wake rule breaks.
    if (what === 'operations' && ++registrations === 12) session.setForeground(false);
    return undefined;
  };
  phone.server.away = false;
  await send();
  await quiet();
  expect(registrations).toBeGreaterThan(0);
  expect(registrations).toBeLessThan(12);
  expect(passes).toBe(1);
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toContainEqual({ what: 'photos', stopped: false });
  expect(reported()).toEqual([]);
});

test('recorded time frees its outcome even if the previous clock list read failed', async () => {
  const { signIn, phone, endClock, report, outbox, reported, visitOutcomes } = app();
  await signIn('anna');
  let failed = false;
  phone.database.phone.meddle = (sql) => {
    if (!sql.includes('SELECT 1 FROM time_events WHERE user_id')) return;
    phone.database.phone.meddle = () => undefined;
    failed = true;
    throw new Error('busy');
  };
  phone.server.away = true;
  await endClock();
  const id = await report();
  expect(failed).toBe(true);
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'time', stopped: false }]);
  phone.server.away = false;
  await outbox.send();
  await quiet();
  expect(reported()).toEqual([[id, 'done']]);
});

test('releasing an expired sealed report offline clears its stop on the outcome even while it stays sent', async () => {
  const { signIn, phone, reports, draft, device, report, visitOutcomes, outcomeStore } = app();
  await signIn('anna');
  phone.server.reply = () => (phone.server.documents.length ? 'cut' : undefined);
  const written = await draft();
  await reports.finish(written);
  await quiet();
  await device.use((db) => db.run('UPDATE reports SET since=?', ['2001-01-01T00:00:00.000Z']));
  await report();
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'reports', stopped: true }]);
  expect(await reports.resend(written.reportId)).toBe(true);
  await quiet();
  expect(reports.state().reports?.[0]?.state).toBe('sent');
  const [stored] = await outcomeStore.read(anna);
  expect(stored?.ahead).toEqual([{ what: 'reports', stopped: false }]);
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual(stored?.ahead);
});

test('intermittent outcome reads during another job’s photo report add no operation requests', async () => {
  const requests: number[] = [];
  for (const limit of [0, 48, 96]) {
    const { signIn, phone, report, reports, draft, visitOutcomes, standing } = app();
    await signIn('anna');
    phone.server.reply = () => 'cut';
    const id = await report();
    expect(await standing()).toEqual([[id, 'sent', null]]);
    phone.server.away = true;
    expect(await reports.finish(await draft(crypto.randomUUID()))).toBe(true);
    await quiet();
    phone.server.away = false;
    phone.server.asked.length = 0;
    let reads = 0;
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith(LIST_OUTCOMES) && ++reads <= limit && reads % 2 === 0) throw new Error('busy');
    };
    await visitOutcomes.send();
    await quiet();
    expect(reads).toBeGreaterThan(1);
    requests.push(phone.server.asked.filter(({ what }) => what === 'operations').length);
  }
  const [control = 0] = requests;
  expect(control).toBeGreaterThan(0);
  expect(requests).toEqual([control, control, control]);
});

for (const timeAhead of [false, true])
  test(`a failed notice preserves the last good read with ${timeAhead ? 'time' : 'nothing'} ahead`, async () => {
    const { signIn, phone, report, reports, visitOutcomes, reported, outbox, endClock } = app();
    await signIn('anna');
    phone.server.away = true;
    if (timeAhead) await endClock();
    const id = await report();
    const before = visitOutcomes.state().outcomes;
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith(LIST_OUTCOMES)) throw new Error('busy');
    };
    phone.server.away = false;
    if (timeAhead) await outbox.send();
    else await reports.refresh();
    await quiet();
    expect(visitOutcomes.state().readFailed).toBe(true);
    expect(visitOutcomes.state().outcomes).toEqual(before);
    phone.database.phone.meddle = () => undefined;
    await reports.refresh();
    await quiet();
    expect(visitOutcomes.state().readFailed).toBe(false);
    expect(reported()).toEqual(timeAhead ? [[id, 'done']] : []);
  });

test('a burst of notices during one outcome read schedules one more read and no send', async () => {
  const { signIn, phone, report, material, reported } = app();
  await signIn('anna');
  phone.server.away = true;
  await report();
  phone.server.away = false;
  let reads = 0;
  phone.database.phone.meddle = (sql) => {
    if (!sql.includes('FROM visit_outcomes') || ++reads !== 1) return;
    for (let i = 0; i < 10; i++) material.counted(new Set());
  };
  await material.refresh();
  await quiet();
  expect(reads).toBe(2);
  expect(reported()).toEqual([]);
});

test('a failed opening read makes no request and leaves the pass for the next good notice', async () => {
  const { signIn, phone, report, visitOutcomes, standing, reports } = app();
  await signIn('anna');
  phone.server.reply = () => 'cut';
  const id = await report();
  expect(await standing()).toEqual([[id, 'sent', null]]);
  phone.server.asked.length = 0;
  phone.database.phone.meddle = (sql) => {
    if (!sql.startsWith(LIST_OUTCOMES)) return;
    phone.database.phone.meddle = () => undefined;
    throw new Error('busy');
  };
  await visitOutcomes.send();
  await quiet();
  expect(visitOutcomes.state().readFailed).toBe(true);
  expect(phone.server.asked).toEqual([]);
  await reports.refresh();
  await quiet();
  expect(phone.server.asked.map(({ what }) => what)).toEqual(['operations']);
});

test('a failed attachment read after time arrives waits for the app to return', async () => {
  const { signIn, phone, report, endClock, outbox, reports, reported, standing, comeBack } = app();
  await signIn('anna');
  phone.server.away = true;
  await endClock();
  const id = await report();
  phone.server.away = false;
  let reads = 0;
  phone.database.phone.meddle = (sql) => {
    // The notice, the opening read and the report refresh succeed. Reading what to attach fails.
    if (sql.startsWith(LIST_OUTCOMES) && ++reads === 4) throw new Error('busy');
  };
  await outbox.send();
  await quiet();
  expect(reads).toBeGreaterThanOrEqual(4);
  expect(await standing()).toEqual([[id, 'saved', null]]);
  expect(reported()).toEqual([]);
  await reports.refresh();
  await quiet();
  expect(reported()).toEqual([]);
  await comeBack();
  expect(reported()).toEqual([[id, 'done']]);
});

function failBookingRefresh(phone: ReturnType<typeof app>['phone']) {
  let reads = 0;
  phone.database.phone.meddle = (sql) => {
    // The delete and the release of dependent bookings read inside the transaction.
    if (sql.startsWith('SELECT position, operation_id, line_id') && ++reads === 3) throw new Error('busy');
  };
  return () => reads;
}

test('the last refused booking stops holding the outcome even if reading the list after deletion fails', async () => {
  const { signIn, phone, report, book, material, visitOutcomes, outcomeStore } = app();
  await signIn('anna');
  phone.material.reply = () => ({ outcome: 'conflict', code: 'version_conflict' });
  const booking = await book('take', crypto.randomUUID());
  await report();
  const shown = () => visitOutcomes.state().outcomes?.[0]?.ahead;
  expect(shown()).toEqual([{ what: 'material', stopped: true }]);
  phone.server.away = true;
  const reads = failBookingRefresh(phone);
  expect(await material.remove(booking)).toBe(true);
  await quiet();
  expect(reads()).toBeGreaterThanOrEqual(3);
  const [stored] = await outcomeStore.read(anna);
  expect(stored?.ahead).toEqual([]);
  expect(shown()).toEqual(stored?.ahead);
});

test('a second tap on the stale refused booking after deletion succeeds and refreshes the list', async () => {
  const { signIn, phone, book, material } = app();
  await signIn('anna');
  phone.material.reply = () => ({ outcome: 'conflict', code: 'version_conflict' });
  const booking = await book('take', crypto.randomUUID());
  failBookingRefresh(phone);
  expect(await material.remove(booking)).toBe(true);
  expect(material.state().bookings[0]?.operationId).toBe(booking);
  expect(await material.remove(booking)).toBe(true);
  expect(material.state().bookings).toEqual([]);
});

test('deleting a refused take sends its dependent return and then the outcome despite a failed refresh', async () => {
  const { signIn, phone, book, report, material, reported } = app();
  await signIn('anna');
  phone.material.reply = () => ({ outcome: 'conflict', code: 'version_conflict' });
  const line = crypto.randomUUID();
  const take = await book('take', line);
  const dependent = await book('return', line);
  const id = await report();
  expect(material.state().bookings.map(({ state }) => state)).toEqual(['refused', 'held']);
  phone.material.reply = () => undefined;
  const reads = failBookingRefresh(phone);
  const removed = await material.remove(take);
  await quiet();
  expect(reads()).toBeGreaterThanOrEqual(3);
  expect(phone.server.envelopes.map(({ operationId }) => operationId)).toEqual([take, dependent, id]);
  expect(phone.material.booked.get(dependent)?.action).toBe('return');
  expect(reported()).toEqual([[id, 'done']]);
  expect(removed).toBe(true);
});
