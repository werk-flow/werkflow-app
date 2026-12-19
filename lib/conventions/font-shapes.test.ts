// Rule test: the text font draws the letter a and the digits as the signed-off renders do (#848, "No drift").
// check:changed scans fonts/*
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import fontkit from '@pdf-lib/fontkit';

// The owner signed off renders drawn in plain Inter: the double-storey a and Inter's own digits. A
// character variant (cv11, the single-storey a) or a stylistic set (ss01, the open 3, 4, 6 and 9) made the
// default in fonts/build.py draws other shapes in every line of text. A glyph's outline keeps its number of
// drawing commands across Inter's weights and optical sizes, while each alternate has its own, so the count
// names the shape.

/** The drawing commands of each glyph in the Inter of the signed-off renders (fontsource Inter, latin). */
const SIGNED_OFF: Readonly<Record<string, number>> = {
  a: 50,
  ä: 70,
  à: 55,
  á: 55,
  â: 60,
  ã: 70,
  å: 74,
  '0': 28,
  '1': 9,
  '2': 27,
  '3': 43,
  '4': 18,
  '5': 33,
  '6': 44,
  '7': 9,
  '8': 54,
  '9': 44,
};

test('text.woff2 draws the a and the digits in the shapes of the signed-off renders', () => {
  const font = fontkit.create(readFileSync(resolve(import.meta.dir, '../../fonts/text.woff2')));
  const drawn = Object.fromEntries(
    Object.keys(SIGNED_OFF).map((character) => [
      character,
      (font.layout(character, []).glyphs[0]?.path.toSVG() ?? '').match(/[A-Za-z]/g)?.length ?? 0,
    ]),
  );
  expect(drawn).toEqual(SIGNED_OFF);
});
