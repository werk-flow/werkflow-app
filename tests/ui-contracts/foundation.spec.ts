import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

const FONTS = resolve(__dirname, '../../node_modules/next/dist/next-devtools/server/font');

/** The app's two typefaces. In the app, next/font serves them and sets these variables. */
function appFonts(): string {
  const face = (family: string, file: string): string =>
    `@font-face { font-family: '${family}'; font-weight: 100 900; src: url(data:font/woff2;base64,${readFileSync(join(FONTS, file)).toString('base64')}); }`;
  return `${face('Geist', 'geist-latin.woff2')} ${face('Geist Mono', 'geist-mono-latin.woff2')}
    :root { --font-geist-sans: 'Geist'; --font-geist-mono: 'Geist Mono'; }`;
}

/** Opens the page with its fonts and every staged layer in place, and collects what the browser reports. */
async function openFoundation(page: Page, width: number): Promise<string[]> {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text());
  });
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'foundation', {
    stylesheet: true,
    // The open alert dialog takes the pointer from the rest of the page; the hover step needs it.
    extraCss: `${appFonts()} body { pointer-events: auto !important; }`,
    heading: 'Grundlagen',
  });
  await page.evaluate(() =>
    Promise.all(['16px Geist', '16px "Geist Mono"'].map((font) => document.fonts.load(font))),
  );
  const layers = page.getByRole('region', { name: 'Fenster und Menüs' });
  // The open alert dialog hides the other layers from assistive technology.
  await expect(layers.getByRole('dialog', { includeHidden: true })).toHaveCount(2);
  await expect(layers.getByRole('alertdialog')).toHaveCount(1);
  return failures;
}

for (const width of [375, 1280]) {
  test.describe(`the Grundlagen page at ${width} px`, () => {
    // Opening the page is most of the work, so both themes read the one opened page.
    let page: Page;
    let failures: string[];
    test.beforeAll(async ({ browser }) => {
      page = await browser.newPage();
      failures = await openFoundation(page, width);
    });
    test.afterAll(() => page.close());

    for (const scheme of ['light', 'dark'] as const) {
      test(`renders in the ${scheme} theme`, async ({}, testInfo) => {
        await page.emulateMedia({ colorScheme: scheme });
        const size = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        }));
        expect(size.width).toBe(width);
        // A stage cuts off what is taller than itself.
        const cutOff = await page
          .getByTestId('stage')
          .evaluateAll((stages) =>
            stages.flatMap((stage) =>
              stage.scrollHeight > stage.clientHeight
                ? [`${stage.textContent?.slice(0, 40)}: ${stage.scrollHeight} px in ${stage.clientHeight} px`]
                : [],
            ),
          );
        expect(cutOff).toEqual([]);
        // Everything in the first screen: an open menu stands at its button, wherever that is.
        await page.setViewportSize(size);
        const path = join(
          process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? testInfo.outputDir,
          'grundlagen',
          `grundlagen-${width}-${scheme}.png`,
        );
        await page.screenshot({ path, animations: 'disabled' });
        console.log(path);
        expect(failures).toEqual([]);
      });
    }
  });
}

test('the Grundlagen page follows the stylesheet and paints a state as the pointer would', async ({
  page,
}) => {
  const failures = await openFoundation(page, 1280);

  await test.step('a new token appears by itself', async () => {
    await page.addStyleTag({ content: ':root { --unknown-role: #123456; }' });
    // The page reads its colours again when the theme changes.
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.getByRole('region', { name: 'Farben' })).toContainText(
      '--unknown-roleNoch ohne Erklärung.#123456',
    );
  });

  await test.step('a shown state looks like the real one', async () => {
    const paint = (label: string): Promise<string> =>
      page
        .getByRole('row', { name: new RegExp(`^${label}`) })
        .evaluate((row) => getComputedStyle(row).backgroundColor);
    const [normal, shown] = [await paint('Normal'), await paint('Zeiger darüber')];
    expect(shown).not.toBe(normal);
    await page.getByRole('row', { name: /^Normal/ }).hover();
    await expect.poll(() => paint('Normal')).toBe(shown);
  });
  expect(failures).toEqual([]);
});
