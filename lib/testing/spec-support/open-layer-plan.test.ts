// check:changed scans tests/audit/support/dialog-openers/*
// check:changed scans tests/audit/support/open-layer.ts
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DESKTOP, measureOnKeyboardOpen, openingPlan } from '../../../tests/audit/support/open-layer-plan';

const PHONE = { width: 375, height: 812 };
const OPENERS = resolve(import.meta.dir, '../../../tests/audit/support/dialog-openers');

/**
 * The dialogs whose trigger only the desktop renders and that a phone user
 * does not need by design. A dialog joins only with the owner's decision; a
 * dialog a phone user needs gets an opener of its phone path instead.
 */
const DESKTOP_ONLY_DIALOGS = ['calendar.shortcuts', 'calendar.time-correction'];

/** The opener ids of an area module whose entry declares `opensOn: 'desktop'`. */
function desktopOnlyOpeners(source: string): string[] {
  const keys = [...source.matchAll(/^ {2}'([\w-]+\.[\w-]+)': /gm)];
  return keys
    .filter((key, index) =>
      source.slice(key.index, keys[index + 1]?.index ?? source.length).includes("opensOn: 'desktop'"),
    )
    .map((key) => key[1] ?? '');
}

test('a dialog opens at the audited width unless its opener declares a desktop-only trigger', () => {
  expect(openingPlan({}, 375)).toEqual({ openAt: PHONE, narrowTo: null });
  expect(openingPlan({ opensOn: 'desktop' }, 375)).toEqual({ openAt: DESKTOP, narrowTo: PHONE });
  // At the desktop width a desktop-only trigger needs no detour.
  expect(openingPlan({ opensOn: 'desktop' }, 1280)).toEqual({ openAt: DESKTOP, narrowTo: null });
  // A phone-only trigger opens at its own viewport.
  expect(openingPlan({ viewport: PHONE }, 1280)).toEqual({ openAt: PHONE, narrowTo: null });
});

test('only a fresh plain desktop dialog shares its keyboard opening with the measurement', () => {
  const plain = { opener: 'work.create-job-in-project' } as const;
  expect(measureOnKeyboardOpen(plain, {}, true)).toBe(true);
  expect(measureOnKeyboardOpen(plain, {}, false)).toBe(false);
  expect(measureOnKeyboardOpen({ ...plain, tabs: ['details'] }, {}, true)).toBe(false);
  expect(measureOnKeyboardOpen(plain, { viewport: PHONE }, true)).toBe(false);
  expect(measureOnKeyboardOpen(plain, { opensOn: 'desktop' }, true)).toBe(false);
  expect(measureOnKeyboardOpen(plain, { parents: () => [] }, true)).toBe(false);
  expect(measureOnKeyboardOpen(plain, { discardParent: async () => {} }, true)).toBe(false);
  expect(measureOnKeyboardOpen(plain, { prepareLayer: async () => {} }, true)).toBe(false);
  expect(measureOnKeyboardOpen({ opener: 'work.loading' }, { loading: true }, true)).toBe(false);
  for (const opener of [
    'commercial.payment',
    'commercial.reverse-payment',
    'customers.contact',
    'customers.site',
  ] as const)
    expect(measureOnKeyboardOpen({ opener }, {}, true)).toBe(false);
});

test('probe: a trigger off screen at its width fails, with no silent fallback to the desktop', () => {
  const source = readFileSync(resolve(import.meta.dir, '../../../tests/audit/support/open-layer.ts'), 'utf8');
  // The width of the plan and the narrowing after it, no third one.
  expect(source.match(/setViewportSize\(/g)).toHaveLength(2);
  expect(source).toContain('expect(trigger, offScreenTriggerMessage(plan.openAt.width)).toBeVisible()');
});

test('only the dialogs a phone user does not need open on the desktop at 375 px', () => {
  const sources = readdirSync(OPENERS).map((file) => readFileSync(resolve(OPENERS, file), 'utf8'));
  expect(sources.flatMap(desktopOnlyOpeners).sort()).toEqual(DESKTOP_ONLY_DIALOGS);
  expect(sources.join('\n')).not.toContain('phonePath');
});
