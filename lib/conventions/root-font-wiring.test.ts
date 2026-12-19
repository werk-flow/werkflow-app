// Rule test: the next/font variables sit on <html>, so the Tailwind font tokens resolve to our fonts.
// check:changed scans app/globals.css app/layout.tsx fonts/*
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

// Tailwind declares --font-sans: var(--font-text) on :root. With the variable
// classes on <body>, :root could not resolve it, and every page fell back to
// the platform's system-ui font (owner decision of 2026-10-25). The browser
// half of this rule is the computed-font check of every visual reference
// (tests/audit/support/visual-references.ts).
const root = resolve(import.meta.dir, '../..');
const layout = readFileSync(resolve(root, 'app/layout.tsx'), 'utf8');
const css = readFileSync(resolve(root, 'app/globals.css'), 'utf8');

test('the root layout puts every font variable on <html> and none on <body>', () => {
  const html = /<html\s[^>]*>/.exec(layout)?.[0] ?? '';
  const body = /<body\s[^>]*>/.exec(layout)?.[0] ?? '';
  for (const font of ['textFont', 'headingFont', 'figureFont']) expect(html).toContain(`${font}.variable`);
  expect(body).not.toContain('.variable');
});

test('the theme maps each role to its font, and each font has a stand-in of its own size', () => {
  expect(css).toContain('--font-sans: var(--font-text);');
  expect(css).toContain('--font-heading: var(--font-title);');
  expect(css).toContain('--font-figure: var(--font-number);');
  const named = [...layout.matchAll(/fallback: \['([^']+)'/g)].map(([, name]) => name);
  const declared = [...css.matchAll(/@font-face \{\s*font-family: '([^']+)'/g)].map(([, name]) => name);
  expect(named).toHaveLength(3);
  expect([...new Set(declared)]).toEqual(named);
  // Safari finds an installed font by its family or PostScript name, never by its full name.
  expect(css.match(/local\('Arial-BoldMT'\)/g)).toHaveLength(
    css.match(/local\('Arial Bold'\)/g)?.length ?? 0,
  );
});

test('a font never moves the page: each one is preloaded and optional', () => {
  const calls = layout.match(/localFont\(\{[\s\S]*?\}\)/g) ?? [];
  expect(calls).toHaveLength(3);
  for (const call of calls) {
    // `swap` redraws the page when the font arrives late.
    expect(call).toContain("display: 'optional'");
    // Next names a preloaded file apart from one that is not, so without the preload the same file
    // gets a second address, and an optional font that first loads mid-session is never shown.
    expect(call).not.toContain('preload');
  }
});

test('no text step shares its name with a colour: `text-<name>` would set both', () => {
  const names = (prefix: string): string[] =>
    [...css.matchAll(new RegExp(`--${prefix}-([a-z\\d-]+?)(?:--[a-z-]+)?:`, 'g'))].map(
      ([, name]) => name ?? '',
    );
  const colors = new Set(names('color'));
  expect(names('text')).toContain('action');
  expect(names('text').filter((name) => colors.has(name))).toEqual([]);
});

test('three families stay in two files, and every family ships its licence', () => {
  const files = readdirSync(resolve(root, 'fonts'));
  const fonts = files.filter((file) => file.endsWith('.woff2'));
  // A cold start loads two fonts (lib/testing/lab-count-references.json).
  expect(fonts.toSorted()).toEqual(['heading.woff2', 'text.woff2']);
  expect([...new Set(layout.match(/[\w-]+\.woff2/g))].toSorted()).toEqual(fonts.toSorted());
  // At most 54,840 B: the files' 52,464 B plus what the owner approved, +8 B for the heading font's hint
  // program and +2,368 B for the exact 700 (werk-flow/werkflow-planning#848, comments 7862876323 and
  // 7868615410). It moves only with an owner-approved font change.
  expect(fonts.reduce((sum, file) => sum + statSync(resolve(root, 'fonts', file)).size, 0)).toBeLessThan(
    54_841,
  );
  for (const family of ['BarlowCondensed', 'IBMPlexSans', 'Inter'])
    expect(readFileSync(resolve(root, `fonts/OFL-${family}.txt`), 'utf8')).toContain('SIL OPEN FONT LICENSE');
});
