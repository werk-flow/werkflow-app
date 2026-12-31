import { describe, expect, test } from 'bun:test';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import { isClockStateEventRelevant, isCorrectionEventFor } from './clock-state-events';

const viewer = 'aaaaaaaa-0000-0000-0000-000000000001';
const colleague = 'bbbbbbbb-0000-0000-0000-000000000002';
const workingOn = (jobId: string | null) => ({
  activeJobId: jobId,
  isOnBreak: false,
  resumeActivity: createActivitySelection('work', jobId),
});
const onBreakFrom = (resumeActivity: TimeActivitySelection) => ({
  activeJobId: null,
  isOnBreak: true,
  resumeActivity,
});

describe('clock-state event relevance (Step 2, PF-29)', () => {
  test.each([
    ['start', 'time_sessions', 'INSERT', false],
    ['start', 'time_segments', 'INSERT', false],
    ['switch', 'time_segments', 'UPDATE', true],
    ['switch', 'time_sessions', 'UPDATE', false],
    ['switch', 'time_segments', 'INSERT', false],
    ['end', 'time_segments', 'UPDATE', true],
    ['end', 'time_sessions', 'UPDATE', false],
    ['legacy start', 'time_entries', 'INSERT', true],
  ] as const)('%s: %s %s reads the viewer’s clock only when relevant', (_, table, eventType, other) => {
    const change = (person: string) => ({
      table,
      eventType,
      old: null,
      new: table === 'time_segments' ? { start_source: 'employee', started_by: person } : { user_id: person },
    });
    expect(isClockStateEventRelevant(change(viewer), null, viewer)).toBe(true);
    expect(isClockStateEventRelevant(change(colleague), null, viewer)).toBe(other);
    expect(isClockStateEventRelevant(change(colleague), null, null)).toBe(true);
    expect(isClockStateEventRelevant(change(colleague), null, 'unknown')).toBe(true);
    expect(isClockStateEventRelevant(change(viewer), null, viewer.toUpperCase())).toBe(true);
  });

  test.each([
    ['time_sessions', {}],
    ['time_sessions', { user_id: null }],
    ['time_sessions', { user_id: 'unknown' }],
    ['time_segments', { started_by: colleague }],
    ['time_segments', { start_source: 'legacy_compatibility', started_by: colleague }],
    ['time_segments', { start_source: 'employee' }],
    ['time_segments', { start_source: 'employee', started_by: null }],
    ['time_segments', { start_source: 'employee', started_by: 'unknown' }],
  ] as const)('%s reads when the row cannot identify whose time changed: %j', (table, row) => {
    const event = { table, eventType: 'INSERT' as const, new: row, old: null };
    expect(isClockStateEventRelevant(event, null, viewer)).toBe(true);
  });

  test('a deletion notice naming only a row still reads the clock', () => {
    const event = { table: 'time_segments', new: null, old: { id: 'g1' } };
    expect(isClockStateEventRelevant(event, workingOn('job-1'), viewer)).toBe(true);
  });

  test('a job change matters only for the running session job', () => {
    expect(
      isClockStateEventRelevant(
        { table: 'jobs', new: { id: 'job-1', title: 'x' }, old: null },
        workingOn('job-1'),
        viewer,
      ),
    ).toBe(true);
    expect(
      isClockStateEventRelevant(
        { table: 'jobs', new: { id: 'job-2' }, old: null },
        workingOn('job-1'),
        viewer,
      ),
    ).toBe(false);
    expect(isClockStateEventRelevant({ table: 'jobs', new: { id: 'job-2' }, old: null }, null, viewer)).toBe(
      false,
    );
  });

  test('on a break the interrupted job counts, also once the next activity had to leave it out', () => {
    const change = (id: string) => ({ table: 'jobs', new: { id }, old: null });
    const reads = (id: string, resume: TimeActivitySelection) =>
      isClockStateEventRelevant(change(id), onBreakFrom(resume), viewer);
    const onJob = createActivitySelection('work', 'job-1');
    expect([reads('job-1', onJob), reads('job-2', onJob)], 'parked or finished during the break').toEqual([
      true,
      false,
    ]);
    expect(reads('job-1', createActivitySelection('work')), 'open again during the break').toBe(true);
    expect(reads('job-1', createActivitySelection('internal_activity')), 'no job interrupted').toBe(false);
    expect(isClockStateEventRelevant(change('job-1'), workingOn(null), viewer)).toBe(false);
  });

  test('a delete payload carries only the id and is judged by it', () => {
    expect(
      isClockStateEventRelevant(
        { table: 'jobs', new: null, old: { id: 'job-1', organization_id: 'o' } },
        workingOn('job-1'),
        viewer,
      ),
    ).toBe(true);
    expect(
      isClockStateEventRelevant(
        { table: 'jobs', new: null, old: { id: 'job-9', organization_id: 'o' } },
        workingOn('job-1'),
        viewer,
      ),
    ).toBe(false);
  });

  test('a payload without an id reads rather than guesses', () => {
    expect(isClockStateEventRelevant({ table: 'jobs', new: null, old: null }, null, viewer)).toBe(true);
  });

  test('a correction request reads the clock only when it concerns the viewer’s own time', () => {
    const request = (subject: string, requester: string) => ({
      table: 'time_correction_requests',
      new: { id: 'r1', organization_id: 'o', subject_user_id: subject, requested_by: requester },
      old: { id: 'r1', organization_id: 'o' },
    });
    expect(isClockStateEventRelevant(request(viewer, viewer), null, viewer)).toBe(true);
    expect(isClockStateEventRelevant(request(viewer, colleague), null, viewer)).toBe(true);
    expect(isClockStateEventRelevant(request(colleague, viewer), null, viewer)).toBe(true);
    // A manager approving a colleague's request: the manager's clock keeps its state.
    expect(isClockStateEventRelevant(request(colleague, colleague), null, viewer)).toBe(false);
    expect(isClockStateEventRelevant(request(viewer, viewer), null, null)).toBe(false);
  });
});

describe('correction request events of the people a view shows', () => {
  const request = (row: Record<string, unknown> | null) => ({
    table: 'time_correction_requests',
    new: row,
    old: { id: 'r1', organization_id: 'o' },
  });

  test('pass for a shown person’s request and skip another person’s', () => {
    const shown = [viewer, 'user-shown'];
    expect(
      isCorrectionEventFor(request({ subject_user_id: 'user-shown', requested_by: 'boss' }), shown),
    ).toBe(true);
    expect(isCorrectionEventFor(request({ subject_user_id: 'boss', requested_by: viewer }), shown)).toBe(
      true,
    );
    expect(isCorrectionEventFor(request({ subject_user_id: colleague, requested_by: 'boss' }), shown)).toBe(
      false,
    );
    expect(isCorrectionEventFor(request({ subject_user_id: colleague, requested_by: 'boss' }), [])).toBe(
      false,
    );
  });

  test('read a deletion notice that names nobody, and pass every other table', () => {
    expect(isCorrectionEventFor(request(null), [viewer])).toBe(true);
    // A partial payload that lacks either person can't rule the event out.
    expect(isCorrectionEventFor(request({ subject_user_id: colleague }), [viewer])).toBe(true);
    expect(isCorrectionEventFor(request({ requested_by: colleague }), [viewer])).toBe(true);
    expect(
      isCorrectionEventFor({ table: 'time_entries', new: { user_id: colleague }, old: null }, [viewer]),
    ).toBe(true);
  });
});
