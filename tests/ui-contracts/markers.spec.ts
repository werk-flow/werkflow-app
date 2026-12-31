import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { startWebkit } from '@/lib/testing/runner/visual-browser';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';

// Nothing cuts a marker or a sign, read from pixels. WebKit cuts an svg to its rounded content box and
// Chromium does not, so an iPhone once showed cut signs that every Chromium check passed.

/** Device pixels per CSS pixel: enough to see a cut of half a pixel. */
const SCALE = 2;
const DISC = '[data-slot="marker-disc"]';
const SIGN = `${DISC}, [data-slot="kind-icon"], [data-slot="marker"].glyph`;

/** Takes away everything that could cut a glyph or its disc, except the disc's own circle. */
const WITHOUT_CUTS = `
  main section, main section *, main section *::before { clip-path: none !important; contain: none !important; overflow: visible !important; }
  ${DISC} *, ${DISC}::before { border-radius: 0 !important; }`;

/** One sign as the browser paints it, with 1 CSS px of ground around it. */
type Picture = { name: string; width: number; height: number; rgba: Buffer };

/** Every sign of a block in one screenshot, cut out one by one. The block stands in the first screen. */
async function pictures(page: Page, block: Locator, selector: string): Promise<Picture[]> {
  const boxes = await block.evaluate((element, signs) => {
    element.scrollIntoView({ block: 'start' });
    return [...element.querySelectorAll<HTMLElement>(signs)].map((sign) => {
      // On whole pixels, so two pictures of one sign differ only where something is cut.
      if (sign.style.position !== 'relative') {
        const place = sign.getBoundingClientRect();
        sign.style.position = 'relative';
        sign.style.left = `${Math.round(place.x) - place.x}px`;
        sign.style.top = `${Math.round(place.y) - place.y}px`;
      }
      const { x, y, width, height } = sign.getBoundingClientRect();
      const glyph = /glyph-[\w-]+/.exec(sign.className)?.[0] ?? '';
      return {
        name: `${glyph} „${sign.textContent || sign.parentElement?.textContent}“`,
        x,
        y,
        width,
        height,
      };
    });
  }, selector);
  expect(boxes.length).toBeGreaterThan(0);
  const png = await page.screenshot({ animations: 'disabled', scale: 'device' });
  const cut = await page.evaluate(
    async ({ source, signs, scale }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      return signs.map(({ name, x, y, ...box }) => {
        const width = Math.round((box.width + 2) * scale);
        const height = Math.round((box.height + 2) * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('No canvas.');
        context.drawImage(image, -Math.round((x - 1) * scale), -Math.round((y - 1) * scale));
        const { data } = context.getImageData(0, 0, width, height);
        // A sign below the screen has no picture.
        if (data.some((channel, index) => index % 4 === 3 && channel !== 255))
          throw new Error(`${name} does not stand in the first screen.`);
        let bytes = '';
        for (const channel of data) bytes += String.fromCharCode(channel);
        return { name, width, height, bytes: btoa(bytes) };
      });
    },
    { source: `data:image/png;base64,${png.toString('base64')}`, signs: boxes, scale: SCALE },
  );
  return cut.map(({ bytes, ...sign }) => ({ ...sign, rgba: Buffer.from(bytes, 'base64') }));
}

/** How far two pixels are apart, in the colour channel that differs most. */
const apart = (a: Buffer, b: Buffer): number =>
  Math.max(...[0, 1, 2].map((channel) => Math.abs((a[channel] ?? 0) - (b[channel] ?? 0))));

/** Reads a pixel at `x`/`y` CSS px from the sign's centre. */
const pixel = ({ width, height, rgba }: Picture, x: number, y: number): Buffer => {
  const column = Math.floor(width / 2 + x * SCALE);
  const row = Math.floor(height / 2 + y * SCALE);
  return rgba.subarray((row * width + column) * 4, (row * width + column + 1) * 4);
};

/** What is wrong with the disc: its edge is whole and in one colour, and a glyph stands inside it. */
function discFaults(disc: Picture): string[] {
  const faults: string[] = [];
  const ground = pixel(disc, 11.5, 11.5);
  const wash = pixel(disc, 10.4, 0);
  if (apart(wash, ground) < 4) faults.push('no disc');
  // A circle just inside the edge and one just outside it.
  for (let degree = 0; degree < 360; degree += 3) {
    const [x, y] = [Math.cos((degree * Math.PI) / 180), Math.sin((degree * Math.PI) / 180)];
    if (apart(pixel(disc, x * 10.4, y * 10.4), wash) > 3) faults.push(`edge cut or crossed at ${degree}°`);
    if (apart(pixel(disc, x * 11.6, y * 11.6), ground) > 3) faults.push(`painted outside at ${degree}°`);
  }
  let ink = 0;
  for (let y = -7; y < 7; y += 1 / SCALE)
    for (let x = -7; x < 7; x += 1 / SCALE) if (apart(pixel(disc, x, y), wash) > 60) ink += 1;
  if (ink < 15) faults.push('no glyph');
  return faults;
}

/**
 * How many pixels of a glyph are gone from a picture. A glyph on a fraction of a pixel comes out up to 60
 * apart at its edges, a stroke that is gone over 130.
 */
function lostPixels(a: Picture, b: Picture): number {
  expect([b.width, b.height]).toEqual([a.width, a.height]);
  let changed = 0;
  for (let index = 0; index < a.rgba.length; index += 4)
    if (apart(a.rgba.subarray(index, index + 4), b.rgba.subarray(index, index + 4)) > 95) changed += 1;
  return changed;
}

/** Every sign of a block that is cut, or whose disc is not whole. */
async function cutSigns(page: Page, block: Locator, selector: string): Promise<string[]> {
  const shown = await pictures(page, block, selector);
  const style = await page.addStyleTag({ content: WITHOUT_CUTS });
  const whole = await pictures(page, block, selector);
  await style.evaluate((element) => element.parentNode?.removeChild(element));
  return shown.flatMap((sign, index) => {
    const uncut = whole[index];
    const cut = uncut ? lostPixels(sign, uncut) : 0;
    const faults = [
      ...(cut ? [`${cut} pixels cut away`] : []),
      ...(sign.width === 24 * SCALE ? discFaults(sign) : []),
    ];
    return faults.length ? [`${sign.name}: ${faults.slice(0, 4).join(', ')}`] : [];
  });
}

const markers = (page: Page): Locator =>
  page.getByRole('region', { name: 'Marker, Art-Symbole und Live-Punkt' });

/**
 * Each engine's tests, with that engine as their `browser`. WebKit's start and first page took 11 s on a
 * loaded machine, of the 15 s a test or hook has. Playwright starts `browser` outside that time, and
 * startWebkit bounds the start.
 */
const ENGINES = {
  chromium: base,
  webkit: base.extend({
    browser: async ({}, provide) => {
      const endpoint = process.env.WERKFLOW_UI_CONTRACT_WEBKIT;
      if (!endpoint)
        throw new Error('WebKit runs in the pinned image: name markers.spec.ts to run.ts in full.');
      const browser = await startWebkit(endpoint);
      await provide(browser);
      await browser.close();
    },
  }),
};

for (const [engine, test] of Object.entries(ENGINES)) {
  test.describe(`signs in ${engine}`, () => {
    let page: Page;
    test.beforeAll(async ({ browser }) => {
      page = await browser.newPage({
        deviceScaleFactor: SCALE,
        viewport: { width: 1100, height: 1000 },
      });
      await openContractFixture(page, 'foundation', {
        entry: 'marker-page',
        stylesheet: true,
        heading: 'Grundlagen',
      });
    });
    test.afterAll(() => page.close());

    // Each engine reads the served bundle in its own way (loadContractBundle); a wrong charset turns
    // every umlaut into two stray characters.
    test('the page keeps the German text of the bundle', async () => {
      await expect(page.getByRole('main').getByText('Ändert sich ein Baustein')).toBeVisible();
      expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/[ÃÂ]/);
    });

    test('a marker has one size and no line grows with it', async () => {
      const sizes = await markers(page)
        .locator(DISC)
        .evaluateAll((discs) => [
          ...new Set(
            discs.map((disc) => {
              const { width, height } = disc.getBoundingClientRect();
              const glyph = getComputedStyle(disc, '::before');
              return `disc ${width}x${height}, glyph ${glyph.width} ${glyph.height}`;
            }),
          ),
        ]);
      expect(sizes).toEqual(['disc 22x22, glyph 14px 14px']);
      const lines = await markers(page)
        .locator('[data-slot="marker"]')
        .evaluateAll((markers) =>
          markers.flatMap((marker) => {
            const { height } = marker.getBoundingClientRect();
            const words = document.createRange();
            words.selectNodeContents(marker);
            const lines = new Set(
              Array.from(words.getClientRects())
                .filter(({ width, height }) => width > 0 && height < 20)
                .map(({ y }) => Math.round(y)),
            ).size;
            const line = Number.parseFloat(getComputedStyle(marker).lineHeight);
            const room = Math.max(20, lines * line);
            return height < room + 0.1 ? [] : [`${marker.textContent}: ${height} px in ${room} px`];
          }),
        );
      expect(lines).toEqual([]);
    });

    test('a sign stands in the middle of the first line of words that wrap, in both sizes', async () => {
      const wrapped = await markers(page)
        .locator('[data-wrapped-markers] [data-slot="marker"]')
        .evaluateAll((all) =>
          all.map((marker) => {
            const box = marker.getBoundingClientRect();
            const text = document.createRange();
            const node = document.createTreeWalker(marker, NodeFilter.SHOW_TEXT).nextNode();
            if (!node) throw new Error('A marker without words.');
            text.selectNodeContents(node);
            const lines = Array.from(text.getClientRects());
            const first = lines[0];
            if (!first) throw new Error('Words without a line.');
            const sign = marker.querySelector('svg, [data-slot="marker-disc"]')?.getBoundingClientRect();
            const glyph = getComputedStyle(marker, '::before');
            const middle = sign
              ? sign.y + sign.height / 2
              : box.y + Number.parseFloat(glyph.marginTop) + Number.parseFloat(glyph.height) / 2;
            return {
              // A font's line box can be an odd number of pixels high.
              centred: Math.abs(middle - first.y - first.height / 2) <= 0.5,
              lines: lines.length > 1 ? 2 : 1,
              height: box.height - lines.length * Number.parseFloat(getComputedStyle(marker).lineHeight),
            };
          }),
        );
      expect(wrapped).toHaveLength(8);
      expect(wrapped.filter(({ lines }) => lines === 2)).toHaveLength(6);
      // One 12 px line is 4 px lower than its sign; every other marker is exactly as high as its lines.
      expect(wrapped.map(({ centred, height }) => [centred, height])).toEqual([
        ...Array.from({ length: 7 }, () => [true, 0]),
        [true, 4],
      ]);
    });

    for (const scheme of ['light', 'dark'] as const) {
      test(`nothing cuts a marker or a kind icon in the ${scheme} theme`, async () => {
        await switchScheme(page, scheme);
        expect(await cutSigns(page, markers(page), SIGN)).toEqual([]);
      });

      test(`a pill does not cut its glyph in the ${scheme} theme`, async () => {
        await switchScheme(page, scheme);
        const block = page.getByRole('region', { name: 'Zustände als Pill' });
        // Its first columns show one pill of each family.
        const pills = block.locator('> div').filter({ hasText: 'Ohne Familie' });
        expect(await cutSigns(page, pills, '.glyph')).toEqual([]);
      });
    }

    test('the check sees a cut edge', async () => {
      // The line hides 1 px of the disc above and below.
      const line = await page.addStyleTag({
        content: '[data-slot="marker"] { height: 20px; overflow: hidden; }',
      });
      expect((await cutSigns(page, markers(page), SIGN)).join()).toContain('edge cut');
      await line.evaluate((element) => element.parentNode?.removeChild(element));
    });

    test('the check sees a glyph that only WebKit cuts', async () => {
      // A rounded svg in the disc, as the signs once were drawn.
      await page.addStyleTag({ content: `${DISC}:has(svg)::before { display: none; }` });
      await markers(page)
        .locator('[data-slot="marker"]')
        .filter({ hasText: 'Notfall' })
        .locator(DISC)
        .evaluate((disc) => {
          disc.innerHTML =
            '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" style="border-radius: 9999px; overflow: visible"><path d="M3 3h18v18H3z"/></svg>';
        });
      const found = (await cutSigns(page, markers(page), SIGN)).join();
      if (engine === 'webkit') expect(found).toContain('pixels cut away');
      else expect(found).not.toContain('pixels cut away');
    });
  });
}

const test = ENGINES.webkit;

// It stands here because only this file starts WebKit: in the app's font, a grid row without a column
// of its own grows with a long word there. Chromium and the fallback font hide it.
test('in WebKit, a reply of one long word stays inside its row of „Meine Meldungen“ on a phone', async ({
  browser,
}) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  try {
    await openContractFixture(page, 'own-problem-reports', {
      entry: 'marker-page',
      stylesheet: true,
      extraCss: appFonts(),
    });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const row = page.getByRole('main').locator('[data-slot="list-row"]').filter({ hasText: 'Nr. 1' });
    await expect(row).toBeVisible();
    expect(await row.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  } finally {
    await page.close();
  }
});
