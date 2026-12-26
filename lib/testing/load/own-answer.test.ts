// Rule test: an answer counts only when it is the one this person must get, whatever its status says.
import { expect, test } from 'bun:test';

import {
  answerFacts,
  expectedClock,
  judgedWithoutText,
  NO_FACTS as nothing,
  officeView,
  ownFailure,
  wrongAnswer,
} from './own-answer';

const id = (letter: string): string => `${letter.repeat(8)}-0000-4000-8000-${letter.repeat(12)}`;
const ann = {
  userId: id('a'),
  recordId: id('b'),
  jobIds: [id('1'), id('2')],
  jobNumbers: ['AUF-1', 'AUF-2'],
};
const ben = {
  userId: id('c'),
  recordId: id('d'),
  jobIds: [id('3'), id('4')],
  jobNumbers: ['AUF-3', 'AUF-4'],
};
const app = (shape: string, path: string, step: 'open' | 'clock-in' | 'job' = 'open') => ({
  shape: `GET ${shape}`,
  path,
  step,
  action: false,
  clockedIn: expectedClock(step, null, step === 'open' ? 'before' : 'after'),
});

test('Heute holds exactly the own visits of today', () => {
  const request = app('/api/field-sync/v1/today', '/api/field-sync/v1/today');
  const today = (userId: string, jobs: string[]): string =>
    JSON.stringify({ userId, assignments: jobs.map((jobId) => ({ jobId })) });
  expect(wrongAnswer(request, today(ben.userId, ben.jobIds), ben, nothing)).toBeNull();
  expect(wrongAnswer(request, today(ann.userId, ann.jobIds), ben, nothing)).toContain("person's");
  expect(wrongAnswer(request, today(ben.userId, []), ben, nothing)).toContain('visits');
  expect(wrongAnswer(request, today(ben.userId, [...ben.jobIds, id('1')]), ben, nothing)).toContain('visits');
});

test('the job page holds the own job', () => {
  const request = app('/auftraege/:number', '/auftraege/AUF-3?_rsc=a', 'job');
  expect(wrongAnswer(request, `"jobId":"${id('3')}"`, ben, nothing)).toBeNull();
  expect(wrongAnswer(request, 'E{"digest":"NEXT_REDIRECT;replace;/auftraege"}', ben, nothing)).toContain(
    'own job',
  );
});

test('a clock-in names its success, and the clock state follows it', () => {
  const action = {
    shape: 'POST /dashboard',
    path: '/dashboard',
    step: 'clock-in' as const,
    action: true,
    clockedIn: true,
  };
  expect(wrongAnswer(action, '1:{"success":true,"outcome":"active"}', ben, nothing)).toBeNull();
  expect(wrongAnswer(action, '1:{"success":false,"error":"period_closed"}', ben, nothing)).toContain(
    'success',
  );

  const path = `/api/time-tracking-state?organizationId=${id('e')}&kind=clock`;
  const state = (isClockedIn: boolean): string =>
    JSON.stringify({ success: true, state: { isClockedIn, sessionId: isClockedIn ? id('f') : null } });
  for (const [step, clockedIn] of [
    ['open', false],
    ['clock-in', true],
  ] as const) {
    const request = app('/api/time-tracking-state?kind=clock', path, step);
    expect(wrongAnswer(request, state(clockedIn), ben, nothing)).toBeNull();
    expect(wrongAnswer(request, state(!clockedIn), ben, nothing)).toContain('clock state');
  }
});

