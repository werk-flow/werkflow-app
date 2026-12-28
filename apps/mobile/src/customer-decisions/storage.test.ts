import { afterEach, beforeEach, expect, expectTypeOf, setSystemTime, test } from 'bun:test';
import { WORK_ARTIFACT_DRAFT_KIND } from '@werkflow/contracts/operations';
import { customerDecisionPayloadSchema } from '@werkflow/contracts/customer-decision';
import { z } from '@werkflow/contracts/zod';
import { createPhotoStore } from '../photos/photo-store';
import { anna, quiet } from '../photos/fixtures';
import { createDeviceStore, type DeviceStore } from '../store/device-store';
import { blockedPhotoMessage } from '../decision-messages';
import { deletionQuestion, reportView } from '../report-messages';
import { app } from '../visit-outcome/fixtures';
import { ANSWER, PNG, previewing, waitingDecision, WORDING } from './fixtures';

const NOW = new Date('2026-12-27T09:30:01.123Z');
beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

const evidence = (device: DeviceStore) =>
  device.use(async (db) =>
    z
      .array(
        z.object({
          draft: z.string(),
          wording: z.string(),
          payload: z.string(),
          operation_id: z.string(),
          draft_operation_id: z.string(),
          changed_at: z.string(),
          captured_at: z.string(),
          png: z.unknown(),
          progress: z.string(),
        }),
      )
      .parse(await db.all('SELECT * FROM customer_decisions', [])),
  );

test('a double tap freezes one normalized draft and one drawing across restart and rollback', async () => {
  const { preview, capture, phone, device, reports, id } = await previewing(true);
  const second = preview.capture({ ...ANSWER, reason: 'Anderer Grund' }, null);
  expect(await Promise.all([capture.save(), second?.save()])).toEqual(['on_device', 'not_saved']);
  const restarted = app(phone);
  await restarted.session.restore();
  await quiet();
  const [row, ...others] = await evidence(restarted.device);
  if (!row) throw new Error('Missing decision');
  expect(others).toEqual([]);
  expect(row).toMatchObject({
    wording: WORDING,
    operation_id: capture.operationId,
    progress: 'local',
    changed_at: NOW.toISOString(),
    draft: JSON.stringify(preview.draft),
    captured_at: NOW.toISOString(),
  });
  expect(preview.draft.photos).toHaveLength(1);
  expect(row.png instanceof Uint8Array && [...row.png]).toEqual([...PNG]);
  const payload = customerDecisionPayloadSchema.parse(JSON.parse(row.payload));
  expect(payload).toMatchObject({
    decision: ANSWER.decision,
    reason: 'Testgrund',
    signer: { name: 'Test', relationship: 'Mieterin', role: 'Kontakt' },
    artifactId: id,
    revisionId: preview.draft.revisionId,
    recorderId: anna.userId,
  });
  const ids = new Set([
    row.operation_id,
    row.draft_operation_id,
    payload.signature?.actionId,
    payload.signature?.documentId,
  ]);
  expect(ids.has(undefined)).toBe(false);
  expect(ids.size).toBe(4);
  expect(phone.disk.kept.size).toBe(1);
  expect(phone.disk.cache.size).toBe(0);
  expect(reports.state().reports?.[0]?.state).toBe('ready');
  expect(restarted.reports.state().reports?.[0]?.decision?.answer).toBe(ANSWER.decision);
  const rollback = createDeviceStore(phone.database.parts, []);
  expect(await rollback.use((db) => db.first('SELECT state, report_id FROM reports'))).toEqual({
    state: 'ready',
    report_id: id,
  });
  expect(await evidence(device)).toEqual([row]);
});

