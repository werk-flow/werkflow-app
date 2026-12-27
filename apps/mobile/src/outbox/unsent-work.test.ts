import { expect, test } from 'bun:test';
import { newReportForm } from '../reports/report-form';
import { OTHER_ORGANIZATION } from '../session/fixtures';
import { anna, app, BREAK, quiet } from './fixtures';

const JOB = 'c0000000-0000-4000-8000-000000000001';
const REPORT = 'f0000000-0000-4000-8000-000000000001';
const elsewhere = { ...anna, organizationId: OTHER_ORGANIZATION };

test('every kind of work counts the same way, for its person and by organization, and the sign-in hears of all of it', async () => {
  const { server, signIn, press, outbox, reportStore, photoStore, work } = app();
  expect(await work.held()).toEqual([]);
  server.reply = () => 'cut';
  await signIn('anna');
  await outbox.save(press('switch', BREAK));
  await quiet();
  expect(await work.held()).toEqual(['time']);
  const form = newReportForm(REPORT, 'Auftrag 1', new Date(0), null);
  await reportStore.write(elsewhere, { reportId: REPORT, jobId: JOB, form });
  await photoStore.add(
    elsewhere,
    {
      documentId: 'f0000000-0000-4000-8000-000000000002',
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
  expect(await work.count(anna)).toEqual([
    { kind: 'time', here: 1, elsewhere: 0, sendable: 1 },
    { kind: 'reports', here: 0, elsewhere: 1, sendable: 0 },
    { kind: 'photos', here: 0, elsewhere: 1, sendable: 0 },
  ]);
  // A draft goes once its person saved it, and its photo with it.
  await reportStore.release(elsewhere, REPORT);
  expect(await work.count(elsewhere)).toEqual([
    { kind: 'time', here: 0, elsewhere: 1, sendable: 0 },
    { kind: 'reports', here: 1, elsewhere: 0, sendable: 1 },
    { kind: 'photos', here: 1, elsewhere: 0, sendable: 0 },
  ]);
  expect(await work.count({ ...anna, userId: JOB })).toEqual([]);
});

test('no send takes time along that the server refused', async () => {
  const { server, signIn, press, outbox, work } = app();
  server.reply = () => ({ outcome: 'rejected', code: 'forbidden' });
  await signIn('anna');
  await outbox.save(press('switch', BREAK));
  await quiet();
  expect(await work.count(anna)).toEqual([{ kind: 'time', here: 1, elsewhere: 0, sendable: 0 }]);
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
  await reportStore.release(anna, REPORT);
  await photoStore.stop(anna, documentId, 'invalid');
  expect(await work.count(anna)).toEqual([
    { kind: 'reports', here: 1, elsewhere: 0, sendable: 0 },
    { kind: 'photos', here: 1, elsewhere: 0, sendable: 0 },
  ]);
});
