// check:changed scans apps/mobile/assets/launch/* public/logo-icon-light.svg public/logo-icon-dark.svg public/logo-text-light.svg packages/design-tokens/tokens.css apps/mobile/assets/google-play/*
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getSharp } from 'next/experimental/image-optimizer-transform';
import { renderPhoneArtwork } from '../../scripts/phone-artwork';

const sharp = getSharp(undefined, undefined);
const launch = 'apps/mobile/assets/launch';
const read = (file: string) => readFileSync(join(import.meta.dir, '../..', file));

test('the committed phone and Play artwork matches the web logo and theme tokens', async () => {
  for (const [file, bytes] of await renderPhoneArtwork())
    expect(read(file).equals(bytes), `Regenerate ${file} with bun scripts/phone-artwork.ts`).toBe(true);
});

async function picture(file: string, width: number, height: number, hasAlpha: boolean) {
  const image = sharp(read(file));
  expect(await image.metadata(), file).toMatchObject({ format: 'png', width, height, hasAlpha });
  expect((await image.stats()).isOpaque, file).toBe(!hasAlpha);
  return image;
}

test('Play artwork is opaque and has the store dimensions', async () => {
  await picture('apps/mobile/assets/google-play/icon.png', 512, 512, false);
  await picture('apps/mobile/assets/google-play/feature.png', 1024, 500, false);
});

test('light and dark splash marks differ and let the system background through', async () => {
  const light = await picture(`${launch}/splash.png`, 512, 512, true);
  const dark = await picture(`${launch}/splash-dark.png`, 512, 512, true);
  expect((await dark.raw().toBuffer()).equals(await light.raw().toBuffer())).toBe(false);
});

test('each opaque iPhone icon and each Android silhouette is distinct even without colour', async () => {
  const iphones = new Set<string>();
  const masks = new Set<string>();
  for (const variant of ['production', 'development', 'staging', 'test']) {
    const path = `${launch}/${variant}`;
    const iphone = await picture(`${path}.png`, 1024, 1024, false);
    const grey = await iphone.resize(48).greyscale().raw().toBuffer();
    iphones.add(grey.toString('base64'));
    const foreground = await picture(`${path}-foreground.png`, 432, 432, true);
    const mono = await picture(`${path}-monochrome.png`, 432, 432, true);
    expect(
      (await mono.stats()).channels.slice(0, 3).map((channel) => channel.min),
      variant,
    ).toEqual([255, 255, 255]);
    const alpha = await foreground.extractChannel('alpha').raw().toBuffer();
    expect((await mono.extractChannel('alpha').raw().toBuffer()).equals(alpha), variant).toBe(true);
    expect(alpha.includes(255), variant).toBe(true);
    // At 4x density the safe circle has a radius of 132 px.
    const outside = alpha.findIndex(
      (value, i) => value > 0 && Math.hypot((i % 432) - 215.5, Math.floor(i / 432) - 215.5) > 132,
    );
    expect(outside, variant).toBe(-1);
    masks.add(alpha.toString('base64'));
  }
  expect(iphones.size).toBe(4);
  expect(masks.size).toBe(4);
});
