import { expect, setSystemTime } from 'bun:test';
import type golden from './stored-records.golden.json';
import { createOperationStore, type AnswerRule, type OperationAnswer } from '../operations/operation-store';
import { createPhotoStore, registrationAnswered } from '../photos/photo-store';
import { anna, ben, JOB } from '../photos/fixtures';
import {
  WORK_ARTIFACT_KINDS,
  WORK_ARTIFACT_MEASUREMENT_UNITS,
} from '@werkflow/contracts/work-artifact-types';
import { COMMON_FIELDS, CUSTOMER_FIELDS, KIND_FIELDS, type ReportField } from '../reports/report-fields';
import type { ReportForm } from '../reports/report-form';
import { createReportStore, reportAnswered } from '../reports/report-store';
import { createRecentStore, type Article } from '../material/articles';
import { createBookingStore, type NewBooking } from '../material/booking-store';
import { createOutcomeStore, outcomeAnswered } from '../visit-outcome/outcome-store';
import {
  JOB_VISIT_NOT_POSSIBLE_REASONS,
  type JobVisitOutcomePayload,
} from '@werkflow/contracts/visit-outcome';
import { CUSTOMER_DECISION_TYPES } from '@werkflow/contracts/customer-decision-types';
import type { Delivery } from '../customer-decisions/delivery-store';
import { PNG } from '../customer-decisions/fixtures';
import { decisionEdit, decisionPayload, signableDraft } from '../customer-decisions/rules';
import { createDayStore, type Owner } from './day-store';
import type { DeviceStore } from './device-store';
import { keptOf } from './fixtures';

// The writers and readers of the work a phone keeps beside its clock, for stored-records.golden.test.ts.

type Records = (typeof golden.records)[number];
const takenAt = '2026-12-23T11:05:00.000Z';
const idOf = (start: string) => (index: number) =>
  `${start}000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const [photoId, linkId, reportId] = [idOf('f0'), idOf('f1'), idOf('f2')];

/** One photo in every state a phone can stop in, and a registration before and after the server's answer. */
async function writePhotos(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const photos = createPhotoStore(device);
  const operations = createOperationStore(device);
  let index = 0;
  async function add(owner: Owner) {
    const documentId = photoId(++index);
    await photos.add(
      owner,
      {
        documentId,
        reportId: null,
        linkId: linkId(index),
        jobId: JOB,
        fileName: `IMG_${index}.jpg`,
        contentType: 'image/jpeg',
        sizeBytes: 2_000_000 + index,
        takenAt,
      },
      `file:///cache/${index}.heic`,
    );
    return documentId;
  }
  const answer = async (code: string, means: 'waiting' | 'refused') => {
    const operation = (await operations.read(anna)).at(-1);
    if (!operation) throw new Error('The registration must wait in the box.');
    const outcome = means === 'waiting' ? 'retry' : 'rejected';
    await operations.settle(anna, operation, { outcome, code, means }, registrationAnswered, () => undefined);
  };
  const upload = async () => {
    const documentId = await add(anna);
    const photo = (await photos.read(anna)).find((entry) => entry.documentId === documentId);
    if (!photo) throw new Error('The photo must be on the phone.');
    await photos.uploaded(anna, photo);
  };

  await add(anna);
  await photos.discarded('file:///cache/1.heic');
  await photos.uploading(anna, await add(anna));
  await photos.registered(anna, await add(anna));
  await photos.stop(anna, await add(anna), 'file_missing');
  await upload();
  await answer('forbidden', 'refused');
  await upload();
  await answer('unavailable', 'waiting');
  await upload();
  await add(ben);
}

const TYPED = { day: '23.12.2026', time: '07:30', minutes: '45', check: 'true', text: 'Filter erneuert' };
const typed = (field: ReportField): Record<string, string> => {
  if (field.type === 'moment')
    return {
      [field.key]: TYPED.day,
      [`${field.key}.time`]: field.key === 'visitEndedAt' ? '09:15' : TYPED.time,
    };
  if (field.type === 'choice') return { [field.key]: Object.keys(field.options).at(-1) ?? '' };
  return { [field.key]: TYPED[field.type === 'line' ? 'text' : field.type] };
};
/** A form in which its person filled every field of its kind. */
const fullForm = (kind: ReportForm['kind'], index: number): ReportForm => ({
  version: 1,
  revisionId: idOf('f3')(index),
  jobLabel: 'AUF-42 · Heizung prüfen',
  kind,
  visibility: 'customer_facing',
  texts: {
    instructionItemId: idOf('f4')(index),
    ...Object.fromEntries(
      [...COMMON_FIELDS, ...KIND_FIELDS[kind], ...CUSTOMER_FIELDS].flatMap((field) =>
        Object.entries(typed(field)),
      ),
    ),
  },
  lines:
    kind === 'measurement'
      ? WORK_ARTIFACT_MEASUREMENT_UNITS.map((unit, line) => ({
          id: idOf('f5')(line),
          description: 'Leitung',
          location: 'Keller',
          quantity: '2,5',
          unit,
        }))
      : [],
});

