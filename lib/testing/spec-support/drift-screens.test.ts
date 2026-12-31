// Rule test: every company screen has one row in the drift guard's screen table, the unconverted list names only
// screens, the converted list holds each converted screen's files, and the Grundlagen reference holds every part
// whose size the registry fixes.
// check:changed scans app/globals.css components/ui/*.tsx components/shared/*.tsx tests/ui-contracts/foundation*.tsx
// check:changed scans app/(app)/**
// check:changed scans app/(support)/**
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'bun:test';
import convertedFiles from '../drift/converted-files.json' with { type: 'json' };
import { withoutInnerGroups } from '../../conventions/route-groups';
import { importLoadingSaxon } from '../../invoicing/fixtures/saxon-import';
import { SIZED_PARTS } from '../drift/grundlagen';
import { grundlagenGlyphs, registryProbeMarkup } from '../../../tests/audit/support/drift/registry-render';
import { CONVERTED_SCREENS, SCREEN_TABLE, UNCONVERTED_SCREENS, mockupOf } from '../drift/screen-table';
import { CONVERTED_FILES, CONVERTED_PAGES } from '../drift/converted';
import { CODE_LAYOUTS } from '../drift/layouts';
import { CONVERTED_FILES as LINTED_FILES } from '../../../eslint-rules/ui-rules.mjs';

const { COMPANY_SCREENS } = await importLoadingSaxon(
  () => import('../../../tests/audit/support/company/screens'),
);

/** The route a page file under app/(app) or app/(support) draws. */
const routeOf = (file: string): string =>
  withoutInnerGroups(dirname(file).replace(/^app\/\((?:app|support)\)/, ''));

const ids = COMPANY_SCREENS.map(({ id }) => id);

test('the screen table holds each company screen once, and nothing else', () => {
  expect(Object.keys(SCREEN_TABLE).toSorted()).toEqual(ids.toSorted());
});

test('a screen without a mockup of its own takes its pattern’s', () => {
  expect(mockupOf({ pattern: 'list-page' })).toBe('auftraege');
  expect(mockupOf({ pattern: 'record-page' })).toBe('auftrag');
  expect(mockupOf({ pattern: 'form' })).toBe('formular');
  expect(mockupOf({ pattern: 'dialog' })).toBe('formular');
  expect(mockupOf({ pattern: 'chat-page' })).toBe('ki-chat');
  expect(mockupOf({ pattern: 'chat-panel' })).toBe('ki-start');
  expect(mockupOf({ pattern: 'list-page', mockup: 'kalender' })).toBe('kalender');
});

test('the unconverted list names company screens only', () => {
  expect([...UNCONVERTED_SCREENS].filter((id) => !ids.includes(id))).toEqual([]);
});

test('rule 1 holds each converted screen, by files that exist, its page file among them', () => {
  const repositoryRoot = join(import.meta.dir, '../../..');
  const listed = CONVERTED_FILES;
  expect(Object.keys(listed).toSorted()).toEqual(CONVERTED_SCREENS.toSorted());
  expect(
    Object.values(listed)
      .flat()
      .filter((file) => !existsSync(join(repositoryRoot, file))),
  ).toEqual([]);
  const pageless = COMPANY_SCREENS.filter(
    ({ id, route, dialog }) =>
      id in listed &&
      !dialog &&
      !listed[id]?.some((file) => file.endsWith('/page.tsx') && routeOf(file) === route),
  ).map(({ id }) => id);
  expect(pageless).toEqual([]);
  expect([...LINTED_FILES].toSorted()).toEqual([...new Set(Object.values(listed).flat())].toSorted());
});

test('each converted screen stands in one place, and a page file bears its first screen’s id', () => {
  const paged = CONVERTED_PAGES.flatMap(({ screens }) => screens);
  expect(paged.filter((id, index) => paged.indexOf(id) !== index)).toEqual([]);
  expect(paged.filter((id) => id in convertedFiles || id in CODE_LAYOUTS)).toEqual([]);
  // The name keeps two pull requests that convert different screens on different files.
  expect(CONVERTED_PAGES.filter(({ file, screens }) => file !== `${screens[0]}.json`)).toEqual([]);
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
      'lucide-list-checks',
      'lucide-circle-dashed',
    ]),
  );
});
