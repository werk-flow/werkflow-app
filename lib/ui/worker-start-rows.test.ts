import { expect, test } from 'bun:test';
import type { FieldSyncToday, FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { workerStartClockView } from '@/components/dashboard/worker-start-clock';
import { RUNNING_CLOCK_STATE } from '@/tests/ui-contracts/clock-state-fixture';
import {
  currentAssignment,
  currentVisitDetails,
  visitTime,
  type StartClock,
} from '@/components/dashboard/worker-start-rows';

const visit = { startAt: '2026-09-12T06:00:00Z', endAt: '2026-09-12T10:00:00Z' };
const job: FieldSyncTodayAssignment = {
  jobId: 'job',
  jobNumber: null,
  title: 'Wartung',
  requestedOutcome: null,
  plannedWorkingMinutes: null,
  visits: [visit],
  customerName: null,
  customerPhone: '0711 0000',
  siteName: 'Werkstatt',
  siteAddress: null,
  accessNotes: null,
  contactName: null,
  contactRole: null,
  contactPhone: null,
  project: null,
  instructions: [],
};
const day: FieldSyncToday = {
  version: 'v1',
  berlinDate: '2026-09-12',
  validUntil: '2026-09-12T22:00:00Z',
  userId: 'user',
  organizationId: RUNNING_CLOCK_STATE.organizationId,
  assignments: [{ ...job, jobId: 'other' }, job],
};
const working = {
  ...RUNNING_CLOCK_STATE,
  activeJobId: job.jobId,
  currentActivity: { kind: 'work', allocationKind: 'job', jobId: job.jobId },
} as const;
const clock: StartClock = {
  state: working,
  confirmed: working,
  isReady: true,
  statusError: null,
  isPending: false,
  marker: null,
};

test('only confirmed work in the scoped day selects a visit, regardless of its position', () => {
  expect(currentAssignment(clock, day, day.berlinDate)).toBe(job);
  expect(currentAssignment(clock, { ...day, assignments: [] }, day.berlinDate)).toBeNull();
  expect(currentAssignment(clock, { ...day, organizationId: 'other' }, day.berlinDate)).toBeNull();
  expect(currentAssignment(clock, day, '2026-09-13')).toBeNull();
  for (const change of [
    { confirmed: null },
    { isReady: false },
    { statusError: 'failed' },
    { isPending: true },
    { marker: 'offline' },
    { state: RUNNING_CLOCK_STATE },
  ] as const)
    expect(currentAssignment({ ...clock, ...change }, day, day.berlinDate)).toBeNull();
});

test('break, travel, an old confirmation and an inconsistent job keep the summary hidden', () => {
  for (const state of [
    { ...working, isOnBreak: true },
    {
      ...working,
      currentActivity: {
        kind: 'travel',
        allocationKind: 'job',
        jobId: job.jobId,
        travelRoute: 'other',
        travelRole: 'driver',
      },
    },
    { ...working, fetchedAt: '2026-09-11T08:30:00Z' },
    { ...working, activeJobId: 'other' },
  ] as const)
    expect(currentAssignment({ ...clock, state, confirmed: state }, day, day.berlinDate)).toBeNull();
});

test('a visit window must be unique and shortcuts require an address or dialable number', () => {
  expect(currentVisitDetails(job)).toEqual({ window: '08:00–12:00', route: null, call: 'tel:07110000' });
  expect(
    currentVisitDetails({ ...job, visits: [visit, visit], contactPhone: '+49 123', siteAddress: 'Am Hof 1' }),
  ).toEqual({ window: null, route: 'geo:0,0?q=Am%20Hof%201', call: 'tel:+49123' });
  expect(
    currentVisitDetails({
      ...job,
      contactPhone: '-',
      customerPhone: null,
      visits: [{ startAt: null, endAt: null }],
    }),
  ).toEqual({ window: null, route: null, call: null });
});

test('visit rows and the current summary date both ends across Berlin midnight', () => {
  const overnight = { startAt: '2026-11-17T22:00:00Z', endAt: '2026-11-17T23:30:00Z' };
  const multiDay = { startAt: '2026-11-16T07:00:00Z', endAt: '2026-11-18T09:30:00Z' };
  for (const [window, start, end] of [
    [overnight, '17.11., 23:00', '18.11., 00:30'],
    [multiDay, '16.11., 08:00', '18.11., 10:30'],
    [{ ...multiDay, startAt: overnight.endAt }, '00:30', '10:30'],
  ] as const) {
    expect(visitTime(window)).toEqual({ start, end });
    expect(currentVisitDetails({ ...job, visits: [window] }).window).toBe(`${start}–${end}`);
  }
});

test('a confirmed overnight shift counts only the minutes since Berlin midnight', () => {
  const overnight = {
    ...working,
    clockInTime: '2026-09-11T21:00:00Z',
    statusStartedAt: '2026-09-11T21:00:00Z',
    fetchedAt: '2026-09-12T00:15:00Z',
    todayMinutes: 0,
    workMinutes: 0,
  };
  expect(
    workerStartClockView({ ...clock, state: overnight, confirmed: overnight }, day.berlinDate),
  ).toMatchObject({
    kind: 'ready',
    workingMinutes: 135,
  });
});
