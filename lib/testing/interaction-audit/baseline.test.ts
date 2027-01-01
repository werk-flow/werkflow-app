// Rule test: interaction exceptions cannot grow after their initial measurement.
import { expect, test } from 'bun:test';
import { growthProblems, SHRINK_ONLY_LISTS } from '../publication/shrink-only-lists';
import baseline from './baseline.json';

test('a planted interaction breach is rejected by the publication gate', () => {
  const list = SHRINK_ONLY_LISTS.find(
    (entry) => entry.file === 'lib/testing/interaction-audit/baseline.json',
  );
  if (!list) throw new Error('Interaction baseline must remain registered with the publication gate');
  const entries = new Map(Object.keys(baseline).map((key) => [key, null]));
  const grown = new Map(entries);
  grown.set('press|components/planted.tsx#action', null);
  expect(growthProblems(list, entries, grown)).toEqual([expect.stringContaining('planted')]);
  expect(growthProblems(list, entries, new Map())).toEqual([]);
});
