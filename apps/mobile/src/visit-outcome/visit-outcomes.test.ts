import { describe, expect, test } from 'bun:test';
import { JOB_VISIT_OUTCOME_KIND, TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import { newMaterialPhone } from '../material/fixtures';
import { anna, ben, JOB, quiet } from '../photos/fixtures';
import { OTHER_ORGANIZATION } from '../session/fixtures';
import { app, DONE, NOT_POSSIBLE, PARTIAL } from './fixtures';
import { isReportedDone } from './visit-outcomes';

const LINE = 'd0000000-0000-4000-8000-000000000001';
const OTHER_JOB = 'c0000000-0000-4000-8000-000000000002';

/** Anna in the app on a phone without signal, except for the question who she is. */
async function withoutSignal(phone = newMaterialPhone()) {
  phone.server.reply = () => 'cut';
  const running = app(phone);
  await running.signIn('anna');
  return running;
}
const signal = (phone: ReturnType<typeof newMaterialPhone>): void =>
  void (phone.server.reply = () => undefined);
/** Anna with a „done“ the server refused with `code`, and how often the server was asked about it. */
async function refused(code: string, gates?: string[]) {
  const running = app();
  await running.signIn('anna');
  const pressed = running.visitOutcomes.press(DONE);
  if (!pressed) throw new Error('Nobody is signed in.');
  const { operationId: id, capturedAt } = pressed;
  const { server } = running.phone;
  server.reply = (what) =>
    what === 'operations'
      ? Response.json({ results: [{ operationId: id, outcome: 'conflict', code, ...(gates && { gates }) }] })
      : undefined;
  await running.visitOutcomes.save(pressed, null);
  await quiet();
  const sends = () => server.asked.filter(({ what }) => what === 'operations').length;
  return { ...running, id, capturedAt, sends };
}

describe('a report', () => {
  test('of each outcome is kept without signal and over a restart, and the server takes it once', async () => {
    for (const outcome of [DONE, PARTIAL, NOT_POSSIBLE]) {
      const phone = newMaterialPhone();
      const first = await withoutSignal(phone);
      const id = await first.report(outcome);
      expect(first.visitOutcomes.state().outcomes).toMatchObject([{ operationId: id, report: outcome }]);
      expect(first.reported()).toEqual([]);

      signal(phone);
      const second = app(phone);
      await second.session.restore();
      await second.client.checkAccess();
      await quiet();
      expect(second.reported()).toEqual([[id, outcome.outcome]]);
      expect(await second.standing()).toEqual([]);
      expect(await second.box.read(anna)).toEqual([]);
      await second.comeBack();
      expect(second.reported()).toHaveLength(1);
    }
  });

  test('that arrived is told apart from one on the phone, and its job is read again', async () => {
    const { visitOutcomes, report, answeredJobs, signIn } = app();
    await signIn('anna');
    await report(PARTIAL);
    expect(visitOutcomes.state()).toMatchObject({
      outcomes: [],
      arrived: [{ report: PARTIAL }],
      sending: false,
    });
    expect(answeredJobs).toEqual([JOB]);
  });

  test('is one report, however often its button is pressed', async () => {
    const { visitOutcomes, phone, reported, standing } = await withoutSignal();
    const pressed = visitOutcomes.press(DONE);
    if (!pressed) throw new Error('Nobody is signed in.');
    const saves = [visitOutcomes.save(pressed, null), visitOutcomes.save(pressed, null)];
    expect(await Promise.all(saves)).toEqual(['on_device', 'on_device']);
    // A second screen of the same job does not know the first one's report.
    const other = visitOutcomes.press(PARTIAL);
    if (!other) throw new Error('Nobody is signed in.');
    expect(await visitOutcomes.save(other, null)).toBe('decided');
    expect(await standing()).toHaveLength(1);
    signal(phone);
    await visitOutcomes.send();
    await quiet();
    expect(reported()).toEqual([[pressed.operationId, 'done']]);
  });

  test('says so when the phone could not keep it, and the same one can be saved again', async () => {
    const { visitOutcomes, phone, standing } = await withoutSignal();
    const pressed = visitOutcomes.press(DONE);
    if (!pressed) throw new Error('Nobody is signed in.');
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO visit_outcomes')) throw new Error('disk full');
    };
    expect(await visitOutcomes.save(pressed, null)).toBe('not_saved');
    phone.database.phone.meddle = () => undefined;
    expect(await visitOutcomes.save(pressed, null)).toBe('on_device');
    expect(await standing()).toEqual([[pressed.operationId, 'saved', null]]);
  });

  test('whose answer was lost goes again under its id, and nobody changes it before the answer', async () => {
    const { phone, visitOutcomes, report, reported, standing } = await withoutSignal();
    phone.server.reply = (what) => (what === 'operations' ? 'lost' : undefined);
    const id = await report(DONE);
    expect(await standing()).toEqual([[id, 'sent', null]]);
    const other = visitOutcomes.press(PARTIAL);
    if (!other) throw new Error('Nobody is signed in.');
    expect(await visitOutcomes.save(other, id)).toBe('decided');
    await visitOutcomes.remove(id);
    expect(await standing()).toEqual([[id, 'sent', null]]);
    signal(phone);
    await visitOutcomes.send();
    await quiet();
    // It arrived while its person still changed it.
    expect(await visitOutcomes.save(other, id)).toBe('decided');
    expect(new Set(reported().map(([operationId]) => operationId))).toEqual(new Set([id]));
    expect(await standing()).toEqual([]);
  });

  test('belongs to its person and organization, on a phone others use too', async () => {
    const { phone, session, signIn, report, reported, standing, visitOutcomes, unsent } =
      await withoutSignal();
    const id = await report(DONE);
    session.signOutHere();
    signal(phone);
    await signIn('ben');
    expect(visitOutcomes.state().outcomes).toEqual([]);
    expect(await standing(ben)).toEqual([]);
    expect(reported()).toEqual([]);
    expect(await unsent.count({ ...anna, organizationId: OTHER_ORGANIZATION })).toEqual([
      { kind: 'outcomes', here: 0, elsewhere: 1, sendable: 0 },
    ]);
    session.signOutHere();
    await signIn('anna');
    expect(reported()).toEqual([[id, 'done']]);
  });
});

