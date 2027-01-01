import { expect, test } from 'bun:test';
import type { StoredBooking } from './material/booking-store';
import { SEAL } from './material/fixtures';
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
  decision: null,
  photos: [],
};
const booking: StoredBooking = {
  operationId: 'f0000000-0000-4000-8000-000000000002',
  lineId: 'f0000000-0000-4000-8000-000000000003',
  jobId: JOB,
  jobLabel: 'Heizung warten',
  action: 'use',
  newLine: false,
  ...SEAL,
  quantity: 1,
  location: null,
  note: null,
  capturedAt: new Date(0).toISOString(),
  state: 'refused',
  reason: 'version_conflict',
  lostAt: null,
};
const outcome = {
  jobId: JOB,
  operationId: 'f0000000-0000-4000-8000-000000000004',
  capturedAt: new Date(0).toISOString(),
  report: { outcome: 'done', jobId: JOB },
  state: 'stopped',
  reason: 'completion_blocked',
  gates: ['running_clock'],
  since: new Date(0).toISOString(),
  ahead: [],
} as const;
const nothing = { timeStopped: false, reports: [], waiting: [], bookings: [], outcomes: [] };

test('one notice leads to the first work that stopped, time before all, and to the next one on its own screen', () => {
  expect(stoppedWork(nothing, '/')).toBeNull();
  expect(stoppedWork({ ...nothing, timeStopped: true, reports: [report] }, '/')?.to).toBe('/uhr');
  const reports = { ...nothing, reports: [report] };
  expect(stoppedWork(reports, '/')).toEqual({
    message: 'Ein Arbeitsnachweis wurde nicht übertragen.',
    label: 'Arbeitsnachweis öffnen',
    to: `/einsatz/arbeitsnachweis/${JOB}`,
  });
  // The screen lists the reports of every job.
  expect(stoppedWork(reports, `/einsatz/arbeitsnachweis/${report.reportId}`)).toBeNull();
  expect(
    stoppedWork({ ...nothing, timeStopped: true, reports: [report] }, `/einsatz/arbeitsnachweis/${JOB}`)?.to,
  ).toBe('/uhr');
});

test('a refused booking names its job and leads to it, behind time and reports, and one that waits is no notice', () => {
  const refused = { ...nothing, bookings: [booking] };
  expect(stoppedWork(refused, '/')).toEqual({
    message: 'Heizung warten: Eine Materialbuchung wurde nicht übertragen.',
    label: 'Einsatz öffnen',
    to: `/einsatz/${JOB}`,
  });
  expect(stoppedWork(refused, `/einsatz/${JOB}`)).toBeNull();
  expect(stoppedWork(refused, '/einsatz/material', booking.operationId)).toBeNull();
  expect(stoppedWork(refused, '/einsatz/material')?.to).toBe(`/einsatz/${JOB}`);
  expect(stoppedWork(refused, `/einsatz/${report.reportId}`)?.to).toBe(`/einsatz/${JOB}`);
  expect(stoppedWork({ ...refused, reports: [report] }, '/')?.label).toBe('Arbeitsnachweis öffnen');
  expect(stoppedWork({ ...nothing, bookings: [{ ...booking, state: 'waiting' }] }, '/')).toBeNull();
});

test('a booking stopped with its person’s access says so in the notice, also where the server had refused it', () => {
  const lost = { ...booking, lostAt: '2026-12-24T09:00:00.000Z' };
  const notice = (row: StoredBooking) => stoppedWork({ ...nothing, bookings: [row] }, '/')?.message;
  for (const reason of ['forbidden', 'version_conflict'])
    expect(notice({ ...lost, reason })).toBe(
      'Heizung warten: Die Übertragung einer Materialbuchung wurde gestoppt.',
    );
  expect(notice({ ...booking, reason: 'forbidden' })).toBe(
    'Heizung warten: Eine Materialbuchung wurde nicht übertragen.',
  );
});

test('a retry form hides only its own refusal, leaving the next job in the notice', () => {
  const other = { ...booking, operationId: 'other', jobId: 'another' };
  const work = { ...nothing, bookings: [booking, other] };
  expect(stoppedWork(work, '/einsatz/material', booking.operationId)?.to).toBe('/einsatz/another');
});

test('the report of a visit comes last, and its own Einsatz shows it', () => {
  const refused = { ...nothing, outcomes: [outcome] };
  expect(stoppedWork(refused, '/')).toEqual({
    message: 'Eine Meldung zu einem Einsatz wurde nicht übertragen.',
    label: 'Einsatz öffnen',
    to: `/einsatz/${JOB}`,
  });
  for (const path of [`/einsatz/${JOB}`, `/einsatz/abschluss/${JOB}`])
    expect(stoppedWork(refused, path)).toBeNull();
  expect(stoppedWork({ ...refused, bookings: [booking] }, '/')?.message).toContain('Materialbuchung');
  expect(stoppedWork({ ...nothing, outcomes: [{ ...outcome, state: 'saved' }] }, '/')).toBeNull();
});

test('only a renewable decision points to its own job’s report even from another job’s report', () => {
  const decision = { jobId: JOB, canResend: true };
  const work = { ...nothing, waiting: [decision] };
  const to = `/einsatz/arbeitsnachweis/${JOB}`;
  expect(stoppedWork(work, '/einsatz/arbeitsnachweis/another')).toEqual({
    message: 'Eine Kundenentscheidung wurde nicht übertragen.',
    label: 'Arbeitsnachweis öffnen',
    to,
  });
  expect(stoppedWork(work, to)).toBeNull();
  expect(stoppedWork({ ...nothing, waiting: [{ ...decision, canResend: false }] }, '/')).toBeNull();
});