test('a clock state sent before the clock-in answered may say either, and must agree with itself', () => {
  expect(expectedClock('open', null, 'before')).toBe(false);
  expect(expectedClock('open', false, 'during')).toBeNull();
  expect(expectedClock('open', false, 'after')).toBe(true);
  expect(expectedClock('job', true, 'after')).toBe(true);
  expect(expectedClock('clock-in', true, 'after')).toBe(true);
  expect(expectedClock('clock-in', false, 'after')).toBeNull();
  expect(expectedClock('clock-in', true, 'during')).toBeNull();
  expect(expectedClock('job', true, 'during')).toBeNull();

  const path = '/api/time-tracking-state?kind=clock';
  const request = { ...app(path, path, 'clock-in'), clockedIn: null };
  const state = (isClockedIn: boolean, sessionId: string | null): string =>
    JSON.stringify({ success: true, state: { isClockedIn, sessionId } });
  expect(answerFacts(state(false, null), ann).clockedIn).toBe(false);
  expect(wrongAnswer(request, state(false, null), ben, nothing)).toBeNull();
  expect(wrongAnswer(request, state(true, id('f')), ben, nothing)).toBeNull();
  expect(wrongAnswer(request, state(true, null), ben, nothing)).toContain('clock state');
});

test("a failure the app names itself is the load's, not the replay's", () => {
  expect(ownFailure('{"success":false,"error":"load_failed"}')).toBe('load_failed');
  expect(ownFailure('{"success":false,"error":"not_authorized"}')).toBeNull();
  expect(ownFailure('5:E{"digest":"1234567"}')).toContain('error of its own');
  expect(ownFailure('self.__next_f.push([1,"5:E{\\"digest\\":\\"1234567\\"}"])')).toContain(
    'error of its own',
  );
  expect(ownFailure('5:E{"digest":"NEXT_REDIRECT;replace;/login"}')).toBeNull();
  expect(ownFailure('{"success":true}')).toBeNull();
});

test('every other read names its success', () => {
  const request = app('/api/attention-counts', '/api/attention-counts');
  expect(wrongAnswer(request, '{"success":true}', ben, nothing)).toBeNull();
  expect(wrongAnswer(request, '{"success":false,"error":"load_failed"}', ben, nothing)).toContain('success');
});

test("what the browser's answer held of the person, the replay's holds of the other", () => {
  const request = app('/dashboard', '/dashboard');
  const facts = answerFacts(`${ann.userId} AUF-2 AUF-10`, ann);
  expect(facts).toEqual({
    own: [
      { key: 'userId', index: 0 },
      { key: 'jobNumbers', index: 1 },
    ],
    leaves: false,
    clockedIn: null,
  });
  expect(wrongAnswer(request, `${ben.userId} AUF-4`, ben, facts)).toBeNull();
  expect(wrongAnswer(request, `${ben.userId} AUF-40`, ben, facts)).toContain('jobNumbers');
  expect(wrongAnswer(request, `${ben.userId} AUF-4 NEXT_REDIRECT`, ben, facts)).toContain('elsewhere');
});

test('an answer the browser kept nothing of is asked again, judged by its contract, or refused', () => {
  const judged = (method: string, path: string, action = false, step: 'open' | 'clock-in' = 'open') =>
    judgedWithoutText({ method, path, action, step });
  expect(judged('GET', '/auftraege?_rsc=1')).toBe('ask again');
  expect(judged('GET', '/api/time-tracking-state?kind=clock')).toBe('contract');
  expect(judged('POST', '/dashboard', true, 'clock-in')).toBe('contract');
  expect(judged('POST', '/dashboard', true)).toBe('nothing');
  expect(judged('POST', '/api/anything')).toBe('nothing');
});

test('the office calendar shows who works and what is planned', () => {
  const body = JSON.stringify({
    success: true,
    entries: [
      { userId: ann.userId, isRunning: true },
      { userId: ann.userId, isRunning: true },
      { userId: ben.userId },
    ],
    jobs: [{ jobId: id('1') }, { jobId: null }, { jobId: id('3') }],
  });
  expect(officeView(body, [ann.userId, ben.userId], [id('1'), id('2'), id('3')])).toEqual({
    running: 1,
    jobs: 2,
  });
  expect(officeView('{"success":false}', [ann.userId], [id('1')])).toEqual({ running: 0, jobs: 0 });
});