for (const stage of ['INSERT INTO customer_decisions', 'COMMIT'])
  test(`a full disk at ${stage} leaves a draft, retry keeps all ids and times`, async () => {
    const { device, phone, capture, reports, preview } = await previewing();
    let tried: unknown[] = [];
    phone.database.phone.meddle = (sql) => {
      if (!sql.startsWith(stage)) return;
      phone.database.phone.meddle = () => undefined;
      if (stage === 'COMMIT')
        tried = phone.database.phone.file?.sqlite.query('SELECT * FROM customer_decisions').all() ?? [];
      throw new Error('disk full');
    };
    expect(await capture.save()).toBe('not_saved');
    expect(reports.state().reports?.[0]?.state).toBe('draft');
    expect(await evidence(device)).toEqual([]);
    setSystemTime(new Date('2026-12-27T11:00:00Z'));
    expect(await capture.save()).toBe('on_device');
    expect(await evidence(device)).toMatchObject([
      {
        operation_id: capture.operationId,
        captured_at: NOW.toISOString(),
        draft: JSON.stringify(preview.draft),
      },
    ]);
    if (stage === 'COMMIT')
      expect(await device.use((db) => db.all('SELECT * FROM customer_decisions', []))).toEqual(tried);
  });

test('a refusal with a statement but no ink needs no upload', async () => {
  const { preview, device } = await previewing();
  const capture = preview.capture({ ...ANSWER, decision: 'customer_refused' }, null);
  expect(await capture?.save()).toBe('on_device');
  const [row] = await evidence(device);
  expect(row?.png).toBeNull();
  expect(customerDecisionPayloadSchema.parse(JSON.parse(row?.payload ?? 'null')).signature).toBeUndefined();
});

test('the readonly preview waits for writes and photo conversion', async () => {
  const { reports, decisions, open, preview, capture, device, cached } = await previewing();
  const writing = reports.write(open);
  expect(await decisions.preview(open, WORDING)).toBeNull();
  await writing;
  const importing = reports.addPhotos(open, [cached()]);
  expect(await decisions.preview(open, WORDING)).toBeNull();
  await importing;
  expect(await capture.save()).toBe('not_saved');
  expectTypeOf(preview).toEqualTypeOf<Readonly<typeof preview>>();
  expectTypeOf(preview.draft.photos).toEqualTypeOf<
    readonly { readonly documentId: string; readonly linkId: string }[]
  >();
  expect(await evidence(device)).toEqual([]);
});

for (const missing of ['marked missing', 'lost before upload'])
  test(`a photo ${missing} after preview prevents saving even when its link has not changed`, async () => {
    const { device, preview, decisions, open, capture, reports, phone } = await previewing(true);
    const [photo] = preview.draft.photos;
    if (!photo) throw new Error('Missing photo');
    if (missing === 'marked missing')
      await createPhotoStore(device).stop(anna, photo.documentId, 'file_missing');
    else phone.disk.kept.delete(photo.documentId);
    expect(await capture.save()).toBe('not_saved');
    expect(await evidence(device)).toEqual([]);
    const blocked: string[] = [];
    expect(
      await decisions.preview(open, WORDING, (position) => blocked.push(blockedPhotoMessage(position))),
    ).toBeNull();
    expect(blocked).toEqual([
      'Foto 1 fehlt oder wurde nicht angenommen. Entferne oder ersetze es und öffne die Vorschau erneut.',
    ]);
    expect(await reports.removePhoto(photo.documentId)).toBe(true);
    expect((await decisions.preview(open, WORDING))?.draft.photos).toEqual([]);
  });

test('a lost local file blocks signing after an interrupted PUT until the server confirms the bytes', async () => {
  const { device, preview, decisions, open, capture, phone } = await previewing(true);
  const photos = createPhotoStore(device);
  const [photo] = await photos.read(anna);
  if (!photo) throw new Error('Missing photo');
  await photos.uploading(anna, photo.documentId);
  phone.disk.kept.delete(photo.documentId);
  expect(await decisions.preview(open, WORDING)).toBeNull();
  expect(await capture.save()).toBe('not_saved');
  expect(await evidence(device)).toEqual([]);
  await photos.uploaded(anna, photo);
  expect((await decisions.preview(open, WORDING))?.draft.photos).toEqual(preview.draft.photos);
  expect(await capture.save()).toBe('on_device');
});

test('a registered photo needs no local file to sign', async () => {
  const { device, preview, decisions, open, capture, phone } = await previewing(true);
  const [photo] = preview.draft.photos;
  if (!photo) throw new Error('Missing photo');
  await createPhotoStore(device).registered(anna, photo.documentId);
  phone.disk.kept.delete(photo.documentId);
  expect((await decisions.preview(open, WORDING))?.draft.photos).toEqual(preview.draft.photos);
  expect(await capture.save()).toBe('on_device');
});

