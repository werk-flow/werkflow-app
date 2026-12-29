import { expect, test } from 'bun:test';
import { customerDecisionPayloadSchema } from '@werkflow/contracts/customer-decision';
import { z } from '@werkflow/contracts/zod';
import { anna, quiet } from '../photos/fixtures';
import { app } from '../visit-outcome/fixtures';
import { waitingDecision, PNG } from './fixtures';

const evidence = z.object({
  operation_id: z.string(),
  draft_operation_id: z.string(),
  draft: z.string(),
  payload: z.string(),
  changed_at: z.string(),
  captured_at: z.string(),
  png: z.unknown(),
});
const order = ['draft', 'ticket', 'PUT', 'register', 'decision'] as const;
const arrived = {
  reports: [{ title: 'Test', photos: 0 }],
  signatures: 1,
  decisions: 1,
  photos: 0,
  changed: 0,
  signedChanges: 0,
  jpeg: true,
};

for (const step of [...order, 'state'] as const)
  for (const cut of ['before request', 'lost reply', 'after answer', 'before commit'])
    test(`${step} interrupted ${cut}: restart delivers one frozen report, drawing and answer`, async () => {
      const { phone, office, wire, steps, reports, session, id, decisions, device } = await waitingDecision();
      const saved = evidence.parse(await device.use((db) => db.first('SELECT * FROM customer_decisions')));
      const payload = customerDecisionPayloadSchema.parse(JSON.parse(saved.payload));
      if (!payload.signature) throw new Error('Missing signature');
      if (step === 'state') {
        wire.intercept = ({ step }) => {
          if (step === 'PUT') throw new Error('cut');
        };
        await reports.send();
        expect(steps()).toEqual(['draft', 'ticket', 'PUT']);
      }
      let interrupted = false;
      function interrupt(): never {
        phone.database.phone.meddle = () => undefined;
        interrupted = true;
        phone.server.away = true;
        throw new Error('interrupted');
      }
      wire.intercept = (request, deliver) => {
        if (request.step !== step) return;
        if (cut === 'before request') return interrupt();
        const response = deliver();
        if (cut === 'lost reply') return interrupt();
        let writing = false;
        phone.database.phone.meddle = (sql) => {
          if (/^(UPDATE|DELETE FROM) customer_decisions/.test(sql)) writing = true;
          if (writing && (cut === 'after answer' || sql === 'COMMIT')) interrupt();
        };
        return response;
      };
      await reports.send();
      await quiet();
      session.setForeground(false);
      phone.database.phone.meddle = () => undefined;
      expect(interrupted).toBe(true);
      expect(await decisions.status(id)).toMatchObject({
        operationId: saved.operation_id,
        edit: 'reconcile',
      });
      expect(evidence.parse(await device.use((db) => db.first('SELECT * FROM customer_decisions')))).toEqual(
        saved,
      );
      delete wire.intercept;
      phone.server.away = false;
      const restarted = app(phone);
      await restarted.signIn('anna');
      expect(office.arrived()).toEqual(arrived);
      expect(await restarted.unsent.count(anna)).toEqual([]);
      expect(await restarted.reports.decisions.status(id)).toBeNull();
      const sent = wire.requests.flatMap(({ operation }) => (operation ? [operation] : []));
      for (const operation of sent) {
        expect(operation.actorUserId).toBe(anna.userId);
        expect(operation.organizationId).toBe(anna.organizationId);
        if (operation.operationId === saved.draft_operation_id)
          expect([operation.capturedAt, JSON.stringify(operation.payload)]).toEqual([
            saved.changed_at,
            saved.draft,
          ]);
        else if (operation.operationId === saved.operation_id)
          expect([operation.capturedAt, JSON.stringify(operation.payload)]).toEqual([
            saved.captured_at,
            saved.payload,
          ]);
        else
          expect([operation.operationId, operation.capturedAt]).toEqual([
            payload.signature.documentId,
            saved.captured_at,
          ]);
      }
      expect(steps().filter((value) => value === 'PUT')).toHaveLength(
        step === 'state' || (step === 'PUT' && cut === 'before request') ? 2 : 1,
      );
      if (step === 'PUT') expect(steps()[steps().indexOf('PUT') + 1]).toBe('state');
    });

test('two callers send ordinary photos first and PUT the exact drawing without credentials', async () => {
  const { phone, office, wire, steps, reports, send, preview } = await waitingDecision(true);
  await Promise.all([reports.send(), send()]);
  await quiet();
  expect(steps()).toEqual(['photo ticket', 'photo PUT', 'photo register', ...order]);
  expect(office.arrived()).toEqual({ ...arrived, reports: [{ title: 'Test', photos: 1 }], photos: 1 });
  const ticket = wire.requests.find((item) => item.step === 'ticket')?.init;
  expect(JSON.parse(String(ticket?.body))).toMatchObject({
    signature: { artifactId: preview.draft.artifactId, revisionId: preview.draft.revisionId },
    sizeBytes: PNG.byteLength,
    contentType: 'image/png',
    jobId: preview.draft.jobId,
  });
  const put = wire.requests.find((item) => item.step === 'PUT')?.init;
  expect(put).toMatchObject({
    headers: { 'Content-Type': 'image/png' },
    credentials: 'omit',
    redirect: 'manual',
  });
  expect(new Headers(put?.headers).has('Authorization')).toBe(false);
  expect(put?.body instanceof ArrayBuffer && new Uint8Array(put.body)).toEqual(PNG);
  expect(phone.disk.kept.size).toBe(0);
});

test('a refusal with a statement and no drawing bypasses all upload steps', async () => {
  const { reports, office, steps } = await waitingDecision(false, false);
  await reports.send();
  expect(steps()).toEqual(['draft', 'decision']);
  expect(office.arrived()).toEqual({ ...arrived, signatures: 0 });
});
