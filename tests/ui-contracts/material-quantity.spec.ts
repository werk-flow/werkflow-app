import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { openContractFixture } from './open-fixture';

test('office material keeps the decimal whole beside the controls and uses the available record column', async ({
  page,
}) => {
  await openContractFixture(page, 'material-use', {
    stylesheet: true,
    extraCss: `${appFonts()} main { padding-inline: 16px; max-width: 678px; }`,
  });
  const line = page.getByTestId('job-material-line');
  const name = line.getByText('Kupferrohr 15 mm', { exact: true });
  const amount = line.getByText('2 Stk', { exact: true });
  const state = line.getByText('Entnommen', { exact: true });
  await expect(amount).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // The 1280 px record leaves 646 px for the row, including its two controls.
  await page.setViewportSize({ width: 1280, height: 800 });
  const title = await name.boundingBox();
  if (!title) throw new Error('Missing material name');
  for (const part of [amount, state]) {
    const box = await part.boundingBox();
    if (!box) throw new Error('Missing quantity or state');
    expect.soft(box.y, 'same line as the name').toBeLessThan(title.y + title.height);
  }

  await page.evaluate((event) => {
    window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((item) => ({
      ...item,
      unit: 'package',
      plannedQuantity: 125.375,
    }));
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  const decimal = line.getByText('125,375 Pkg', { exact: true });
  await expect(decimal).toBeVisible();
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 844 });
    const fits = await decimal.evaluate((cell) => {
      const text = cell.firstChild;
      if (!(text instanceof Text)) throw new Error('Missing material quantity');
      const number = document.createRange();
      number.setStart(text, 0);
      number.setEnd(text, '125,375'.length);
      return number.getClientRects().length === 1 && cell.scrollWidth <= cell.clientWidth;
    });
    expect.soft(fits, `unbroken decimal at ${width}px`).toBe(true);
    expect(await line.evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);
    expect(await name.evaluate((title) => title.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
      await decimal.evaluate((cell) => cell.getBoundingClientRect().top),
    );
  }
});
