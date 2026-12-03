import { describe, expect, test } from 'bun:test';
import { findPersonalDataLike } from '../export-profile/personal-data';
import { ALLOW_LIST_ENTRIES } from './allow-list';
import { DENY_LIST_ENTRIES } from './deny-list';
import { isAllowedWord } from './redact';

const normalized = (entry: string) => entry.normalize('NFC').toLocaleLowerCase('de');
const collator = new Intl.Collator('de');

describe('structure probe word lists', () => {
  test.each([
    ['allow-list', ALLOW_LIST_ENTRIES],
    ['deny-list', DENY_LIST_ENTRIES],
  ])('the %s is sorted and has each word once', (_name, entries) => {
    expect([...entries].sort((first, second) => collator.compare(first, second))).toEqual([...entries]);
    expect(new Set(entries.map(normalized)).size).toBe(entries.length);
  });

  test('no allow-list entry is on the deny-list, with or without its full stop', () => {
    const denied = new Set(DENY_LIST_ENTRIES.map(normalized));
    const clashes = ALLOW_LIST_ENTRIES.filter(
      (entry) => denied.has(normalized(entry)) || denied.has(normalized(entry).replace(/\.$/, '')),
    );
    expect(clashes).toEqual([]);
  });

  test('no allow-list entry looks like personal data to the export self-check', () => {
    expect(ALLOW_LIST_ENTRIES.filter((entry) => findPersonalDataLike(entry).length > 0)).toEqual([]);
  });

  test('every allow-list entry is shown verbatim, every deny-list entry never', () => {
    expect(ALLOW_LIST_ENTRIES.filter((entry) => !isAllowedWord(entry))).toEqual([]);
    expect(DENY_LIST_ENTRIES.filter((entry) => isAllowedWord(entry))).toEqual([]);
  });

  test('the allow-list stays a reviewable size', () => {
    expect(ALLOW_LIST_ENTRIES.length).toBeGreaterThanOrEqual(800);
    expect(ALLOW_LIST_ENTRIES.length).toBeLessThanOrEqual(1500);
  });
});
