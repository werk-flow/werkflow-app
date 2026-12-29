import { expect, test } from 'bun:test';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@werkflow/contracts/document-limits';
import { CUSTOMER_DECISION_TYPES } from '@werkflow/contracts/customer-decision-types';
import { anna, JOB } from '../photos/fixtures';
import { REOPEN_QUESTION } from '../decision-messages';
import { newReportForm } from '../reports/report-form';
import type { StoredReport } from '../reports/report-store';
import { decisionEdit, decisionPayload, signableDraft } from './rules';
import { ANSWER, PNG, SIGNER, previewing } from './fixtures';

const changedAt = '2026-12-27T09:30:01.123Z';
const form = newReportForm(crypto.randomUUID(), 'Auftrag', new Date(changedAt), null);
const report: StoredReport = {
  reportId: crypto.randomUUID(),
  jobId: JOB,
  state: 'draft',
  reason: null,
  decision: null,
  photos: [],
  changedAt,
  since: changedAt,
  form: { ...form, visibility: 'customer_facing', texts: { title: ' Test ', performedWork: ' Reparatur ' } },
};
const draft = signableDraft(report, anna.userId, false);
if (!draft) throw new Error('Expected a signable draft');
const ids = { operationId: crypto.randomUUID(), draftOperationId: crypto.randomUUID() };
const signature = { actionId: crypto.randomUUID(), documentId: crypto.randomUUID() };

test('reopening an unsigned answer asks for a new decision and makes the signature optional', async () => {
  const { preview, decisions, id } = await previewing();
  expect(await preview.capture(ANSWER, null)?.save()).toBe('on_device');
  expect((await decisions.status(id))?.edit).toBe('discard_and_renew');
  expect(REOPEN_QUESTION.message).toBe(
    'Du löschst die Kundenentscheidung und eine eventuell vorhandene Unterschrift. Für die neue Version ist eine neue Kundenentscheidung nötig.',
  );
});

test('a valid unsubmitted customer draft uses the last change for an empty capture time', () => {
  expect(draft).toMatchObject({
    title: 'Test',
    content: { performedWork: 'Reparatur' },
    capturedAt: changedAt,
  });
});

for (const [why, changes, writing] of [
  ['writing', {}, true],
  ['internal', { form }, false],
  ['photo picker', { form: { ...form, ...report.form, picking: true } }, false],
  ['invalid', { form: { ...form, ...report.form, texts: {} } }, false],
  ['unreadable', { form: null }, false],
  ['saved', { state: 'ready' }, false],
  ['queued', { state: 'sent' }, false],
  ['stopped', { state: 'stopped' }, false],
] as const)
  test(`no preview while ${why}`, () => {
    expect(signableDraft({ ...report, ...changes }, anna.userId, writing)).toBeNull();
  });

for (const [state, reason, signable] of [
  ['saved', null, true],
  ['uploading', null, true],
  ['uploaded', null, true],
  ['registered', null, true],
  ['stopped', 'invalid', true],
  ['stopped', 'file_missing', false],
  ['stopped', 'forbidden', false],
  ['stopped', 'not_found', false],
  ['stopped', 'idempotency_conflict', false],
] as const)
  test(`a photo that is ${reason ?? state} ${signable ? 'allows' : 'blocks'} customer review`, () => {
    const photo = {
      documentId: crypto.randomUUID(),
      linkId: crypto.randomUUID(),
      fileName: 'Foto.jpg',
      sizeBytes: 1,
      state,
      reason,
    };
    expect(!!signableDraft({ ...report, photos: [photo] }, anna.userId, false)).toBe(signable);
  });

for (const decision of CUSTOMER_DECISION_TYPES) {
  for (const reason of [undefined, '  ', 'ab', ' Grund ']) {
    test(`${decision} with reason ${JSON.stringify(reason)} uses the contract`, () => {
      const result = decisionPayload(draft, { decision, reason, signer: SIGNER }, ids, null);
      if (reason === ' Grund ' || (decision === 'customer_acknowledged' && reason === undefined)) {
        expect(result).toMatchObject({ decision, signer: { name: 'Test', relationship: 'Mieterin' } });
        expect(result?.reason).toBe(reason?.trim());
        expect(result?.signature).toBeUndefined();
      } else expect(result).toBeNull();
    });
  }
}

for (const field of ['reason', 'name', 'relationship', 'role'] as const)
  test(`a customer decision rejects unstorable text in ${field} before capture`, () => {
    for (const text of ['Te\0st', 'Te\ud800st', 'Te\udc00st']) {
      const answer =
        field === 'reason'
          ? { ...ANSWER, reason: text }
          : { ...ANSWER, signer: { ...SIGNER, [field]: text } };
      expect(decisionPayload(draft, answer, ids, { png: PNG, signature })).toBeNull();
    }
  });

test('the recorder and the signature refer to the displayed revision, with separate ids', () => {
  const answer = { decision: 'customer_acknowledged', signer: SIGNER } as const;
  const ink = { png: PNG, signature };
  expect(decisionPayload(draft, answer, ids, ink)).toMatchObject({
    recorderId: anna.userId,
    revisionId: form.revisionId,
    artifactId: report.reportId,
    signature,
  });
  expect(
    decisionPayload(draft, answer, ids, {
      ...ink,
      signature: { ...signature, actionId: ids.operationId.toUpperCase() },
    }),
  ).toBeNull();
  expect(
    decisionPayload(draft, answer, ids, { ...ink, signature: { ...signature, documentId: 'invalid' } }),
  ).toBeNull();
  for (const signer of [
    { ...SIGNER, name: 'x' },
    { ...SIGNER, relationship: '   ' },
    { ...SIGNER, role: 'x'.repeat(201) },
  ])
    expect(decisionPayload(draft, { ...answer, signer }, ids, ink)).toBeNull();
  const oversized = new Uint8Array(DOCUMENT_MAX_FILE_SIZE_BYTES + 1);
  oversized.set(PNG);
  for (const png of [new Uint8Array(), new Uint8Array([255, 216, 255]), PNG.slice(0, 8), oversized])
    expect(decisionPayload(draft, answer, ids, { png, signature })).toBeNull();
});

for (const [progress, expected] of [
  ['local', 'discard_and_renew'],
  ['draft_sealed', 'reconcile'],
  ['draft_accepted', 'reconcile'],
  ['draft_rejected', 'discard_and_renew'],
  ['draft_conflict', 'reconcile'],
  ['unknown', 'reconcile'],
] as const)
  test(`editing after ${progress} requires ${expected}`, () => {
    expect(decisionEdit(progress, false)).toBe(expected);
    expect(decisionEdit(progress, true)).toBe('forbidden');
  });
