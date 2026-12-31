import { expect, test, type Page } from '@playwright/test';
import { openComparison } from './open-comparison';

const pageBody = '[data-page-body]';

async function bounds(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error('Missing ' + selector);
      return element.getBoundingClientRect();
    };
    const dock = box('[data-testid="dock"]');
    const footer = box('[data-pattern-region="actions"]');
    const focus = document.activeElement?.getBoundingClientRect() ?? footer;
    return {
      aboveDock: footer.bottom <= dock.top + 1,
      visible: footer.top >= 0,
      clear: focus.bottom <= footer.top - 1 && focus.top >= 0,
    };
  });
}

for (const width of [1280, 1920] as const) {
  test(`the form column scrolls independently at ${width} px`, async ({ page }) => {
    await openComparison(page, width, 'form');
    await page.setViewportSize({ width, height: 380 });
    const facts = page.getByRole('region', { name: 'Angaben' });
    await expect(facts).toHaveAccessibleName('Angaben');
    const work = page.getByRole('main').locator(pageBody);
    await expect.poll(() => bounds(page)).toMatchObject({ aboveDock: true, visible: true });
    await work.evaluate((body) => {
      body.scrollTop = 400;
    });
    const initial = await work.evaluate((body) => body.scrollTop);
    expect(initial).toBeGreaterThan(0);
    // The pane refits in the frame after the scroll. Focusing the shorter pane before that moves the body.
    const bottom = await work.evaluate((body) => body.getBoundingClientRect().bottom);
    await expect
      .poll(() =>
        facts.evaluate((el) => {
          const { top, bottom } = el.getBoundingClientRect();
          return { top, bottom };
        }),
      )
      .toEqual({ top: 0, bottom });
    await facts.focus();
    await page.keyboard.press('End');
    await expect.poll(() => facts.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await work.evaluate((body) => body.scrollTop)).toBe(initial);
    const offset = await facts.evaluate((el) => el.scrollTop);
    await work.evaluate((body) => {
      body.scrollTop = body.scrollHeight;
    });
    expect(await facts.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(offset);
    await expect(facts).toBeInViewport({ ratio: 0.98 });
  });
}

test('comparison cancel discards the draft at 375 px', async ({ page }) => {
  await openComparison(page, 375, 'read');
  const edit = page.getByRole('button', { name: 'Werte korrigieren' });
  await edit.click();
  const supplier = page.getByRole('textbox', { name: 'Lieferant' });
  await supplier.fill('Nachtrag');
  const cancel = page.getByRole('button', { name: 'Abbrechen' });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await cancel.click();
  await expect(edit).toBeVisible();
  await expect(supplier).toHaveCount(0);
  await edit.click();
  await expect(supplier).toHaveValue('Musterhandel Nord');
});

for (const width of [375, 1280] as const) {
  test(`tab through the form, return and correct the first error at ${width} px`, async ({ page }) => {
    await openComparison(page, width, 'form');
    const fields = page.getByRole('textbox');
    const first = page.getByRole('textbox', { name: 'Lieferant' });
    await first.fill('');
    const submit = page.getByRole('button', { name: 'Werte speichern' });
    for (const field of (await fields.all()).slice(1)) {
      await page.keyboard.press('Tab');
      await expect(field).toBeFocused();
      await expect.poll(() => bounds(page)).toEqual({ aboveDock: true, visible: true, clear: true });
    }
    await page.keyboard.press('Tab');
    const cancel = page.getByRole('button', { name: 'Abbrechen' });
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(submit).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('textbox', { name: 'Ort', exact: true })).toBeFocused();
    expect(await bounds(page)).toEqual({ aboveDock: true, visible: true, clear: true });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(first).toBeFocused();
    const error = page.getByRole('main').getByText('Gib einen Lieferanten ein.');
    await expect(error).toBeInViewport({ ratio: 1 });
    expect(await error.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(
      await submit.evaluate((el) => el.getBoundingClientRect().top),
    );
  });
}

test('on phones Tab follows the values to the original', async ({ page }) => {
  await openComparison(page, 375, 'read');
  await page.getByRole('link', { name: 'Freigeben' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Werte korrigieren' })).toBeFocused();
  for (const name of [/Musterhandel Nord/, /Öffnen/]) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name })).toBeFocused();
  }
});
test('on phones the original leads straight to the first field', async ({ page }) => {
  await openComparison(page, 375, 'form');
  await page.getByRole('link', { name: /Öffnen/ }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Lieferant' })).toBeFocused();
});
