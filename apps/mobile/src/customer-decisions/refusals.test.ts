import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import { anna, quiet } from '../photos/fixtures';
import { app } from '../visit-outcome/fixtures';
import { waitingDecision } from './fixtures';

const NOW = new Date('2026-12-27T09:30:01.123Z');
beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

function verdict(operationId: string | undefined, outcome: string, code: string) {
  return operationId
    ? Response.json({ results: [{ operationId, outcome, code }] })
    : Response.json({ outcome, code }, { status: code === 'forbidden' ? 403 : 409 });
}

test('the office changes the revision between the draft and the ticket, keeping the drawing on its original revision', async () => {
  const { wire, office, steps, reports, decisions, id, preview, unsent, capture } = await waitingDecision();
  wire.changeRevision = true;
  await reports.send();
  expect(office.arrived()).toMatchObject({ decisions: 0, signatures: 0, changed: 1 });
  expect(office.evidenceOf(preview.draft.jobId)[0]?.revisionId).not.toBe(preview.draft.revisionId);
  expect(await decisions.status(id)).toMatchObject({
    progress: 'office_changed',
    revisionId: preview.draft.revisionId,
    edit: 'reconcile',
  });
  expect(await decisions.reopen(id, capture.operationId)).toBe(false);
  await reports.send();
  expect(steps()).toEqual(['draft', 'ticket']);
  expect(await unsent.count(anna)).toEqual([
    { kind: 'decisions', ids: [capture.operationId], here: 1, elsewhere: 0, sendable: 0 },
  ]);
});

for (const stage of ['ticket', 'register', 'decision'] as const)
  for (const [outcome, code] of [
    ['conflict', 'office_changed'],
    ['conflict', 'version_conflict'],
    ['rejected', 'idempotency_conflict'],
    ['rejected', 'not_found'],
    ['rejected', 'invalid'],
    ['rejected', 'forbidden'],
  ] as const)
    test(`${stage} refused with ${code} keeps the evidence sealed through restart`, async () => {
      const {
        phone,
        session,
        wire,
        reports,
        decisions,
        id,
        capture,
        device,
        report,
        outcomeStore,
        unsent,
        steps,
      } = await waitingDecision();
      wire.intercept = ({ step, operation }) =>
        step === stage ? verdict(operation?.operationId, outcome, code) : undefined;
      await reports.send();
      const before = steps();
      expect(before.at(-1)).toBe(stage);
      expect(await decisions.status(id)).toMatchObject({
        progress: code,
        edit: code === 'forbidden' ? 'forbidden' : 'reconcile',
      });
      expect(await decisions.reopen(id, capture.operationId)).toBe(false);
      await report();
      expect((await outcomeStore.read(anna))[0]?.ahead).toEqual([{ what: 'decisions', stopped: true }]);
      expect((await unsent.count(anna)).map((row) => row.sendable)).toEqual([0, 0]);
      session.setForeground(false);
      delete wire.intercept;
      const next = app(phone);
      await next.signIn('anna');
      expect(steps()).toEqual(before);
      expect(
        await device.use((db) => db.first('SELECT 1 AS held FROM customer_decisions WHERE png IS NOT NULL')),
      ).toEqual({ held: 1 });
      expect(next.reported()).toEqual([]);
      expect(next.reports.state().waiting).toMatchObject([{ reportId: id, refusal: code, canResend: false }]);
    });

for (const stage of ['register', 'decision'] as const)
  test(`upload_missing at ${stage} reconciles on the next trigger and never repeats known bytes`, async () => {
    const { wire, office, reports, steps, decisions, id, comeBack } = await waitingDecision();
    wire.intercept = ({ step, operation }) =>
      step === stage ? verdict(operation?.operationId, 'retry', 'upload_missing') : undefined;
    await reports.send();
    expect(await decisions.status(id)).toMatchObject({ progress: 'uploading' });
    const before = steps();
    expect(before.at(-1)).toBe(stage);
    delete wire.intercept;
    await reports.refresh();
    await quiet();
    expect(steps()).toEqual(before);
    await comeBack();
    expect(steps().slice(before.length)).toEqual(
      stage === 'decision' ? ['state', 'decision'] : ['state', 'register', 'decision'],
    );
    expect(office.arrived()).toMatchObject({ signatures: 1, decisions: 1 });
  });

