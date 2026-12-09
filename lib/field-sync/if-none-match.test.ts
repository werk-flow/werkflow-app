import { expect, test } from 'bun:test';
import { matchesIfNoneMatch } from './if-none-match';

test('If-None-Match uses weak comparison, complete quoted tags and the existing-representation wildcard', () => {
  for (const current of ['"v"', 'W/"v"']) {
    for (const value of ['"v"', 'W/"v"', '"other,tag", "v"', ' W/"v" , "other"', '*'])
      expect(matchesIfNoneMatch(value, current)).toBe(true);
    for (const value of [null, '', '"other"', 'v', 'w/"v"', '"v', '"other,v"', '*, "other"'])
      expect(matchesIfNoneMatch(value, current)).toBe(false);
  }
  expect(matchesIfNoneMatch('"other", W/"a,b"', '"a,b"')).toBe(true);
  expect(matchesIfNoneMatch('"a,b"', '"b"')).toBe(false);
  expect(matchesIfNoneMatch('"a\\", "v"', '"v"')).toBe(true);
});