describe('the order', () => {
  test('a report waits for unsent time, and goes once the end of the clock is through', async () => {
    const { phone, endClock, report, reported, visitOutcomes, outbox } = await withoutSignal();
    await endClock();
    const id = await report(DONE);
    signal(phone);
    // The report's own way to the server is open first, and it still waits.
    await visitOutcomes.send();
    await quiet();
    expect(reported()).toEqual([]);
    expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'time', stopped: false }]);
    await outbox.send();
    await quiet();
    expect(phone.server.envelopes.map(({ kind }) => kind)).toEqual([
      TIME_TRANSITION_KIND,
      JOB_VISIT_OUTCOME_KIND,
    ]);
    expect(reported()).toEqual([[id, 'done']]);
  });

  test('a report waits for a saved Arbeitsnachweis of its job with its photo, and not for one of another', async () => {
    const { phone, draft, reports, report, reported, visitOutcomes } = await withoutSignal();
    await reports.finish(await draft(OTHER_JOB));
    await reports.finish(await draft());
    await quiet();
    const [other, own] = reports.state().reports ?? [];
    const id = await report(DONE);
    expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([
      { what: 'reports', stopped: false },
      { what: 'photos', stopped: false },
    ]);
    // Storage takes the photo of the other job never, and it holds nothing back.
    phone.disk.transfer = (_, name) =>
      name === other?.photos[0]?.documentId ? Promise.resolve(503) : undefined;
    signal(phone);
    await visitOutcomes.send();
    await quiet();
    expect([...phone.server.drafts.values()].map(({ artifactId }) => artifactId)).toEqual([
      own?.reportId ?? '',
    ]);
    expect(reported()).toEqual([[id, 'done']]);
    expect(phone.server.envelopes.at(-1)?.kind).toBe(JOB_VISIT_OUTCOME_KIND);
  });

  test('a draft holds no report, and stays on the phone with its photo', async () => {
    const { phone, draft, report, reported, reports } = await withoutSignal();
    await draft();
    signal(phone);
    const id = await report(DONE);
    expect(reported()).toEqual([[id, 'done']]);
    expect(reports.state().reports).toMatchObject([{ state: 'draft', photos: [{ state: 'saved' }] }]);
  });

  test('a report waits for a booking of its job that stands on a refused one, until its person clears it', async () => {
    const { phone, book, material, report, reported, visitOutcomes, unsent } = await withoutSignal();
    signal(phone);
    phone.material.reply = () => ({ outcome: 'conflict', code: 'version_conflict' });
    // Another job's refusal holds nothing back.
    await book('take', OTHER_JOB, OTHER_JOB);
    const taken = await book('take', LINE);
    await book('return', LINE);
    expect(material.state().bookings.map(({ state }) => state)).toEqual(['refused', 'refused', 'held']);
    const id = await report(DONE);
    expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'material', stopped: true }]);
    expect(reported()).toEqual([]);
    // No „Jetzt senden“ helps before its person was there.
    expect(await unsent.count(anna)).toContainEqual({
      kind: 'outcomes',
      here: 1,
      elsewhere: 0,
      sendable: 0,
    });
    phone.material.reply = () => undefined;
    await material.remove(taken);
    await quiet();
    expect(reported()).toEqual([[id, 'done']]);
    expect(phone.server.envelopes.at(-1)?.kind).toBe(JOB_VISIT_OUTCOME_KIND);
  });

  test('a report waits for an Arbeitsnachweis that stopped, and goes once its person deletes it', async () => {
    const { phone, draft, reports, report, reported, visitOutcomes } = await withoutSignal();
    const written = await draft();
    const [{ documentId = '' } = {}] = reports.state().reports?.[0]?.photos ?? [];
    phone.disk.kept.delete(documentId);
    signal(phone);
    await reports.finish(written);
    await quiet();
    const id = await report(DONE);
    expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([
      { what: 'reports', stopped: false },
      { what: 'photos', stopped: true },
    ]);
    expect(reported()).toEqual([]);
    await reports.remove(written.reportId);
    await quiet();
    expect(reported()).toEqual([[id, 'done']]);
  });
});

