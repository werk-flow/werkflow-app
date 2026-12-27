import { expect, test } from 'bun:test';
import { deriveClockActions } from '@werkflow/copy/clock-actions';
import { applyTransitionEcho } from '@werkflow/domain/clock-echo';
import type { Answer } from '../api/field-sync-client';
import { ANNA, BEN, ORGANIZATION, OTHER_ORGANIZATION } from '../session/fixtures';
import { ownClockAnswer } from './fixtures';
import { readOwnClock } from './own-clock';

const binding = { userId: ANNA, organizationId: ORGANIZATION, generation: 1, signIn: 1 };
/** Reads the clock from a server that answers `body`. */
const read = (body: unknown) =>
  readOwnClock(async (_, { path }, schema) => {
    expect(path).toBe('/api/field-sync/v1/clock');
    const parsed = schema.safeParse(body);
    return parsed.success ? { kind: 'ok', value: parsed.data } : { kind: 'failed' };
  }, binding);
const FAILED: Answer<never> = { kind: 'failed' };

test('the shared clock rules run on the answer: the end of a break resumes its job', async () => {
  const answer = await read({ ...ownClockAnswer, clockInTime: '2026-12-23T06:30:00.000Z' });
  if (answer.kind !== 'ok') throw new Error('No clock.');
  const clock = answer.value;
  expect(clock).toMatchObject({
    isClockedIn: true,
    isOnBreak: true,
    legacyOpen: false,
    recoveryMeasuredFrom: ownClockAnswer.recoveryMeasuredFrom,
    breakStartTime: ownClockAnswer.statusStartedAt,
    activeJobId: null,
    fetchedAt: ownClockAnswer.confirmedAt,
  });
  const resumed = applyTransitionEcho(
    clock,
    clock.resumeActivity,
    { outcome: 'active', sessionId: clock.sessionId, segmentId: null, version: 5, recoveryReason: null },
    new Date('2026-12-23T11:15:00.000Z'),
  );
  expect([resumed.status, resumed.activeJobInfo?.title, resumed.breakMinutes]).toEqual([
    'working',
    ownClockAnswer.resumeJob.title,
    30,
  ]);
});

test('after a break from a job the person may no longer clock on, „Weiter“ names no job', async () => {
  const resumeActivity = { kind: 'work', allocationKind: 'unallocated', jobId: null };
  const answer = await read({ ...ownClockAnswer, resumeActivity, resumeJob: null });
  if (answer.kind !== 'ok') throw new Error('No clock.');
  const [resume] = deriveClockActions(answer.value);
  expect(resume).toMatchObject({ label: 'Weiter: Arbeit', selection: resumeActivity });
});

test('a field of a newer server loses nothing, and one that is missing or unknown fails the read', async () => {
  expect((await read({ ...ownClockAnswer, mood: 'gut' })).kind).toBe('ok');
  expect(await read({ ...ownClockAnswer, sessionVersion: undefined })).toEqual(FAILED);
  expect(await read({ ...ownClockAnswer, recoveryMeasuredFrom: undefined })).toEqual(FAILED);
  expect(await read({ ...ownClockAnswer, status: 'asleep' })).toEqual(FAILED);
});

test('another person’s or organization’s clock is never shown', async () => {
  expect(await read({ ...ownClockAnswer, userId: BEN })).toEqual(FAILED);
  expect(await read({ ...ownClockAnswer, organizationId: OTHER_ORGANIZATION })).toEqual(FAILED);
});