/** A report of every kind, and one in every state a phone can stop in, some with a photo. */
const reportSettled: AnswerRule = async (...answer) => {
  const settled = await reportAnswered(...answer);
  return typeof settled === 'string' ? settled : 'drop';
};

async function writeReports(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const reports = createReportStore(device);
  const photos = createPhotoStore(device);
  const operations = createOperationStore(device);
  let index = 0;
  async function write(owner: Owner, change: Partial<ReportForm> = {}) {
    const id = reportId(++index);
    const form = { ...fullForm('work_report', index), ...change };
    await reports.write(owner, { reportId: id, jobId: JOB, form });
    return { id, form };
  }
  async function withPhoto(owner: Owner) {
    const report = await write(owner);
    const documentId = photoId(index);
    await photos.add(
      owner,
      {
        documentId,
        reportId: report.id,
        linkId: linkId(index),
        jobId: JOB,
        fileName: `IMG_${index}.jpg`,
        contentType: 'image/jpeg',
        sizeBytes: 2_000_000 + index,
        takenAt,
      },
      `file:///cache/${index}.heic`,
    );
    await reports.release(owner, report.id, report.form);
    return { ...report, documentId };
  }
  async function send(answer?: OperationAnswer) {
    const { id, documentId } = await withPhoto(anna);
    await photos.registered(anna, documentId);
    if (
      !(await reports.attach(
        anna,
        id,
        () => idOf('f6')(index),
        () => true,
      ))
    )
      throw new Error('The report must lie in the box.');
    const operation = (await operations.read(anna)).at(-1);
    if (answer && operation) await operations.settle(anna, operation, answer, reportSettled, () => undefined);
  }

  for (const kind of WORK_ARTIFACT_KINDS) await write(anna, fullForm(kind, index + 1));
  // The picker is open, and a form of the first version named none.
  await write(anna, { version: undefined, visibility: 'internal_only', texts: {}, picking: true });
  await withPhoto(anna);
  await send();
  await send({ outcome: 'rejected', code: 'invalid', means: 'refused' });
  await send({ outcome: 'rejected', code: 'not_found', means: 'refused', reference: 'instructionItemId' });
  await photos.stop(anna, (await withPhoto(anna)).documentId, 'forbidden');
  await write(ben);
}

const LAGER = { id: idOf('e1')(1), name: 'Hauptlager' };
const ARTICLES: Article[] = [
  {
    id: idOf('e2')(1),
    itemType: 'material',
    name: 'Dichtung',
    unit: 'piece',
    internalSku: 'DI-1',
    manufacturer: 'Musterwerk',
    primaryBarcode: '4000000000006',
    categoryName: 'Dichtungen',
    availableQuantity: 12.5,
    stockByLocation: [{ locationId: LAGER.id, locationName: LAGER.name, quantityOnHand: 12.5 }],
  },
  {
    id: idOf('e2')(2),
    itemType: 'material',
    name: 'Rohr',
    unit: 'meter',
    internalSku: null,
    manufacturer: null,
    primaryBarcode: null,
    categoryName: null,
    availableQuantity: 0,
    stockByLocation: [],
  },
];

