// Rule test: every company screen has one row in the drift guard's screen table, the unconverted list names only
// screens, and the Grundlagen reference holds every part whose size the registry fixes.
// check:changed scans app/globals.css components/ui/*.tsx components/shared/*.tsx tests/ui-contracts/foundation*.tsx
import { expect, test } from 'bun:test';
import { COMPANY_SCREENS } from '../../../tests/audit/support/company/screens';
import { SIZED_PARTS } from '../drift/grundlagen';
import { grundlagenGlyphs, registryProbeMarkup } from '../../../tests/audit/support/drift/registry-render';
import { SCREEN_TABLE, UNCONVERTED_SCREENS, mockupOf } from '../drift/screen-table';

const ids = COMPANY_SCREENS.map(({ id }) => id);

test('the screen table holds each company screen once, and nothing else', () => {
  expect(Object.keys(SCREEN_TABLE).toSorted()).toEqual(ids.toSorted());
});

test('a screen without a mockup of its own takes its pattern’s', () => {
  expect(mockupOf({ pattern: 'list-page' })).toBe('auftraege');
  expect(mockupOf({ pattern: 'record-page' })).toBe('auftrag');
  expect(mockupOf({ pattern: 'form' })).toBe('formular');
  expect(mockupOf({ pattern: 'chat-page' })).toBe('ki-chat');
  expect(mockupOf({ pattern: 'chat-panel' })).toBe('ki-start');
  expect(mockupOf({ pattern: 'list-page', mockup: 'kalender' })).toBe('kalender');
});

test('the unconverted list names company screens only', () => {
  expect([...UNCONVERTED_SCREENS].filter((id) => !ids.includes(id))).toEqual([]);
});

test('the Grundlagen reference renders each sized part, plain and in the field-worker density', () => {
  const markup = registryProbeMarkup();
  const missing = Object.keys(SIZED_PARTS).filter((slot) => markup.split(`data-slot="${slot}"`).length < 3);
  expect(missing).toEqual([]);
  expect(markup).toContain('data-field-worker');
  expect(markup).toContain('max-md:rounded-full');
});

test('the Grundlagen reference names the icons Grundlagen shows', () => {
  expect(grundlagenGlyphs()).toEqual(
    expect.arrayContaining([
      'lucide-wrench',
      'lucide-paperclip',
      'lucide-camera',
      'lucide-list-todo',
      'lucide-circle-dashed',
    ]),
  );
});
