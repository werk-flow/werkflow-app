import { expect, test } from 'bun:test';
import { previousRelationKey } from './relation-attempt';

test('only an unchanged draft in the same dialog reuses its key', () => {
  const draft = { name: 'Delta', isPrimary: false };
  const sent = { key: crypto.randomUUID(), draft };
  expect(previousRelationKey(draft, undefined)).toBeUndefined();
  expect(previousRelationKey({ isPrimary: false, name: 'Delta' }, sent)).toBe(sent.key);
  expect(previousRelationKey({ ...draft, isPrimary: true }, sent)).toBeUndefined();
});