/** Every action, a booking in every state a phone can stop in, and the articles used lately. */
async function writeMaterial(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const bookings = createBookingStore(device);
  const operations = createOperationStore(device);
  let index = 0;
  async function book(owner: Owner, change: Partial<NewBooking> = {}) {
    const booking: NewBooking = {
      operationId: idOf('e3')(++index),
      lineId: idOf('e4')(index),
      jobId: JOB,
      jobLabel: 'AUF-42 · Heizung prüfen',
      action: 'take',
      newLine: true,
      itemId: idOf('e2')(1),
      name: 'Dichtung',
      unit: 'piece',
      quantity: 2.5,
      location: LAGER,
      note: null,
      capturedAt: takenAt,
      ...change,
    };
    await bookings.save(owner, booking, null);
    return booking;
  }
  const answer = async (answered: OperationAnswer) => {
    const operation = (await operations.read(anna)).at(-1);
    if (!operation) throw new Error('The booking must wait in the box.');
    await operations.settle(
      anna,
      operation,
      answered,
      (database, owner, { operationId }, given) => bookings.answered(database, owner, operationId, given),
      () => undefined,
    );
  };

  // The use and the return stand on a take the server has not accepted.
  const { lineId } = await book(anna, { note: 'Für den Keller' });
  await book(anna, { lineId, newLine: false, action: 'use', location: null });
  await book(anna, { lineId, newLine: false, action: 'return' });
  await book(anna, { newLine: false });
  await answer({ outcome: 'accepted', code: 'accepted', means: 'done' });
  await book(anna, { newLine: false });
  await answer({ outcome: 'conflict', code: 'office_changed', means: 'refused' });
  await book(ben);
  // Ben lost every organization.
  await device.revokeReports({ userId: ben.userId, organizationId: null });
  await createRecentStore(device).save(anna, { articles: ARTICLES, savedAt: Date.parse(takenAt) });
}

/** Every way a visit can end, and a report in every state a phone can stop in. */
async function writeOutcomes(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const outcomes = createOutcomeStore(device);
  const operations = createOperationStore(device);
  let index = 0;
  const jobId = () => idOf('e5')(index);
  async function save(owner: Owner, report: (jobId: string) => JobVisitOutcomePayload) {
    const operationId = idOf('e6')(++index);
    const capturedAt = new Date(Date.parse(takenAt) + index * 60_000).toISOString();
    if (!(await outcomes.save({ owner, operationId, capturedAt, report: report(jobId()) }, null)))
      throw new Error('The phone must keep the report.');
    return operationId;
  }
  const done = (id: string): JobVisitOutcomePayload => ({ outcome: 'done', jobId: id });
  async function send(answer?: OperationAnswer) {
    if (!(await outcomes.attach(anna, await save(anna, done), () => true)))
      throw new Error('The report must lie in the box.');
    const operation = (await operations.read(anna)).at(-1);
    if (answer && operation)
      await operations.settle(anna, operation, answer, outcomeAnswered, () => undefined);
  }

  await save(anna, (id) => ({ outcome: 'partial', jobId: id, openPoint: 'Dichtung fehlt noch' }));
  for (const reason of JOB_VISIT_NOT_POSSIBLE_REASONS)
    await save(anna, (id) => ({
      outcome: 'not_possible',
      jobId: id,
      reason,
      note: reason === 'other' ? 'Der Keller steht unter Wasser' : null,
    }));
  await send({ outcome: 'accepted', code: 'accepted', means: 'done' });
  await send({
    outcome: 'conflict',
    code: 'completion_blocked',
    means: 'refused',
    gates: ['running_clock', 'missing_evidence'],
  });
  await send({ outcome: 'rejected', code: 'forbidden', means: 'refused' });
  await send();
  await save(ben, done);
}

const UPLOAD_STEPS = ['ticket', 'uploading', 'registering', 'deciding'] as const;
const EIGHT_DAYS = 8 * 24 * 60 * 60 * 1000;

