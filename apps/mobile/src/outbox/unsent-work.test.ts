import { previewing } from '../customer-decisions/fixtures';
import { LINE } from '../material/fixtures';
import { app as reportApp, quiet as reportsQuiet } from '../photos/fixtures';
import { createOutboxStore } from './outbox-store';
import { createUnsentWork, type WorkKind } from './unsent-work';
import { expect, test } from 'bun:test';
import { newReportForm } from '../reports/report-form';
import { OTHER_ORGANIZATION } from '../session/fixtures';
import { accepted, anna, app, BREAK, quiet } from './fixtures';

const JOB = 'c0000000-0000-4000-8000-000000000001';
const REPORT = 'f0000000-0000-4000-8000-000000000001';
const elsewhere = { ...anna, organizationId: OTHER_ORGANIZATION };

test('every kind of work counts the same way, for its person and by organization, and the sign-in hears of all of it', async () => {
  const { server, signIn, press, outbox, operationsOf, reportStore, photoStore, work } = app();
  expect(await work.held()).toEqual([]);
  server.reply = () => 'cut';
  await signIn('anna');
  await outbox.save(press('switch', BREAK));
  await quiet();
  expect(await work.held()).toEqual(['time']);
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  await reportStore.write(elsewhere, { reportId: REPORT, jobId: JOB, form });
  const documentId = 'f0000000-0000-4000-8000-000000000002';
  await photoStore.add(
    elsewhere,
    {
      documentId,
      reportId: REPORT,
      linkId: 'f0000000-0000-4000-8000-000000000003',
      jobId: JOB,
      fileName: 'Foto.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 3,
      takenAt: new Date(0).toISOString(),
    },
    'file:///cache/source.jpg',
  );
  expect(await work.held()).toEqual(['time', 'reports', 'photos']);
  const time = { kind: 'time' as const, ids: await operationsOf(), here: 1, elsewhere: 0, sendable: 1 };
  expect(await work.count(anna, 'organization')).toEqual([time]);
  expect(await work.count(anna)).toEqual([
    time,
    { kind: 'reports', ids: [REPORT], here: 0, elsewhere: 1, sendable: 0 },
    { kind: 'photos', ids: [documentId], here: 0, elsewhere: 1, sendable: 0 },
  ]);
  // A draft goes once its person saved it, and its photo with it.
  await reportStore.release(elsewhere, REPORT, form);
  expect(await work.count(elsewhere)).toEqual([
    { kind: 'time', ids: time.ids, here: 0, elsewhere: 1, sendable: 0 },
    { kind: 'reports', ids: [REPORT], here: 1, elsewhere: 0, sendable: 1 },
    { kind: 'photos', ids: [documentId], here: 1, elsewhere: 0, sendable: 0 },
  ]);
  expect(await work.count({ ...anna, userId: JOB })).toEqual([]);
});

test('every kind keeps its ids and counts as lost only with a known missing membership', async () => {
  const { capture, book, endClock, report, unsent } = await previewing(true);
  expect(await capture.save()).toBe('on_device');
  await book('take', LINE);
  await endClock();
  await report();
  const unknown = await unsent.count(elsewhere);
  expect(unknown.map(({ kind }) => kind)).toEqual([
    'time',
    'reports',
    'photos',
    'decisions',
    'material',
    'outcomes',
  ]);
  for (const row of unknown) {
    expect(row).toMatchObject({ here: 0, elsewhere: 1, sendable: 0 });
    expect(row.lostAccess).toBeUndefined();
    expect(row.ids).toHaveLength(1);
  }
  const lost = await unsent.count(elsewhere, 'person', [OTHER_ORGANIZATION]);
  expect(lost).toEqual(unknown.map((row) => ({ ...row, elsewhere: 0, lostAccess: 1 })));
  expect(await unsent.count(elsewhere, 'person', [anna.organizationId, OTHER_ORGANIZATION])).toEqual(unknown);
  expect(await unsent.count(elsewhere, 'organization', [OTHER_ORGANIZATION])).toEqual([]);
});

