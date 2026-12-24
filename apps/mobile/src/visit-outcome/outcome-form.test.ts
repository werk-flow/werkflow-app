import { expect, test } from 'bun:test';
import { WORKING } from '@werkflow/domain/fixtures/clock-state';
import { JOB } from '../photos/fixtures';
import { DONE, NOT_POSSIBLE, PARTIAL } from './fixtures';
import { knownGates, outcomeForm, reportOf } from './outcome-form';

const empty = outcomeForm(null);

test('a report changes back into the form it came from', () => {
  for (const report of [DONE, PARTIAL, NOT_POSSIBLE])
    expect(reportOf(JOB, outcomeForm(report))).toEqual({ report, problem: null });
});

test('the form names what is missing, by the limits of the server', () => {
  const problemOf = (change: Partial<typeof empty>) => reportOf(JOB, { ...empty, ...change }).problem;
  expect(reportOf(JOB, empty)).toEqual({ report: null, problem: null });
  expect(problemOf({ outcome: 'partial', openPoint: ' ab ' })).toBe('openPoint');
  expect(problemOf({ outcome: 'partial', openPoint: 'x'.repeat(1001) })).toBe('openPoint');
  expect(problemOf({ outcome: 'partial', openPoint: 'Bad' })).toBeNull();
  expect(problemOf({ outcome: 'not_possible' })).toBe('reason');
  expect(problemOf({ outcome: 'not_possible', reason: 'other' })).toBe('note');
  expect(problemOf({ outcome: 'not_possible', reason: 'no_access', note: 'ab' })).toBe('note');
  expect(problemOf({ outcome: 'not_possible', reason: 'no_access', note: '  ' })).toBeNull();
});

test('the phone names the gates it sees: time on this job, an open required point, a blocker', () => {
  const list = <Item>(...items: Item[]) => ({ items, overflow: false });
  const instruction = (requirementState: string, isCompleted: boolean) => ({
    id: '1',
    content: 'Abgaswerte gemessen',
    itemKind: 'task',
    groupLabel: null,
    notes: null,
    requirementState,
    isCompleted,
    completionVersion: 1,
  });
  const blocker = { id: '1', kind: 'parking', reason: null, details: null, nextReviewDate: null };
  const job = {
    id: JOB,
    jobNumber: null,
    title: 'Therme',
    requestedOutcome: null,
    priority: 'mittel' as const,
    plannedDate: null,
    plannedTime: null,
    plannedWorkingMinutes: null,
    customerName: null,
    customerPhone: null,
    siteName: null,
    siteAddress: null,
    accessNotes: null,
    contactName: null,
    contactRole: null,
    contactPhone: null,
    project: null,
  };
  const activity = { kind: 'work', allocationKind: 'job', jobId: JOB } as const;
  const onJob = { ...WORKING, activeJobId: JOB, currentActivity: activity };
  const clear = {
    job,
    instructions: list(instruction('required', true), instruction('optional', false)),
    blockers: list<typeof blocker>(),
  };
  expect(knownGates(clear, null)).toEqual([]);
  expect(knownGates({ ...clear, job: { ...job, id: 'another' } }, onJob)).toEqual([]);
  expect(
    knownGates({ job, instructions: list(instruction('required', false)), blockers: list(blocker) }, onJob),
  ).toEqual(['running_clock', 'open_required_instructions', 'open_blockers']);
});
