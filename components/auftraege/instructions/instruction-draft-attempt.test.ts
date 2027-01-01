import { expect, test } from 'bun:test';
import { retryKeyForDraft } from './instruction-draft-attempt';

test('only the unchanged draft retries its own save, ignoring outer whitespace', () => {
  const draft = {
    draftId: 'restored',
    content: ' Check valve\n',
    attempt: { key: 'first', sentText: 'Check valve' },
  };
  expect(retryKeyForDraft(draft)).toBe('first');
  expect(retryKeyForDraft({ ...draft, content: 'Check pipe' })).toBeUndefined();
  expect(retryKeyForDraft({ ...draft, content: 'Check valve\nCheck pipe' })).toBeUndefined();
  expect(retryKeyForDraft({ draftId: 'next', content: draft.content })).toBeUndefined();
});