/** Every answer a customer gives, with and without a signature, and one in every step on its way to the server. */
async function writeDecisions(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const reports = createReportStore(device);
  const photos = createPhotoStore(device);
  const operations = createOperationStore(device);
  let index = 0;
  type Answer = { decision: (typeof CUSTOMER_DECISION_TYPES)[number]; isSigned: boolean; full: boolean };
  async function sign(owner: Owner, change: Partial<Answer> = {}) {
    const { decision = 'customer_acknowledged', isSigned = true, full = true } = change;
    const id = idOf('d0')(++index);
    const form: ReportForm = { ...fullForm('work_report', index), revisionId: idOf('d1')(index) };
    await reports.write(owner, { reportId: id, jobId: JOB, form });
    const photo = idOf('d2')(index);
    await photos.add(
      owner,
      {
        documentId: photo,
        reportId: id,
        linkId: idOf('d3')(index),
        jobId: JOB,
        fileName: `IMG_${index}.jpg`,
        contentType: 'image/jpeg',
        sizeBytes: 2_000_000 + index,
        takenAt,
      },
      `file:///cache/${index}.heic`,
    );
    const report = (await reports.read(owner)).find(({ reportId }) => reportId === id);
    const draft = report && signableDraft(report, owner.userId, false);
    const ids = { operationId: idOf('d4')(index), draftOperationId: idOf('d5')(index) };
    const ink = { png: PNG, signature: { actionId: idOf('d6')(index), documentId: idOf('d7')(index) } };
    const answer = {
      decision,
      signer: { name: 'Erika Muster', relationship: 'Mieterin', ...(full && { role: 'Ansprechpartnerin' }) },
      ...(full && { reason: 'Die Dichtung tropft noch' }),
    };
    const payload = draft && decisionPayload(draft, answer, ids, isSigned ? ink : null);
    if (!report || !payload) throw new Error('The customer must be able to answer.');
    const { changedAt } = report;
    await reports.decisions.save(
      owner,
      {
        ...ids,
        draft,
        changedAt,
        payload,
        wording: 'Die Arbeiten wurden ausgeführt.',
        capturedAt: takenAt,
        png: isSigned ? PNG : null,
      },
      () => true,
      async () => true,
    );
    return { id, photo, operationId: ids.operationId };
  }
  async function send(answer?: OperationAnswer, change?: Partial<Answer>) {
    const { id, photo, operationId } = await sign(anna, change);
    await photos.registered(anna, photo);
    if (
      !(await reports.attach(
        anna,
        id,
        () => idOf('d8')(index),
        () => true,
      ))
    )
      throw new Error('The report must lie in the box.');
    const operation = (await operations.read(anna)).at(-1);
    if (answer && operation) await operations.settle(anna, operation, answer, reportSettled, () => undefined);
    return { id, operationId };
  }
  /** The report arrived, and its decision went as far as the last of these steps. */
  async function deliver(steps: readonly Parameters<Delivery['advance']>[0][], change?: Partial<Answer>) {
    const sent = await send({ outcome: 'accepted', code: 'accepted', means: 'done' }, change);
    const delivery = await reports.deliveries.read(anna, sent.operationId, () => true);
    if (!delivery) throw new Error('The decision must be ready to go.');
    for (const step of steps) await delivery.advance(step);
    return { ...sent, delivery };
  }

  for (const decision of CUSTOMER_DECISION_TYPES) await sign(anna, { decision });
  await sign(anna, { full: false });
  await sign(anna, { isSigned: false });
  await send();
  await send({ outcome: 'accepted', code: 'accepted', means: 'done' });
  await send({ outcome: 'rejected', code: 'invalid', means: 'refused' });
  await send({ outcome: 'conflict', code: 'version_conflict', means: 'refused' });
  await photos.stop(anna, (await sign(anna)).photo, 'forbidden');
  await sign(ben);
  for (const [index] of UPLOAD_STEPS.entries()) await deliver(UPLOAD_STEPS.slice(0, index + 1));
  await deliver(['deciding'], { isSigned: false });
  await (await deliver(UPLOAD_STEPS)).delivery.stop('office_changed');
  await (await deliver(UPLOAD_STEPS)).delivery.stop('forbidden');
  const { id } = await deliver(UPLOAD_STEPS);
  const now = Date.now();
  setSystemTime(now + EIGHT_DAYS);
  await reports.release(anna, id, () => true);
  setSystemTime(now);
}

export const workWriters = [writePhotos, writeReports, writeMaterial, writeOutcomes, writeDecisions];

const isReady = (progress: string) => ['draft_accepted', ...UPLOAD_STEPS].includes(progress);
const reportOf = (photo: object): unknown => ('report_id' in photo ? photo.report_id : null);

