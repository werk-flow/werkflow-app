import { expect, test } from 'bun:test';
import { newNotice } from './notice-news';

test('a notice is read out once when it comes or changes on the open screen, and not when it leaves', () => {
  expect(newNotice(null, 'Gerade kein Netz', true)).toBe('Gerade kein Netz');
  expect(newNotice('Gerade kein Netz', 'Gerade kein Netz', true)).toBeNull();
  expect(newNotice('Ein Arbeitsnachweis …', 'Auftrag 2 …', true)).toBe('Auftrag 2 …');
  expect(newNotice('Gerade kein Netz', null, true)).toBeNull();
  // A screen below the open one, or in another tab, holds the same notice.
  expect(newNotice(null, 'Gerade kein Netz', false)).toBeNull();
});
