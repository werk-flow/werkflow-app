import { expect, test } from 'bun:test';
import { deletionQuestion, jobLine, needsPerson, photoStopped, reportView } from './report-messages';
import { newReportForm } from './reports/report-form';
import { NO_ACCESS, PAST_LIMIT, REFERENCE_GONE, type StoredReport } from './reports/report-store';

const NOW = '2026-12-24T12:00:00.000Z';
const report = (state: string, reason: string | null = null, photos: string[] = []): StoredReport => ({
  reportId: 'a',
  jobId: 'b',
  form: newReportForm('c', 'Auftrag 1', new Date(NOW), null),
  state,
  reason,
  since: NOW,
  changedAt: NOW,
  photos: photos.map((at, index) => ({
    documentId: String(index),
    linkId: String(index),
    fileName: 'Foto.jpg',
    state: at,
    reason: null,
  })),
});

test('a job is its number and its title, or its title alone', () => {
  expect(jobLine({ jobNumber: 'AUF-2026-1', title: 'Heizung warten' })).toBe('AUF-2026-1 · Heizung warten');
  expect(jobLine({ jobNumber: null, title: 'Heizung warten' })).toBe('Heizung warten');
});

test('only a report whose person can act offers a step, and none that the store would refuse', () => {
  const steps = (...stored: Parameters<typeof report>) => reportView(report(...stored), false).steps;
  expect(steps('draft')).toEqual({ edit: true, send: null, remove: true });
  expect(steps('ready')).toEqual({ edit: true, send: 'now', remove: true });
  // The server may hold it.
  expect(steps('sent')).toEqual({ edit: false, send: 'now', remove: false });
  expect(steps('stopped', PAST_LIMIT)).toEqual({ edit: true, send: 'again', remove: true });
  expect(steps('stopped', NO_ACCESS)).toEqual({ edit: false, send: null, remove: true });
  expect(steps('ready', null, ['stopped', 'registered'])).toEqual({ edit: true, send: null, remove: true });
  expect(reportView({ ...report('draft'), form: null }, false).steps).toEqual({
    edit: false,
    send: null,
    remove: true,
  });
});

test('what waits says so without promising a send while the app is closed', () => {
  const waiting = reportView(report('ready', null, ['registered', 'saved']), false);
  expect([waiting.label, waiting.hint]).toEqual([
    'Auf diesem Gerät gespeichert',
    'Wird übertragen, sobald du wieder Netz hast und die App offen ist.',
  ]);
  expect(reportView(report('ready', null, ['registered', 'saved']), true).label).toBe(
    'Wird hochgeladen (1 von 2 Fotos)',
  );
  expect(reportView(report('ready'), true).label).toBe('Wird übertragen …');
});

test('a report that stopped says why, and what no longer goes out names the day it is deleted', () => {
  const hint = (reason: string) => reportView(report('stopped', reason), false).hint;
  const hints = [PAST_LIMIT, REFERENCE_GONE, 'invalid', NO_ACCESS, 'idempotency_conflict'].map(hint);
  expect(new Set(hints).size).toBe(5);
  expect(hint(NO_ACCESS)).toContain('am 31.12.2026 von diesem Gerät gelöscht');
});

test('the banner calls its person to a stop, and to nothing that goes by itself', () => {
  expect([report('stopped', 'invalid'), report('ready', null, ['stopped'])].every(needsPerson)).toBe(true);
  expect([report('draft'), report('ready'), report('sent')].some(needsPerson)).toBe(false);
});

test('a photo whose file is gone is never offered to be sent again', () => {
  expect(photoStopped(2, 'file_missing')).not.toContain('erneut');
  expect(photoStopped(2, 'invalid')).toStartWith('Foto 2 ');
});

test('the question before a deletion says which photos stay with the job', () => {
  const message = (photos: string[]) => deletionQuestion(report('ready', null, photos)).message;
  expect(message(['saved'])).toEndWith('Nach dem Löschen sind sie nicht wiederherstellbar.');
  expect(message(['saved', 'registered'])).toEndWith('bleiben in den Dokumenten des Auftrags.');
});
