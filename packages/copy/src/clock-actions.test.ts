import { describe, expect, test } from 'bun:test';

import {
  clockJobLabel,
  describeActivity,
  deriveClockActions,
  isSameActivitySelection,
  selectClockHotKeys,
  selectionForPickedJob,
} from './clock-actions';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { ClockJobInfo, LiveClockState } from '@werkflow/domain/clock-state';

const job: ClockJobInfo = {
  id: 'job-1',
  title: 'Heizungswartung',
  jobNumber: 'AUF-2026-1',
  status: 'in_bearbeitung',
  projectName: null,
  clientName: 'Müller',
};

function state(overrides: Partial<LiveClockState>): LiveClockState {
  return {
    organizationId: 'org',
    breakPolicy: {
      breakMode: 'manual',
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      secondStep: null,
    },
    dayBreakPolicy: null,
    status: 'working',
    isClockedIn: true,
    isOnBreak: false,
    clockInTime: '2026-09-15T06:00:00.000Z',
    recoveryMeasuredFrom: '2026-09-15T06:00:00.000Z',
    statusStartedAt: '2026-09-15T06:00:00.000Z',
    breakStartTime: null,
    todayMinutes: 0,
    workMinutes: 0,
    breakMinutes: 0,
    trackedBreakMinutes: 0,
    timelineSegments: [],
    activeJobId: 'job-1',
    activeJobInfo: job,
    captureModel: 'canonical',
    sessionId: 'session',
    sessionVersion: 1,
    currentSegmentId: 'segment',
    currentActivity: createActivitySelection('work', 'job-1'),
    resumeActivity: createActivitySelection('work', 'job-1'),
    resumeJobInfo: job,
    recoveryReason: null,
    legacyOpen: false,
    standbyMinutes: 0,
    uncountedStandbyMinutes: 0,
    standbyCountsAsWorkingTime: true,
    travelMinutes: 0,
    calloutMinutes: 0,
    internalMinutes: 0,
    fetchedAt: '2026-09-15T06:30:00.000Z',
    ...overrides,
  };
}

describe('running job label', () => {
  test('same-titled jobs differ by number and customer', () => {
    const other = { ...job, id: 'job-2', jobNumber: 'AUF-2026-2', clientName: 'Becker' };
    expect(describeActivity(createActivitySelection('work', 'job-1'), job)).toBe(
      'Arbeit · Heizungswartung · AUF-2026-1 · Müller',
    );
    expect(clockJobLabel(other)).toBe('Heizungswartung · AUF-2026-2 · Becker');
  });

  test('a job without number or customer keeps its title, an unknown job reads „Auftrag“', () => {
    expect(clockJobLabel({ ...job, jobNumber: null, clientName: null })).toBe('Heizungswartung');
    expect(clockJobLabel(null)).toBe('Auftrag');
  });
});

