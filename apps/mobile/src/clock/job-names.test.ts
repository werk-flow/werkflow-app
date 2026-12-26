import { expect, test } from 'bun:test';
import { describeActivity } from '@werkflow/copy/clock-actions';
import { WORKING } from '@werkflow/domain/fixtures/clock-state';
import { ANNA } from '../session/fixtures';
import { todayOf } from '../store/fixtures';
import { withJobNames } from './job-names';

const day = todayOf(ANNA);
const [visit] = day.assignments;
const label = (clock: typeof WORKING): string =>
  clock.currentActivity ? describeActivity(clock.currentActivity, clock.activeJobInfo) : '';

test('a clock kept without names takes its job’s from the day, and one of another day keeps what it knows', () => {
  if (!visit) throw new Error('The day of the fixtures has no visit.');
  const selection = { kind: 'work', allocationKind: 'job', jobId: visit.jobId } as const;
  const kept = {
    ...WORKING,
    activeJobId: visit.jobId,
    currentActivity: selection,
    resumeActivity: selection,
    activeJobInfo: null,
  };
  expect(label(withJobNames(kept, day))).toContain(`Arbeit · ${visit.title}`);
  expect(withJobNames(kept, day).resumeJobInfo?.id).toBe(visit.jobId);
  expect(label(withJobNames(kept, null))).toBe('Arbeit · Auftrag');
  expect(withJobNames(WORKING, day).activeJobInfo).toEqual(WORKING.activeJobInfo);
});