test('a rejected upload can be retried with the signed photo links unchanged', async () => {
  const { device, preview, decisions, open, capture, reports, id, phone } = await previewing(true);
  const [photo] = preview.draft.photos;
  if (!photo) throw new Error('Missing photo');
  await createPhotoStore(device).stop(anna, photo.documentId, 'invalid');
  expect((await decisions.preview(open, WORDING))?.draft.photos).toEqual(preview.draft.photos);
  expect(await capture.save()).toBe('on_device');
  phone.server.away = false;
  expect(await reports.resend(id)).toBe(true);
  await quiet();
  expect<Array<typeof preview.draft>>([...phone.server.drafts.values()]).toEqual([preview.draft]);
});

test('a same-tick text change after preview makes that capture stale', async () => {
  const { reports, open, capture, device, decisions } = await previewing();
  expect(
    await reports.write({
      ...open,
      form: { ...open.form, texts: { ...open.form.texts, title: 'Geändert' } },
    }),
  ).toBe(true);
  expect(await decisions.preview(open, WORDING)).toBeNull();
  expect(await capture.save()).toBe('not_saved');
  expect(await evidence(device)).toEqual([]);
});

test('confirmed editing deletes the decision and ink atomically, rejects stale writes and needs a fresh review', async () => {
  const { reports, open, id, preview, capture, decisions, device, phone } = await previewing(true);
  expect(await capture.save()).toBe('on_device');
  const ready = reports.state().reports?.[0];
  if (!ready) throw new Error('Missing report');
  expect(reportView(ready, false).steps).toEqual({ edit: false, send: 'now', remove: false });
  expect(await reports.remove(id, capture.operationId)).toBe(false);
  const [photo] = preview.draft.photos;
  if (!photo) throw new Error('Missing photo');
  expect(await reports.open(id)).toBeNull();
  expect(await reports.removePhoto(photo.documentId)).toBe(false);
  expect(await reports.remove(id)).toBe(false);
  expect(await reports.write(open)).toBe(false);
  expect(await decisions.reopen(id, crypto.randomUUID())).toBe(false);
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('DELETE FROM customer_decisions')) throw new Error('disk full');
  };
  expect(await decisions.reopen(id, capture.operationId)).toBe(false);
  phone.database.phone.meddle = () => undefined;
  expect(await evidence(device)).toHaveLength(1);
  expect(reports.state().reports?.[0]).toMatchObject({ state: 'ready', form: open.form });
  expect(await decisions.reopen(id, capture.operationId)).toBe(true);
  expect(await evidence(device)).toEqual([]);
  expect(await reports.write(open)).toBe(false);
  const next = await reports.open(id);
  if (!next) throw new Error('Missing draft');
  expect(next.form.revisionId).not.toBe(open.form.revisionId);
  expect(await capture.save()).toBe('not_saved');
  expect(await decisions.status(id)).toBeNull();
  expect((await decisions.preview(next, WORDING))?.draft.photos).toEqual(preview.draft.photos);
});

test('a lost report reply seals the exact preview, replay drops only the draft and keeps the decision', async () => {
  const { reports, id, capture, preview, phone, device, box, decisions, comeBack } = await previewing(true);
  expect(await capture.save()).toBe('on_device');
  const [before] = await evidence(device);
  if (!before) throw new Error('Missing decision');
  phone.server.reply = (what) =>
    what === 'operations' && phone.server.documents.length ? 'lost' : undefined;
  phone.server.away = false;
  await comeBack();
  const operationId = before.draft_operation_id;
  expect(await box.read(anna)).toMatchObject([
    { operationId, kind: WORK_ARTIFACT_DRAFT_KIND, payload: preview.draft },
  ]);
  expect(await decisions.status(id)).toMatchObject({ progress: 'draft_sealed', edit: 'reconcile' });
  expect(await decisions.reopen(id, capture.operationId)).toBe(false);
  phone.server.reply = (what) => (what === 'POST uploads' ? 'cut' : undefined);
  await reports.send();
  await quiet();
  expect(reports.state().reports).toEqual([]);
  expect(reports.state().waiting).toEqual([
    {
      reportId: id,
      jobId: preview.draft.jobId,
      title: preview.draft.title,
      answer: ANSWER.decision,
      refusal: null,
      canResend: false,
    },
  ]);
  expect(phone.server.drafts.size).toBe(1);
  expect(phone.server.documents).toHaveLength(1);
  expect(await evidence(device)).toEqual([{ ...before, progress: 'ticket' }]);
  expect(await decisions.reopen(id, capture.operationId)).toBe(false);
  expect(await box.read(anna)).toEqual([]);
});

