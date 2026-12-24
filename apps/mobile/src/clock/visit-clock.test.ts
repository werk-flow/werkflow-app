import { expect, test } from 'bun:test';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import { CLOCKED_OUT, WORKING } from '@werkflow/domain/fixtures/clock-state';
import { app } from '../outbox/fixtures';
import { settled } from '../session/fixtures';
import { visitClockStep } from './visit-clock';

const JOB = '5f0c4a51-7a34-4c5b-9d0e-3a1f6a5b9c01';
const work = createActivitySelection('work', JOB);
const onJob = { ...WORKING, activeJobId: JOB, currentActivity: work };

test('the step starts, brings the time over or ends it, by what runs on this job', () => {
  expect(visitClockStep(JOB, CLOCKED_OUT)).toEqual({ kind: 'start', selection: work });
  expect(visitClockStep(JOB, WORKING)).toEqual({ kind: 'switch', selection: work });
  expect(visitClockStep(JOB, onJob)).toEqual({ kind: 'end', selection: null });
  // A break runs on no job, so the step goes back to work on it.
  const paused = { ...onJob, activeJobId: null, currentActivity: createActivitySelection('break') };
  expect(visitClockStep(JOB, { ...paused, isOnBreak: true })?.kind).toBe('switch');
});

test('a session only the web can settle has no step', () => {
  expect(visitClockStep(JOB, { ...onJob, legacyOpen: true })).toBeNull();
  expect(visitClockStep(JOB, { ...onJob, recoveryReason: 'long_session' })).toBeNull();
});

test('without signal each tap is on the phone, and the step is the next one', async () => {
  const running = app();
  await running.signIn('anna');
  await settled();
  running.server.reply = () => 'cut';
  const step = () => {
    const { state } = running.clock.state().shown;
    return state && visitClockStep(JOB, state);
  };
  const kinds: (string | undefined)[] = [step()?.kind];
  for (let tap = 0; tap < 3; tap += 1) {
    expect(await running.clock.act(step()?.selection ?? null)).toBe(true);
    kinds.push(step()?.kind);
  }
  expect(kinds).toEqual(['switch', 'end', 'start', 'end']);
});
