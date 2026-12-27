// Rule test: the subset fonts in fonts/ hold every character of our own German copy.
// check:changed scans fonts/* {app,components,lib,packages/copy}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { collectUiStringCatalog } from '@/lib/problem-reports/screenshot/extract-ui-strings';

// A character the subset lacks falls back to a system font inside a word: no
// error, only one letter in another face. fonts/build.py owns the set.
const root = resolve(import.meta.dir, '../..');

function charactersOf(file: string): Set<number> {
  return new Set(fontkit.create(readFileSync(resolve(root, 'fonts', file))).characterSet);
}

// What the app writes in the figure font beside a number: one word never mixes two fonts.
const FIGURE_WORDS = '+142:30 Std. 45 Min. · 4,5 h 08:00 Uhr jetzt Ganztägig ganztägig 1.234 % −';

const NAMES = 'Łukasz Yılmaz Şahin Ğ Škoda Dvořák Nguyễn Đặng Țăran Größe ẞ';

// A space, a joiner and a code point without a character draw nothing, so they need no glyph.
const DRAWN = /[^\p{White_Space}\p{C}]/gu;
const used = new Set([...collectUiStringCatalog(root), NAMES].join('').match(DRAWN));

for (const [file, undrawn] of [
  ['text.woff2', []],
  // IBM Plex Sans has no ✗; only a hint in running text uses it.
  ['heading.woff2', ['✗']],
] as const)
  test(`${file} holds every character of our copy and of our customers' names`, () => {
    const held = charactersOf(file);
    expect([...used].filter((character) => !held.has(character.codePointAt(0) ?? 0))).toEqual([...undrawn]);
  });

test('the figure font draws every character of the words beside a number', () => {
  const font = fontkit.create(readFileSync(resolve(root, 'fonts/heading.woff2')));
  const glyphs = (features: string[]) => font.layout(FIGURE_WORDS.replaceAll(' ', ''), features).glyphs;
  const plain = glyphs([]);
  const figures = glyphs(['ss20']);
  expect(figures.filter((glyph, index) => glyph.id === plain[index]?.id)).toEqual([]);
});