test('reports here, elsewhere and without access count separately even within one kind', async () => {
  const { reportStore, work } = app();
  const ids = [];
  for (const owner of [anna, elsewhere, { ...anna, organizationId: JOB }]) {
    const reportId = crypto.randomUUID();
    ids.push(reportId);
    const form = newReportForm(reportId, 'Auftrag 1', new Date(0), null);
    await reportStore.write(owner, { reportId, jobId: JOB, form });
    await reportStore.release(owner, reportId, form);
  }
  const [reports] = await work.count(anna, 'person', [anna.organizationId, OTHER_ORGANIZATION]);
  expect(reports).toMatchObject({ kind: 'reports', here: 1, elsewhere: 1, lostAccess: 1, sendable: 1 });
  expect(reports?.ids.toSorted()).toEqual(ids.toSorted());
});

test('no send takes time along that the server refused, nor the report of a visit behind it', async () => {
  const { server, signIn, press, outbox, operationsOf, outcomeStore, work } = app();
  server.reply = () => ({ outcome: 'rejected', code: 'forbidden' });
  await signIn('anna');
  await outbox.save(press('switch', BREAK));
  await quiet();
  const time = await operationsOf();
  const outcome = { capturedAt: new Date(0).toISOString(), report: { outcome: 'done', jobId: JOB } } as const;
  await outcomeStore.save({ owner: anna, operationId: REPORT, ...outcome }, null);
  expect(await work.count(anna)).toEqual([
    { kind: 'time', ids: time, here: 1, elsewhere: 0, sendable: 0 },
    { kind: 'outcomes', ids: [REPORT], here: 1, elsewhere: 0, sendable: 0 },
  ]);
});

test('before membership is known a refused time chain is still stopped', async () => {
  const { server, signIn, press, outbox, work } = app();
  server.reply = () => ({ outcome: 'rejected', code: 'forbidden' });
  await signIn('anna');
  await outbox.save(press('switch', BREAK));
  await quiet();
  expect(await work.count({ ...anna, organizationId: '' })).toMatchObject([{ kind: 'time', sendable: 0 }]);
});

test('a refused picture prevents the question from offering a send that cannot help', async () => {
  const { signIn, reportStore, photoStore, work } = app();
  await signIn('anna');
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  await reportStore.write(anna, { reportId: REPORT, jobId: JOB, form });
  const documentId = 'f0000000-0000-4000-8000-000000000002';
  await photoStore.add(
    anna,
    {
      documentId,
      reportId: REPORT,
      linkId: 'f0000000-0000-4000-8000-000000000003',
      jobId: JOB,
      fileName: 'Foto.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 3,
      takenAt: new Date(0).toISOString(),
    },
    'file:///cache/source.jpg',
  );
  await reportStore.release(anna, REPORT, form);
  await photoStore.stop(anna, documentId, 'invalid');
  expect(await work.count(anna)).toEqual([
    { kind: 'reports', ids: [REPORT], here: 1, elsewhere: 0, sendable: 0 },
    { kind: 'photos', ids: [documentId], here: 1, elsewhere: 0, sendable: 0 },
  ]);
});

test('before the organization is known only a released report can be sent', async () => {
  const { reportStore, work } = app();
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  const unknown = { ...anna, organizationId: '' };
  await reportStore.write(anna, { reportId: REPORT, jobId: JOB, form });
  expect(await work.count(unknown)).toMatchObject([{ kind: 'reports', sendable: 0 }]);
  await reportStore.release(anna, REPORT, form);
  expect(await work.count(unknown)).toEqual([
    { kind: 'reports', ids: [REPORT], here: 1, elsewhere: 0, sendable: 1 },
  ]);
  await reportStore.stop(anna, REPORT, 'forbidden');
  expect(await work.count(unknown)).toMatchObject([{ kind: 'reports', sendable: 0 }]);
});

test('the update notice sees a picker that finishes after the block without a remount', async () => {
  const { device, reports, signIn, session, cached } = reportApp();
  await signIn('anna');
  const report = reports.start({ jobId: JOB, jobLabel: 'Auftrag 1', startedAt: null });
  const binding = session.binding();
  if (!binding || !report) throw new Error('No session');
  session.checked(binding, 'outdated');
  const seen: (WorkKind[] | null)[] = [];
  const work = createUnsentWork(device, createOutboxStore(device));
  const { end } = work.watch(reports.subscribe, (kinds) => seen.push(kinds));
  await reportsQuiet();
  expect(seen.at(-1)).toEqual([]);
  await reports.addPhotos(report, [cached()], true);
  await reportsQuiet();
  expect(seen.at(-1)).toEqual(['reports', 'photos']);
  end();
});