describe('clock actions per state', () => {
  test('clocked out offers a plain start, a job start and a drive', () => {
    expect(deriveClockActions(null).map((action) => action.label)).toEqual([
      'Arbeit starten',
      'Arbeit an Auftrag …',
      'Fahrt starten',
      'Weitere Aktivitäten …',
    ]);
  });

  test('working on a job offers the break first and the drive keeps the job', () => {
    const actions = deriveClockActions(state({}));
    expect(actions.map((action) => action.label)).toEqual([
      'Pause',
      'Fahrt starten',
      'Auftrag wechseln …',
      'Erfassung beenden',
      'Weitere Aktivitäten …',
    ]);
    const travel = actions[1];
    expect(travel?.kind === 'transition' ? travel.selection : null).toEqual(
      createActivitySelection('travel', 'job-1'),
    );
    expect(selectClockHotKeys(actions).map((action) => action.label)).toEqual(['Pause', 'Fahrt starten']);
  });

  test('hides the break under the automatic rule and asks to assign a job when unallocated', () => {
    const actions = deriveClockActions(
      state({
        breakPolicy: {
          breakMode: 'automatic',
          autoBreakThresholdMinutes: 360,
          autoBreakDurationMinutes: 30,
          secondStep: null,
        },
        activeJobId: null,
        activeJobInfo: null,
        currentActivity: createActivitySelection('work'),
      }),
    );
    expect(actions.map((action) => action.label)).toEqual([
      'Fahrt starten',
      'Auftrag zuordnen …',
      'Erfassung beenden',
      'Weitere Aktivitäten …',
    ]);
  });

  test('a break resumes what it interrupted, with the job by name', () => {
    const actions = deriveClockActions(
      state({
        status: 'on_break',
        isOnBreak: true,
        activeJobId: null,
        activeJobInfo: null,
        currentActivity: createActivitySelection('break'),
      }),
    );
    expect(actions.map((action) => action.label)).toEqual([
      'Weiter: Arbeit · Heizungswartung · AUF-2026-1 · Müller',
      'Weiter ohne Auftrag',
      'Anderer Auftrag …',
      'Erfassung beenden',
      'Weitere Aktivitäten …',
    ]);
    const resume = actions[0];
    expect(resume?.kind === 'transition' ? resume.selection : null).toEqual(
      createActivitySelection('work', 'job-1'),
    );
    expect(selectClockHotKeys(actions).map((action) => action.id)).toEqual(['resume', 'resume-unallocated']);
  });

  test('a break without a remembered job offers one plain resume', () => {
    const labels = deriveClockActions(
      state({
        status: 'on_break',
        isOnBreak: true,
        activeJobId: null,
        activeJobInfo: null,
        currentActivity: createActivitySelection('break'),
        resumeActivity: null,
        resumeJobInfo: null,
      }),
    ).map((action) => action.label);
    expect(labels).toEqual([
      'Weiter: Arbeit',
      'Anderer Auftrag …',
      'Erfassung beenden',
      'Weitere Aktivitäten …',
    ]);
  });

  test('a drive arrives at its job in one action', () => {
    const actions = deriveClockActions(
      state({
        currentActivity: createActivitySelection('travel', 'job-1'),
        resumeActivity: createActivitySelection('travel', 'job-1'),
      }),
    );
    expect(actions.map((action) => action.label)).toEqual([
      'Arbeit an Heizungswartung · AUF-2026-1 · Müller',
      'Arbeit an anderem Auftrag …',
      'Pause',
      'Erfassung beenden',
      'Weitere Aktivitäten …',
    ]);
    expect(selectClockHotKeys(actions).map((action) => action.id)).toEqual(['arrive', 'arrive-other-job']);
  });

  test('the next step leaves out a job the person may not clock on any more', () => {
    const next = (kind: 'travel' | 'work', id: string) =>
      deriveClockActions(
        state({
          currentActivity: createActivitySelection(kind, 'job-1'),
          resumeActivity: createActivitySelection(kind),
          resumeJobInfo: null,
        }),
      ).find((action) => action.id === id);
    expect(next('travel', 'arrive')).toMatchObject({
      label: 'Arbeit starten',
      selection: createActivitySelection('work'),
    });
    expect(next('work', 'travel')).toMatchObject({ selection: createActivitySelection('travel') });
  });

  test('an unchanged selection is recognized, a changed qualifier or job is not', () => {
    const travel = createActivitySelection('travel', 'job-1');
    const driven: TimeActivitySelection = {
      kind: 'travel',
      allocationKind: 'job',
      jobId: 'job-1',
      travelRoute: 'unspecified',
      travelRole: 'driver',
    };
    expect(isSameActivitySelection(travel, createActivitySelection('travel', 'job-1'))).toBe(true);
    expect(isSameActivitySelection(travel, driven)).toBe(false);
    expect(
      isSameActivitySelection(
        createActivitySelection('work', 'job-1'),
        createActivitySelection('work', 'job-2'),
      ),
    ).toBe(false);
    expect(isSameActivitySelection(createActivitySelection('work'), createActivitySelection('work'))).toBe(
      true,
    );
    expect(isSameActivitySelection(createActivitySelection('break'), null)).toBe(false);
  });

  test('a picked job starts work, also as the arrival after a drive, and a call-out stays one', () => {
    const picked = (kind: TimeActivitySelection['kind'], jobId: string | null) =>
      selectionForPickedJob(state({ currentActivity: createActivitySelection(kind, 'job-1') }), jobId);
    expect(picked('travel', 'job-2')).toEqual(createActivitySelection('work', 'job-2'));
    expect(picked('travel', null)).toEqual(createActivitySelection('work'));
    expect(picked('break', 'job-2')).toEqual(createActivitySelection('work', 'job-2'));
    expect(picked('callout', 'job-2')).toEqual(createActivitySelection('callout', 'job-2'));
    expect(selectionForPickedJob(null, null)).toEqual(createActivitySelection('work'));
  });
});
