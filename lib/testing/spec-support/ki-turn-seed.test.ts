import { expect, test } from 'bun:test';
import { startedLieferscheinSeed } from '../../../tests/golden/support/db/ki';

test('a Lieferschein seed reuses only an answered turn and names every other non-starting verdict', () => {
  expect(startedLieferscheinSeed({ verdict: 'answered', run_id: null, answer_item_id: null })).toBe(false);
  expect(startedLieferscheinSeed({ verdict: 'started', run_id: 'run', answer_item_id: 'answer' })).toBe(true);
  for (const verdict of ['run_active', 'disabled', 'budget_exceeded', 'unavailable']) {
    expect(() => startedLieferscheinSeed({ verdict, run_id: null, answer_item_id: null })).toThrow(verdict);
  }
  expect(() =>
    startedLieferscheinSeed({ verdict: 'started', run_id: null, answer_item_id: 'answer' }),
  ).toThrow('started');
  expect(() => startedLieferscheinSeed({ verdict: 'started', run_id: 'run', answer_item_id: null })).toThrow(
    'started',
  );
});
