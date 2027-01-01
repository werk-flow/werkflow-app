import { expect, test } from 'bun:test';
import { attemptForDraft } from './instruction-draft-attempt';

test('a draft retries each text it sent with its own key, ignoring outer whitespace', () => {
  const valve = attemptForDraft({ draftId: 'draft', content: ' Check valve\n' });
  expect(attemptForDraft({ ...valve.draft, content: 'Check valve' }).key).toBe(valve.key);

  const pump = attemptForDraft({ ...valve.draft, content: 'Check pump' });
  expect(pump.key).not.toBe(valve.key);
  expect(attemptForDraft(pump.draft).key).toBe(pump.key);
  expect(attemptForDraft({ ...pump.draft, content: 'Check valve' }).key).toBe(valve.key);

  const joined = attemptForDraft({ ...pump.draft, content: 'Check valve\nCheck pump' });
  expect([valve.key, pump.key]).not.toContain(joined.key);
  expect(attemptForDraft({ draftId: 'next', content: 'Check valve' }).key).not.toBe(valve.key);
});