test('an unreadable pending decision keeps its evidence and cannot hide other drafts on restart', async () => {
  const { phone, device, capture, comeBack, draft, id } = await previewing();
  expect(await capture.save()).toBe('on_device');
  phone.server.away = false;
  await comeBack();
  phone.server.away = true;
  const other = await draft(crypto.randomUUID());
  for (const broken of ['{}', '{"title":42}', '{"title":[]}', '{']) {
    await device.use((db) => db.run('UPDATE customer_decisions SET draft=?, payload=?', [broken, broken]));
    const before = await evidence(device);
    const restarted = app(phone);
    await restarted.session.restore();
    await quiet();
    expect(restarted.reports.state()).toMatchObject({
      failed: false,
      reports: [{ reportId: other.reportId, form: { texts: { title: 'Pumpe getauscht' } } }],
      waiting: [{ reportId: id, title: '', answer: null }],
    });
    expect(await evidence(restarted.device)).toEqual(before);
  }
});

test('a refused reference cannot rewrite a frozen revision or release it under another id', async () => {
  const { reports, open, phone, device, decisions, id, comeBack } = await previewing();
  open.form.texts = { ...open.form.texts, instructionItemId: crypto.randomUUID() };
  await reports.write(open);
  const preview = await decisions.preview(open, WORDING);
  const capture = preview?.capture(ANSWER, PNG);
  expect(await capture?.save()).toBe('on_device');
  const [before] = await evidence(device);
  if (!before) throw new Error('Missing decision');
  phone.server.reply = () =>
    Response.json({
      results: [
        {
          operationId: before.draft_operation_id,
          outcome: 'rejected',
          code: 'not_found',
          reference: 'instructionItemId',
        },
      ],
    });
  phone.server.away = false;
  await comeBack();
  expect(await evidence(device)).toEqual([{ ...before, progress: 'draft_rejected' }]);
  expect(reports.state().reports?.[0]?.form).toEqual(open.form);
  expect(await reports.resend(id)).toBe(false);
  expect(await reports.open(id)).toBeNull();
  expect(await decisions.status(id)).toMatchObject({ edit: 'discard_and_renew' });
  expect(await decisions.reopen(id, before.operation_id)).toBe(true);
  expect(await evidence(device)).toEqual([]);
  const next = await reports.open(id);
  if (!next) throw new Error('Missing draft');
  expect(next.form.revisionId).not.toBe(open.form.revisionId);
  expect((await decisions.preview(next, WORDING))?.draft.revisionId).toBe(next.form.revisionId);
});

for (const [outcome, code, renewable] of [
  ['rejected', 'invalid', true],
  ['rejected', 'idempotency_conflict', false],
  ['conflict', 'office_changed', false],
  ['conflict', 'version_conflict', false],
] as const)
  test(`a draft refusal of ${code} ${renewable ? 'allows a new revision' : 'keeps the revision sealed'}`, async () => {
    const { reports, decisions, capture, id, phone, device, comeBack } = await previewing();
    await capture.save();
    const [row] = await evidence(device);
    if (!row) throw new Error('Missing decision');
    phone.server.reply = () =>
      Response.json({ results: [{ operationId: row.draft_operation_id, outcome, code }] });
    phone.server.away = false;
    await comeBack();
    expect(await decisions.status(id)).toMatchObject({ edit: renewable ? 'discard_and_renew' : 'reconcile' });
    const stopped = reports.state().reports?.[0];
    if (!stopped) throw new Error('Missing report');
    expect(reportView(stopped, false).steps).toEqual({ edit: false, send: null, remove: false });
    expect(await reports.resend(id)).toBe(false);
    expect(await decisions.reopen(id, capture.operationId)).toBe(renewable);
  });

