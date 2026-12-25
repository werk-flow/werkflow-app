import { expect, test } from 'bun:test';
import { refusalReason, refusedWorkName } from './refusal-copy';

test('a kind or code this build does not know gets a neutral sentence, never its raw name', () => {
  expect(refusedWorkName('tour.report')).toBe('Eingabe vom Handy');
  expect(refusalReason('tour.report', 'office_changed')).toBe(
    refusalReason('document.register', 'office_changed'),
  );
  for (const code of ['new_code', 'constructor'])
    expect(refusalReason('time.transition', code)).toBe('WerkFlow konnte die Eingabe nicht übernehmen.');
});

test('a code that means something else for one kind gets that kind’s sentence', () => {
  expect(refusalReason('material.booking', 'version_conflict')).toContain('weniger Material');
  expect(refusalReason('time.transition', 'version_conflict')).toContain('Die Zeiterfassung war');
  expect(refusalReason('time.transition', 'closed_period')).toBe(
    refusalReason('time.correction_request', 'closed_period'),
  );
});
