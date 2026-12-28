import { expect, test } from 'bun:test';
import { stoppedWork } from './stopped-work';

const JOB = 'c0000000-0000-4000-8000-000000000001';
const report = {
  reportId: 'f0000000-0000-4000-8000-000000000001',
  jobId: JOB,
  form: null,
  state: 'stopped',
  reason: 'invalid',
  since: new Date(0).toISOString(),
  changedAt: new Date(0).toISOString(),
  photos: [],
};
const nothing = { timeStopped: false, reports: [] };

test('one notice leads to the first work that stopped, time before all, and to the next one on its own screen', () => {
  expect(stoppedWork(nothing, '/')).toBeNull();
  expect(stoppedWork({ timeStopped: true, reports: [report] }, '/')?.to).toBe('/uhr');
  const reports = { ...nothing, reports: [report] };
  expect(stoppedWork(reports, '/')).toEqual({
    message: 'Ein Arbeitsnachweis wurde nicht übertragen.',
    label: 'Arbeitsnachweis öffnen',
    to: `/einsatz/arbeitsnachweis/${JOB}`,
  });
  // The screen lists the reports of every job.
  expect(stoppedWork(reports, `/einsatz/arbeitsnachweis/${report.reportId}`)).toBeNull();
  expect(stoppedWork({ timeStopped: true, reports: [report] }, `/einsatz/arbeitsnachweis/${JOB}`)?.to).toBe(
    '/uhr',
  );
});
