import { expect, test } from 'bun:test';
import { refusedWorkReason, refusedWorkName } from './refusal-copy';

test('a kind or code this build does not know gets a neutral sentence, never its raw name', () => {
  expect(refusedWorkName('tour.report')).toBe('Eingabe vom Handy');
  expect(refusedWorkReason('tour.report', 'office_changed')).toBe(
    refusedWorkReason('document.register', 'office_changed'),
  );
  for (const code of ['new_code', 'constructor'])
    expect(refusedWorkReason('time.transition', code)).toBe('WerkFlow konnte die Eingabe nicht übernehmen.');
});

test('a code that means something else for one kind gets that kind’s sentence', () => {
  expect(refusedWorkReason('material.booking', 'version_conflict')).toContain('weniger Material');
  expect(refusedWorkReason('time.transition', 'version_conflict')).toContain('Die Zeiterfassung war');
  expect(refusedWorkReason('time.transition', 'closed_period')).toBe(
    refusedWorkReason('time.correction_request', 'closed_period'),
  );
});
