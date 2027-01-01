import { expect, test, type Page } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { expectNoAxeViolations } from '../audit/support/axe';
import { expectNoSidewaysOverflow, expectPhoneMeasures } from '../audit/support/layout-measure';
import { appFonts } from './app-fonts';
import type { WeeklyNumbersState } from './fixtures/weekly-numbers';
import { openContractFixture } from './open-fixture';

// The images stand beside those of the company screens, which are at 2x too.
test.use({ deviceScaleFactor: 2 });

const STATES: readonly WeeklyNumbersState[] = ['ready', 'long', 'empty', 'loading', 'failed'];
const REGION = 'Wochenzahlen der letzten 12 Wochen';

async function open(page: Page, width: number, state: WeeklyNumbersState = 'ready'): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'weekly-numbers', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Wochenzahlen',
  });
  await page.evaluate(() => document.fonts.ready);
  await show(page, state);
}

async function show(page: Page, state: WeeklyNumbersState): Promise<void> {
  await page.evaluate((next) => window.showWeeklyNumbers(next), state);
  await expect(page.getByRole('main')).toHaveAttribute('data-state', state);
}

/** Where the title ends and each heading of the shown layout starts, in whole pixels. */
function places(page: Page): Promise<number[]> {
  return page.getByRole('main').evaluate((main) =>
    [...main.querySelectorAll('header, thead, h2, h3')]
      .filter((element) => element.getClientRects().length > 0)
      .slice(0, 5)
      .map((element) => Math.round(element.getBoundingClientRect().bottom)),
  );
}

/** Each column's width, and how many periods stand whole beside the labels. */
function columns(page: Page) {
  return page.getByRole('region', { name: REGION, exact: true }).evaluate((region) => {
    const heads = [...region.querySelectorAll('thead th')].map((head) => head.getBoundingClientRect());
    const right = region.getBoundingClientRect().right + 1;
    return {
      periods: heads.slice(1).map((head) => Math.round(head.width)),
      whole: heads.slice(1).filter((head) => head.right <= right).length,
      labelLines: Math.max(
        ...[...region.querySelectorAll('tbody th[scope="row"]')].map((label) => {
          // Only the text counts: the box around it has a top of its own.
          const texts = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
          const range = document.createRange();
          const tops = new Set<number>();
          while (texts.nextNode()) {
            range.selectNodeContents(texts.currentNode);
            for (const line of range.getClientRects()) tops.add(Math.round(line.top));
          }
          return tops.size;
        }),
      ),
    };
  });
}

for (const width of [320, 375, 768, 1024, 1280, 1920])
  for (const state of STATES)
    test(`at ${width} px the state ${state} fits the page without sideways scrolling`, async ({
      page,
    }, info) => {
      await open(page, width, state);
      const label = `Wochenzahlen ${state} at ${width}`;
      await (width < 768 ? expectPhoneMeasures(page, label) : expectNoSidewaysOverflow(page, label));
      // The whole page in one image: the body scrolls in itself, so the window takes its height.
      const hidden = await page
        .getByRole('main')
        .locator('[data-page-body]')
        .evaluate((body) => body.scrollHeight - body.clientHeight);
      await page.setViewportSize({ width, height: 900 + hidden });
      for (const scheme of ['light', 'dark'] as const) {
        await switchScheme(page, scheme);
        await page.screenshot({
          path: info.outputPath(`wochenzahlen-${state}-${width}-${scheme}.png`),
          animations: 'disabled',
        });
      }
    });

for (const width of [320, 375, 768, 1280, 1920])
  test(`at ${width} px nothing moves when the numbers arrive`, async ({ page }) => {
    await open(page, width, 'loading');
    const before = await places(page);
    await show(page, 'ready');
    const after = await places(page);
    expect(before.length).toBeGreaterThan(2);
    expect(after).toHaveLength(before.length);
    for (const [index, place] of before.entries())
      expect(Math.abs((after[index] ?? Infinity) - place), `heading ${index}`).toBeLessThanOrEqual(8);
  });

for (const { width, whole } of [
  { width: 1024, whole: 3 },
  { width: 1280, whole: 6 },
  { width: 1920, whole: 12 },
])
  test(`at ${width} px every label stands on one line beside ${whole} equal weeks`, async ({ page }) => {
    await open(page, width);
    const shown = await columns(page);
    expect(shown.labelLines).toBe(1);
    expect(shown.whole).toBeGreaterThanOrEqual(whole);
    expect(Math.max(...shown.periods) - Math.min(...shown.periods)).toBeLessThanOrEqual(1);
  });

test('a week with five-digit counts is as wide as the week beside it without any', async ({ page }) => {
  await open(page, 1280, 'long');
  const { periods } = await columns(page);
  expect(Math.max(...periods) - Math.min(...periods)).toBeLessThanOrEqual(1);
});

test('the keyboard scrolls the weeks while the labels stay in view', async ({ page }) => {
  await open(page, 1280);
  const region = page.getByRole('region', { name: REGION, exact: true });
  const label = region.getByRole('rowheader', { name: 'Nachfassaktionen', exact: true });
  const start = await label.boundingBox();
  await region.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect((await label.boundingBox())?.x).toBe(start?.x);
});

test('a failed read keeps the heading, and its retry brings the numbers', async ({ page }) => {
  await open(page, 1280, 'failed');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Wochenzahlen', exact: true })).toBeVisible();
  await expect(main.getByRole('alert')).toContainText('Die Wochenzahlen konnten nicht geladen werden');
  await expect(main.getByRole('table')).toHaveCount(0);
  await main.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(main.getByRole('region', { name: REGION, exact: true })).toBeVisible();
  await expect(main.getByRole('alert')).toHaveCount(0);
});

// On a phone the page scrolls down, on a desktop the table scrolls sideways.
for (const { width, scrolls } of [
  { width: 375, scrolls: 'Seiteninhalt' },
  { width: 1280, scrolls: REGION },
])
  test(`at ${width} px the numbers and the failure pass the accessibility rules`, async ({ page }) => {
    await open(page, width);
    // The app gives a scrolling page its tab stop a frame after it is drawn.
    await expect(page.getByRole('region', { name: scrolls, exact: true })).toHaveAttribute('tabindex', '0');
    for (const state of ['ready', 'empty', 'failed'] as const) {
      await show(page, state);
      await expectNoAxeViolations(page, `Wochenzahlen ${state}`, { include: 'main' });
    }
  });
