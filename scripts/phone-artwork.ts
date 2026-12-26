// Run from the repository root with bun scripts/phone-artwork.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getSharp } from 'next/experimental/image-optimizer-transform';
import type { AppVariant } from '../apps/mobile/src/variant';

const sharp = getSharp(undefined, undefined);
const root = join(import.meta.dir, '..');
const launch = 'apps/mobile/assets/launch';
const mark = readFileSync(join(root, 'public/logo-icon-light.svg'), 'utf8');
const darkMark = readFileSync(join(root, 'public/logo-icon-dark.svg'), 'utf8');
const tokens = readFileSync(join(root, 'packages/design-tokens/tokens.css'), 'utf8');

function background(theme: 'light' | 'dark') {
  const block = tokens.split(`@variant ${theme}`)[1]?.split('}')[0];
  const value = block?.match(/--color-background:\s*(#[\da-f]{6});/i)?.[1];
  if (!value) throw new Error(`Missing ${theme} background in design-tokens.`);
  return value;
}

const light = background('light');
const dark = background('dark');

// One, two or three dots distinguish the test builds even when Android tints the whole silhouette.
const dots = { production: 0, staging: 1, development: 2, test: 3 } satisfies Record<AppVariant, number>;

const [fill, hammer] = new Set(mark.match(/(?<=fill:)#[\da-f]{6}/gi));
if (!fill || !hammer) throw new Error('Missing web mark colours for the dots and hammer.');
// The web SVGs are identical. Use the mark's lighter purple on navy until the web supplies a distinct mark.
const darkSplash = darkMark === mark ? darkMark.replaceAll(hammer, fill) : darkMark;

function icon(size: 432 | 512 | 1024, count: number) {
  const height = count ? 48 : 54;
  const logo = mark.replace('<svg ', `<svg x="27" y="${count ? 24 : 27}" width="54" height="${height}" `);
  const badges = Array.from(
    { length: count },
    (_, index) => `<circle cx="${54 + (index - (count - 1) / 2) * 11}" cy="80" r="4" fill="${fill}"/>`,
  );
  // Android masks a 108 dp layer. Every painted pixel stays in the central 66 dp circle.
  const extent = size === 432 ? '0 0 108 108' : '14 14 80 80';
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${extent}">${logo}${badges.join('')}</svg>`,
    ),
  );
}

function splash(svg: string) {
  return sharp(Buffer.from(svg), { density: 144 })
    .resize(512, 512, { fit: 'contain', background: 'transparent' })
    .png()
    .toBuffer();
}

/** The writer and the drift test render the same files in memory. */
export async function renderPhoneArtwork() {
  const files = new Map<string, Buffer>();
  files.set(`${launch}/backgrounds.json`, Buffer.from(`{ "light": "${light}", "dark": "${dark}" }\n`));
  for (const [variant, count] of Object.entries(dots)) {
    const path = `${launch}/${variant}`;
    files.set(`${path}.png`, await icon(1024, count).flatten({ background: light }).png().toBuffer());
    const foreground = await icon(432, count).png().toBuffer();
    files.set(`${path}-foreground.png`, foreground);
    files.set(`${path}-monochrome.png`, await sharp(foreground).linear(0, 255).png().toBuffer());
  }
  files.set(`${launch}/splash.png`, await splash(mark));
  files.set(`${launch}/splash-dark.png`, await splash(darkSplash));
  files.set(
    'apps/mobile/assets/google-play/icon.png',
    await icon(512, 0).flatten({ background: light }).png().toBuffer(),
  );
  const wordmark = await sharp(join(root, 'public/logo-text-light.svg')).resize(720).png().toBuffer();
  const graphic = sharp({ create: { width: 1024, height: 500, channels: 3, background: light } });
  files.set(
    'apps/mobile/assets/google-play/feature.png',
    await graphic
      .composite([{ input: wordmark }])
      .removeAlpha()
      .png()
      .toBuffer(),
  );
  return files;
}

if (import.meta.main) {
  for (const [file, bytes] of await renderPhoneArtwork()) await Bun.write(join(root, file), bytes);
}
