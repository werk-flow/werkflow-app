import { expect, test, type Locator, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { openContractFixture } from './open-fixture';

const CLEAR = 'rgba(0, 0, 0, 0)';
const row = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

/** What a person sees at each point: the first fill under it, from the top element down to the page. */
const fillsAt = (page: Page, points: readonly (readonly [number, number])[]) =>
  page.evaluate(
    ({ all, clear }) =>
      all.map(([x, y]) => {
        for (let node = document.elementFromPoint(x, y); node; node = node.parentElement) {
          const fill = getComputedStyle(node).backgroundColor;
          if (fill !== clear) return fill;
        }
        return clear;
      }),
    { all: points, clear: CLEAR },
  );
const fillAt = async (page: Page, x: number, y: number) => (await fillsAt(page, [[x, y]]))[0];

/** The fills along one line of the page, from one edge of the screen to the other. */
async function fillsAcross(page: Page, y: number): Promise<string[]> {
  const width = page.viewportSize()?.width ?? 0;
  return fillsAt(
    page,
    [1, 20, width / 2, width - 50, width - 20, width - 2].map((x) => [x, y] as const),
  );
}

/** Where every part of the rows stands. */
const boxes = (page: Page) =>
  page.getByRole('main').evaluate((main) =>
    [...main.querySelectorAll('a, button, svg, p, span, [data-slot="list-row"]')].map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [x, y, width, height];
    }),
  );

const middle = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('The part is not on the page.');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

for (const width of [375, 1280]) {
  test(`a pointed row fills its line from edge to edge, its menu included, at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'list-row-fill', {
      stylesheet: true,
      // The fill must stand at once to be read.
      extraCss: '*{transition:none!important}',
    });
    const before = await boxes(page);
    const ground = await fillAt(page, width / 2, 890);
    const selected = row(page, 'Gewählt');
    const edge = await selected.locator('> div').boundingBox();
    expect(edge).toMatchObject({ x: 0, width });
    // An indented row stands 16 px in, though its fill starts at the edge.
    const start = async (words: string) => (await visibleText(page, words, true).boundingBox())?.x ?? 0;
    expect((await start('Eingerückte Zeile')) - (await start('Zeile mit Menü'))).toBe(16);

    for (const name of ['Mit Menü', 'Eingerückt', 'Aufklappbar', 'Lädt']) {
      const line = row(page, name).locator('[data-slot="list-row"]');
      const { x } = await middle(line);
      // Above the words and the bars of a loading row, which have fills of their own.
      const y = ((await line.boundingBox())?.y ?? 0) + 4;
      await page.mouse.move(0, 899);
      const resting = await fillsAcross(page, y);
      await page.mouse.move(x, y);
      const pointed = await fillsAcross(page, y);
      expect(new Set(pointed).size, `${name}: one fill from edge to edge`).toBe(1);
      expect(pointed[0], `${name}: a fill`).not.toBe(resting[0]);
      expect(await boxes(page), `${name}: nothing moves`).toEqual(before);
    }

    // The menu belongs to its row: pointing at it fills the same line.
    const button = await middle(row(page, 'Mit Menü').getByRole('button'));
    await page.mouse.move(button.x, button.y);
    expect(await fillAt(page, 2, button.y)).not.toBe(ground);
    // What stands under the line is no part of it.
    for (const words of ['Schritt', 'Weitere Angaben']) {
      const { x, y } = await middle(visibleText(page, words, true));
      expect(await fillAt(page, x, y), words).toBe(ground);
    }

    // A selected row keeps its own fill, and a row that opens nothing shows none.
    const own = await middle(selected.getByRole('link'));
    await page.mouse.move(0, 899);
    const resting = await fillsAcross(page, own.y);
    await page.mouse.move(own.x, own.y);
    expect(await fillsAcross(page, own.y)).toEqual(resting);
    const still = await middle(row(page, 'Ohne Ziel').locator('[data-slot="list-row"]'));
    await page.mouse.move(still.x, still.y);
    expect(await fillAt(page, still.x, still.y)).toBe(ground);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

/** How a menu item looks. */
const look = (item: Locator) =>
  item.evaluate((node) => {
    const own = getComputedStyle(node);
    const icon = node.querySelector('svg');
    if (!icon) throw new Error('The item has no icon.');
    const { width, height } = icon.getBoundingClientRect();
    return {
      fill: own.backgroundColor,
      color: own.color,
      height: node.getBoundingClientRect().height,
      icon: { width, height, color: getComputedStyle(icon).color },
    };
  });

test('an item of a row menu looks like one of any other menu, at rest, pointed and pressed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openContractFixture(page, 'list-row-fill', {
    stylesheet: true,
    extraCss: '*{transition:none!important;animation:none!important}',
  });
  const looks = async (trigger: Locator) => {
    await trigger.click();
    const found = [];
    for (const name of ['Bearbeiten', 'Löschen']) {
      const item = page.getByRole('menuitem', { name, exact: true });
      const other = page.getByRole('menuitem', {
        name: name === 'Löschen' ? 'Bearbeiten' : 'Löschen',
        exact: true,
      });
      await item.hover();
      const pointed = await look(item);
      const resting = await look(other);
      await page.mouse.down();
      found.push({ name, pointed, resting, pressed: await look(item) });
      // Released beside the menu, the press chooses nothing.
      await page.mouse.move(0, 899);
      await page.mouse.up();
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    return found;
  };
  const shared = await looks(page.getByRole('button', { name: 'Weitere Aktionen', exact: true }));
  const inRow = await looks(row(page, 'Mit Menü').getByRole('button'));
  expect(inRow).toEqual(shared);
  for (const { name, pointed, pressed } of inRow) {
    expect(pointed.fill, name).not.toBe(CLEAR);
    expect(pressed.fill, `${name}: a press shows on the pointed item`).not.toBe(pointed.fill);
  }
});