test('a failed access-refusal write survives restart and never resends the signed draft', async () => {
  const { capture, phone, device, session, id, comeBack } = await previewing();
  expect(await capture.save()).toBe('on_device');
  const [row] = await evidence(device);
  if (!row) throw new Error('Missing decision');
  phone.server.reply = () =>
    Response.json({
      results: [{ operationId: row.draft_operation_id, outcome: 'rejected', code: 'forbidden' }],
    });
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('UPDATE reports SET state = ?') || sql.includes("UPDATE reports SET state='stopped'"))
      throw new Error('disk full');
  };
  phone.server.away = false;
  await comeBack();
  session.setForeground(false);
  expect(await phone.database.parts.readRefusals()).toContain(row.draft_operation_id);
  phone.database.phone.meddle = () => undefined;
  phone.server.reply = () => undefined;
  const restarted = app(phone);
  await restarted.session.restore();
  await restarted.client.checkAccess();
  await quiet();
  expect(await restarted.reports.decisions.status(id)).toMatchObject({ edit: 'forbidden' });
  expect(await restarted.box.read(anna)).toEqual([]);
  expect(phone.server.drafts.size).toBe(0);
  const lost = restarted.reports.state().reports?.[0];
  if (!lost) throw new Error('Missing report');
  expect(lost.decision).toMatchObject({ operationId: capture.operationId, edit: 'forbidden' });
  expect(reportView(lost, false).steps).toEqual({ edit: false, send: null, remove: true });
  expect(deletionQuestion(lost).message).toContain('Kundenentscheidung');
  expect(deletionQuestion({ ...lost, form: null }).message).toContain('Unterschrift');
  expect(await restarted.reports.remove(id)).toBe(false);
  expect(await restarted.reports.remove(id, crypto.randomUUID())).toBe(false);
  expect(await evidence(device)).toHaveLength(1);
  expect(await restarted.reports.remove(id, capture.operationId)).toBe(true);
  expect(await restarted.unsent.held()).toEqual([]);
});

for (const sealed of [false, true])
  test(`resending an expired ${sealed ? 'sealed' : 'local'} report renews delivery for its original decision`, async () => {
    const { phone, session, reports, id, wire, capture, report, office } = await waitingDecision();
    if (sealed) {
      wire.intercept = () => new Response(null, { status: 503 });
      await reports.send();
      expect(await reports.decisions.status(id)).toMatchObject({ progress: 'draft_sealed' });
    }
    phone.server.away = true;
    const visit = await report();
    session.signOutHere();
    await quiet();
    setSystemTime(new Date('2027-01-03T09:30:01.124Z'));
    phone.server.away = false;
    const next = app(phone);
    await next.signIn('anna');
    expect(await next.reports.decisions.status(id)).toMatchObject({ expired: true });
    wire.intercept = ({ step }) => (step === 'ticket' ? new Response(null, { status: 503 }) : undefined);
    expect(await next.reports.resend(id)).toBe(true);
    await quiet();
    expect(await next.reports.decisions.status(id)).toMatchObject({ expired: false, progress: 'ticket' });
    expect((await next.outcomeStore.read(anna))[0]?.ahead).toEqual([{ what: 'decisions', stopped: false }]);
    expect(await next.unsent.count(anna)).toContainEqual({
      kind: 'decisions',
      ids: [capture.operationId],
      here: 1,
      elsewhere: 0,
      sendable: 1,
    });
    delete wire.intercept;
    await next.comeBack();
    expect(wire.requests.find(({ step }) => step === 'decision')?.operation).toMatchObject({
      operationId: capture.operationId,
      capturedAt: NOW.toISOString(),
    });
    expect(office.arrived()).toMatchObject({ signatures: 1, decisions: 1 });
    expect(next.reported()).toEqual([[visit, 'done']]);
  });