test('handover counts unreadable and expired envelopes without suggesting a send', async () => {
  const { reportStore, work, device } = app();
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  await reportStore.write(anna, { reportId: REPORT, jobId: JOB, form });
  await reportStore.release(anna, REPORT, form);
  const [released] = await reportStore.read(anna);
  if (!released) throw new Error('Report missing');
  await device.use((db) => db.exec("UPDATE reports SET state='sent', since='2000-01-01T00:00:00Z'"));
  const stopped = [{ kind: 'reports' as const, ids: [REPORT], here: 1, elsewhere: 0, sendable: 0 }];
  expect(await work.count(anna)).toEqual(stopped);
  await device.use((db) => db.run("UPDATE reports SET form='{', since=?", [released.since]));
  expect(await work.count(anna)).toEqual(stopped);
});

test('one refused photo does not hide a sibling that can still go', async () => {
  const { reports, signIn, phone, cached, device, store } = reportApp();
  await signIn('anna');
  phone.server.away = true;
  const report = reports.start({ jobId: JOB, jobLabel: 'Auftrag 1', startedAt: null });
  if (!report) throw new Error('No session');
  await reports.addPhotos(report, [cached(), cached()]);
  await reports.finish(report);
  await reportsQuiet();
  const photos = await store.read(anna);
  const [first] = photos;
  if (!first) throw new Error('Missing photo');
  await store.stop(anna, first.documentId, 'invalid');
  const work = createUnsentWork(device, createOutboxStore(device));
  expect(await work.count(anna)).toEqual([
    { kind: 'reports', ids: [report.reportId], here: 1, elsewhere: 0, sendable: 0 },
    { kind: 'photos', ids: photos.map(({ documentId }) => documentId), here: 2, elsewhere: 0, sendable: 1 },
  ]);
});

test('a failed notice read is visible and can be retried while blocked', async () => {
  const { phone, work, reportStore, signIn, server, outbox, press } = app();
  await signIn('anna');
  server.reply = () => 'cut';
  await reportStore.write(anna, {
    reportId: REPORT,
    jobId: JOB,
    form: newReportForm(REPORT, 'Auftrag 1', new Date(0), null),
  });
  phone.database.phone.meddle = () => {
    throw new Error('busy');
  };
  const seen: (WorkKind[] | null)[] = [];
  const notice = work.watch(
    () => () => undefined,
    (kinds) => seen.push(kinds),
  );
  await quiet();
  expect(seen).toEqual([null]);
  phone.database.phone.meddle = () => undefined;
  await notice.retry();
  expect(seen).toEqual([null, ['reports']]);
  await outbox.save(press('switch', BREAK));
  await quiet();
  expect(seen.at(-1)).toEqual(['time', 'reports']);
  await notice.retry();
  expect(seen.at(-1)).toEqual(['time', 'reports']);
  notice.end();
});

test('whoever watches the phone hears that time waits, that it no longer does, and nothing after the end', async () => {
  const { server, signIn, press, outbox, work } = app();
  server.reply = () => 'cut';
  await signIn('anna');
  const heard: (WorkKind[] | null)[] = [];
  const { end } = work.watch(
    () => () => undefined,
    (kinds) => heard.push(kinds),
  );
  await quiet();
  expect(heard.at(-1)).toEqual([]);
  await outbox.save(press('end'));
  await quiet();
  expect(heard.at(-1)).toEqual(['time']);
  server.reply = () => accepted(4);
  await outbox.send();
  await quiet();
  expect(heard.at(-1)).toEqual([]);
  const until = heard.length;
  end();
  server.reply = () => 'cut';
  await outbox.save(press('switch', BREAK));
  await quiet();
  expect(await work.held()).toEqual(['time']);
  expect(heard).toHaveLength(until);
});