describe('a refused report', () => {
  test('names its gates, stays over a restart, and goes again under the same id and time', async () => {
    const gates = ['running_clock', 'open_required_instructions'];
    const { phone, id, capturedAt, visitOutcomes, sends, standing, answeredJobs, box } = await refused(
      'completion_blocked',
      gates,
    );
    expect(visitOutcomes.state().outcomes).toMatchObject([
      { operationId: id, state: 'stopped', reason: 'completion_blocked', gates, report: DONE },
    ]);
    expect(answeredJobs).toEqual([JOB]);
    expect(await box.read(anna)).toEqual([]);

    const later = app(phone);
    await later.session.restore();
    await later.client.checkAccess();
    await quiet();
    expect(sends()).toBe(1);
    expect(await later.standing()).toEqual([[id, 'stopped', 'completion_blocked']]);

    signal(phone);
    expect(await later.visitOutcomes.resend(id)).toBe(true);
    await quiet();
    expect(phone.server.envelopes).toMatchObject([{ operationId: id, capturedAt, payload: DONE }]);
    expect(await standing()).toEqual([]);
  });

  test('is changed to another outcome as a new operation', async () => {
    const { phone, id, report, reported, standing } = await refused('completion_blocked', ['open_blockers']);
    signal(phone);
    const changed = await report(PARTIAL, id);
    expect(changed).not.toBe(id);
    expect(reported()).toEqual([[changed, 'partial']]);
    expect(await standing()).toEqual([]);
  });

  test('is deleted when its person gives it up', async () => {
    const { phone, id, visitOutcomes, sends, standing } = await refused('office_changed');
    signal(phone);
    expect(await visitOutcomes.remove(id)).toBe(true);
    await quiet();
    expect(await standing()).toEqual([]);
    expect(sends()).toBe(1);
    expect(visitOutcomes.state().arrived).toEqual([]);
  });

  test('for lost access never goes again, and leaves the phone after its time', async () => {
    const { phone, id, visitOutcomes, sends, standing, outcomeStore } = await refused('forbidden');
    signal(phone);
    await visitOutcomes.resend(id);
    await quiet();
    expect(sends()).toBe(1);
    const [lost] = await outcomeStore.read(anna);
    const over = Date.parse(lost?.since ?? '') + DRAFT_NO_ACCESS_KEPT_MS;
    await outcomeStore.forgetLost(new Date(over - 1));
    expect(await standing()).toEqual([[id, 'stopped', 'forbidden']]);
    await outcomeStore.forgetLost(new Date(over));
    expect(await standing()).toEqual([]);
  });
});

test('only „Erledigt“ makes more work no next step, from the tap until a newer pack of the job', async () => {
  const isDone = (running: ReturnType<typeof app>, confirmedAt = new Date(0).toISOString(), jobId = JOB) =>
    isReportedDone(running.visitOutcomes.state(), jobId, confirmedAt);
  for (const outcome of [PARTIAL, NOT_POSSIBLE]) {
    const running = await withoutSignal();
    await running.report(outcome);
    expect(isDone(running)).toBe(false);
  }
  const running = await withoutSignal();
  expect(isDone(running)).toBe(false);
  await running.report(DONE);
  // It lies on the phone, so no pack knows of it yet, however new.
  const later = '2099-01-01T00:00:00.000Z';
  expect([isDone(running), isDone(running, later), isDone(running, later, OTHER_JOB)]).toEqual([
    true,
    true,
    false,
  ]);

  signal(running.phone);
  await running.visitOutcomes.send();
  await quiet();
  expect(running.visitOutcomes.state()).toMatchObject({ outcomes: [], arrived: [{ report: DONE }] });
  expect([isDone(running), isDone(running, later)]).toEqual([true, false]);
});