test('an acknowledged PUT with missing bytes needs a new ticket for the same document', async () => {
  const { wire, steps, office, reports } = await waitingDecision();
  wire.intercept = ({ step }) => (step === 'PUT' ? new Response() : undefined);
  await reports.send();
  expect(steps()).toEqual(['draft', 'ticket', 'PUT', 'register']);
  delete wire.intercept;
  await reports.send();
  expect(steps().slice(4)).toEqual(['state', 'ticket', 'PUT', 'register', 'decision']);
  expect(
    new Set(wire.requests.filter((item) => item.step === 'ticket').map((item) => item.init?.body)).size,
  ).toBe(1);
  expect(office.arrived()).toMatchObject({ signatures: 1, decisions: 1 });
});

for (const fault of [
  'unavailable',
  'unauthenticated',
  'organization_mismatch',
  'wrong id',
  'server down',
  'unknown success',
])
  test(`${fault} leaves the decision for a later ordinary trigger`, async () => {
    const { wire, office, reports, steps, decisions, id, comeBack } = await waitingDecision();
    wire.intercept = ({ step, operation }) => {
      if (step !== 'decision') return;
      if (fault === 'server down') return new Response(null, { status: 503 });
      if (fault === 'wrong id') return verdict(crypto.randomUUID(), 'accepted', 'accepted');
      if (fault === 'unknown success') return Response.json({ results: [] });
      return verdict(operation?.operationId, fault === 'organization_mismatch' ? 'rejected' : 'retry', fault);
    };
    await reports.send();
    await reports.refresh();
    await quiet();
    expect(steps()).toEqual(['draft', 'ticket', 'PUT', 'register', 'decision']);
    expect(await decisions.status(id)).toMatchObject({ progress: 'deciding' });
    delete wire.intercept;
    await comeBack();
    expect(office.arrived()).toMatchObject({ signatures: 1, decisions: 1 });
    expect(steps().slice(5)).toEqual(['decision']);
  });

for (const code of ['forbidden', 'office_changed'])
  test(`a full disk cannot erase ${code} and restart only expires lost access`, async () => {
    const { wire, phone, reports, session, steps, id, capture } = await waitingDecision();
    wire.intercept = ({ step, operation }) => {
      if (step !== 'decision') return;
      phone.database.phone.meddle = (sql) => {
        if (sql.startsWith('UPDATE customer_decisions')) throw new Error('disk full');
      };
      return verdict(operation?.operationId, code === 'forbidden' ? 'rejected' : 'conflict', code);
    };
    await reports.send();
    session.setForeground(false);
    expect(await phone.database.parts.readRefusals()).toContain(capture.operationId);
    expect(reports.state().failed).toBe(true);
    expect(reports.state().waiting).toEqual([]);
    expect(reports.state().arrived).toEqual([]);
    phone.database.phone.meddle = () => undefined;
    delete wire.intercept;
    const restart = app(phone);
    await restart.signIn('anna');
    expect(await restart.reports.decisions.status(id)).toMatchObject({ progress: code });
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS));
    await restart.comeBack();
    expect(await restart.unsent.held()).toEqual(code === 'forbidden' ? [] : ['decisions']);
    expect(steps()).toEqual(['draft', 'ticket', 'PUT', 'register', 'decision']);
  });

for (const photo of [false, true])
  for (const state of [false, true])
    test(`a forbidden ${photo ? 'photo' : 'signature'} ${state ? 'state' : 'ticket'} survives sign-out during the membership check`, async () => {
      const { wire, steps, reports, session, signIn, decisions, id, phone } = await waitingDecision(photo);
      if (state) {
        wire.intercept = ({ step }) => {
          if (step === (photo ? 'photo PUT' : 'PUT')) throw new Error('cut');
        };
        await reports.send();
      }
      const refused = state ? 'state' : photo ? 'photo ticket' : 'ticket';
      wire.intercept = ({ step }) =>
        step === refused ? verdict(undefined, 'rejected', 'forbidden') : undefined;
      const token = session.accessToken;
      let held: unknown;
      session.accessToken = (...args) => {
        if (steps().at(-1) === refused) {
          held = phone.database.phone.file?.sqlite.query('SELECT lost_at FROM customer_decisions').get();
          session.signOutHere();
        }
        return token(...args);
      };
      await reports.send();
      const before = steps();
      expect(session.state().status).toBe('signedOut');
      expect(held).toEqual({ lost_at: NOW.toISOString() });
      delete wire.intercept;
      session.accessToken = token;
      await signIn('anna');
      expect(steps()).toEqual(before);
      expect(await decisions.status(id)).toMatchObject({ edit: 'forbidden' });
    });