/** Every reader returns each stored row to its owner, in the stored order. */
export async function expectWork(device: DeviceStore, records: Records, version: number) {
  const { photos = [], operations = [], photo_cleanup: sources = [] } = records;
  // A file from before the reports holds none, and names none at a photo.
  const reports = version >= 5 ? (records.reports ?? []) : [];
  const bookings = version >= 6 ? (records.material_bookings ?? []) : [];
  const outcomes = version >= 7 ? (records.visit_outcomes ?? []) : [];
  const decisions = version >= 8 ? (records.customer_decisions ?? []) : [];
  const [recent] = version >= 6 ? (records.material_recent ?? []) : [];
  for (const { userId, organizationId } of [anna, ben]) {
    const own = (row: { user_id: string; organization_id: string }) =>
      row.user_id === userId && row.organization_id === organizationId;
    expect(await createPhotoStore(device).read({ userId, organizationId })).toEqual(
      photos.filter(own).map((row) => ({
        documentId: row.document_id,
        jobId: row.job_id,
        fileName: row.file_name,
        contentType: row.content_type,
        sizeBytes: row.size_bytes,
        takenAt: row.taken_at,
        state: row.state,
        reason: row.reason,
        held: reports.some((report) => report.report_id === reportOf(row) && report.state !== 'ready'),
      })),
    );
    expect(await createReportStore(device).read({ userId, organizationId })).toEqual<unknown>(
      reports.filter(own).map((row) => ({
        reportId: row.report_id,
        jobId: row.job_id,
        form: row.form,
        state: row.state,
        reason: row.reason,
        since: row.since,
        changedAt: row.changed_at,
        decision:
          decisions
            .filter((decision) => decision.report_id === row.report_id)
            .map(({ operation_id: operationId, progress, lost_at: lostAt, payload }) => ({
              answer: lostAt === null ? payload.decision : null,
              operationId,
              edit: decisionEdit(progress, lostAt !== null),
              canResend: progress === 'local' && lostAt === null,
            }))[0] ?? null,
        photos: photos
          .filter((photo) => reportOf(photo) === row.report_id)
          .map((photo) => ({
            reportId: row.report_id,
            documentId: photo.document_id,
            linkId: 'link_id' in photo ? photo.link_id : null,
            fileName: photo.file_name,
            sizeBytes: photo.size_bytes,
            state: photo.state,
            reason: photo.reason,
          })),
      })),
    );
    // A decision outlives its report until its own answer.
    for (const row of decisions.filter(own))
      expect(
        await createReportStore(device).decisions.status({ userId, organizationId }, row.report_id),
      ).toEqual({
        operationId: row.operation_id,
        revisionId: row.revision_id,
        progress: row.progress,
        edit: decisionEdit(row.progress, row.lost_at !== null),
        expired: false,
        canResend: false,
      });
    const { deliveries, list } = createReportStore(device);
    expect((await list({ userId, organizationId })).waiting).toEqual<unknown>(
      decisions
        .filter((row) => own(row) && !reports.some(({ report_id }) => report_id === row.report_id))
        .map((row) => ({
          reportId: row.report_id,
          jobId: row.job_id,
          title: row.lost_at === null ? row.draft.title : '',
          answer: row.lost_at === null ? row.payload.decision : null,
          refusal: row.lost_at !== null ? 'forbidden' : isReady(row.progress) ? null : row.progress,
          canResend: false,
        })),
    );
    const ready = decisions.filter((row) => own(row) && row.lost_at === null && isReady(row.progress));
    expect(await deliveries.list({ userId, organizationId })).toEqual(
      ready.map(({ operation_id }) => ({ operation_id })),
    );
    for (const row of ready)
      expect(await deliveries.read({ userId, organizationId }, row.operation_id, () => true)).toMatchObject({
        jobId: row.job_id,
        capturedAt: row.captured_at,
        payload: row.payload,
        png: row.png && Uint8Array.fromBase64(row.png),
        progress: row.progress,
      });
    expect(await createBookingStore(device).read({ userId, organizationId })).toEqual<unknown>(
      bookings.filter(own).map((row) => ({
        ...row.booking,
        position: row.position,
        operationId: row.operation_id,
        lineId: row.line_id,
        state: row.state,
        reason: row.reason,
        lost: version >= 10 && 'lost_at' in row && row.lost_at !== null,
      })),
    );
    expect(await createOutcomeStore(device).read({ userId, organizationId })).toEqual<unknown>(
      outcomes.filter(own).map((row) => ({
        jobId: row.job_id,
        operationId: row.operation_id,
        capturedAt: row.captured_at,
        report: row.payload,
        state: row.state,
        reason: row.reason,
        gates: row.gates ?? [],
        since: row.since,
        ahead: [],
      })),
    );
    expect(await createOperationStore(device).read({ userId, organizationId })).toEqual(
      operations.filter(own).map((row) => ({
        operationId: row.operation_id,
        kind: row.kind,
        capturedAt: row.captured_at,
        payload: row.payload,
        state: row.state,
      })),
    );
  }
  expect(await createPhotoStore(device).pendingSources()).toEqual(sources);
  expect(await createRecentStore(device).read(anna)).toEqual<unknown>(
    recent ? { articles: recent.articles, savedAt: recent.saved_at } : null,
  );
}
