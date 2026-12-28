import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { switchScheme } from '../../lib/testing/scheme';
import { openComparison } from './open-comparison';

async function capture(page: Page, directory: string, name: string) {
  const root = process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? directory;
  for (const scheme of ['light', 'dark'] as const) {
    await switchScheme(page, scheme);
    const path = join(root, 'grundlagen', `${name}-${scheme}.png`);
    await page.screenshot({ path, animations: 'disabled' });
  }
}

for (const width of [375, 1280, 1920] as const) {
  for (const example of ['request', 'read', 'form', 'loading', 'empty', 'failed'] as const) {
    test(`comparison ${example} at ${width} px`, async ({ page }, info) => {
      await openComparison(page, width, example);
      await capture(page, info.outputDir, `comparison-${example}-${width}`);
      if (example === 'request' || example === 'empty' || example === 'failed') {
        await expect(page.getByRole('region', { name: 'Angaben' })).toHaveCount(0);
        if (example === 'failed') {
          await page.getByRole('button', { name: 'Erneut versuchen' }).click();
          await expect(page.getByRole('region', { name: 'Original' })).toBeVisible();
        }
        return;
      }
      const ids = await page
        .getByRole('main')
        .locator('[id]')
        .evaluateAll((nodes) => nodes.map((node) => node.id));
      expect(new Set(ids).size).toBe(ids.length);
      expect(
        await page
          .getByRole('main')
          .locator('[data-page-body],.record-columns,[data-pattern-region="facts"]')
          .evaluateAll((nodes) => nodes.every((node) => node.scrollWidth <= node.clientWidth)),
      ).toBe(true);
      if (example !== 'loading')
        await expect(page.getByRole('main').locator('[data-slot="button"].bg-primary')).toHaveCount(1);
      const order = await page
        .getByRole('main')
        .locator('[data-pattern-region="next"], .record-columns [id][tabindex="-1"]')
        .evaluateAll((nodes) => nodes.map((node) => node.id || 'next'));
      expect(order).toEqual([
        'next',
        'check',
        ...(example === 'form' ? ['original', 'values'] : ['values', 'original']),
        'lines',
        'history',
      ]);
    });
  }
}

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
  for (const example of ['read', 'form'] as const) {
    test(`the ${example} column scrolls independently at ${width} px`, async ({ page }) => {
      await openComparison(page, width, example);
      await page.setViewportSize({ width, height: 380 });
      const facts = page.getByRole('region', { name: 'Angaben' });
      await expect(facts).toHaveAccessibleName('Angaben');
      const work = page.getByRole('main').locator(pageBody);
      if (example === 'form')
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
}

for (const width of [375, 1280, 1920] as const) {
  test(`comparison cancel discards the draft at ${width} px`, async ({ page }) => {
    await openComparison(page, width, 'read');
    const edit = page.getByRole('button', { name: 'Werte korrigieren' });
    await edit.click();
    const supplier = page.getByRole('textbox', { name: 'Lieferant' });
    await supplier.fill('Nachtrag');
    const cancel = page.getByRole('button', { name: 'Abbrechen' });
    const save = page.getByRole('button', { name: 'Werte speichern' });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    const box = await cancel.boundingBox();
    const submit = await save.boundingBox();
    expect(
      box &&
        submit &&
        box.x + box.width <= submit.x &&
        box.y < submit.y + submit.height &&
        submit.y < box.y + box.height,
    ).toBe(true);
    await cancel.click();
    await expect(edit).toBeVisible();
    await expect(supplier).toHaveCount(0);
    await edit.click();
    await expect(supplier).toHaveValue('Musterhandel Nord');
  });
  test(`comparison fields follow the usual form heading gap at ${width} px`, async ({ page }) => {
    await openComparison(page, width, 'form');
    const heading = page.getByRole('heading', { name: 'Rechnungsdaten' });
    const gap = await heading.evaluate((node) => {
      const form = node.closest('section')?.querySelector('form');
      return form && form.getBoundingClientRect().top - node.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(14);
  });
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

test('resizing keeps the form and the original mounted', async ({ page }) => {
  await openComparison(page, 375, 'form');
  const field = page.getByRole('textbox', { name: 'Lieferant' });
  await field.fill('Nachtrag');
  const original = await page.getByRole('region', { name: 'Original' }).elementHandle();
  for (const width of [1280, 1920, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(field).toHaveValue('Nachtrag');
    await expect(field).toBeFocused();
    expect(await original.evaluate((node) => node.isConnected)).toBe(true);
  }
});
test('a short original alone lets the comparison form grow back after a resize', async ({ page }) => {
  await openComparison(page, 1280, 'minimal');
  await expect(page.getByRole('heading', { name: 'Rechnungsdaten' })).toBeVisible();
  await expect(
    page
      .getByRole('main')
      .locator(
        '[data-pattern-region="main"],[data-pattern-region="side"],[data-pattern-region="next"],#history',
      ),
  ).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Öffnen/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abbrechen' })).toHaveCount(0);
  const facts = page.getByRole('region', { name: 'Angaben' });
  const height = () => facts.evaluate((node) => node.clientHeight);
  const original = await height();
  await page.setViewportSize({ width: 1280, height: 380 });
  await expect.poll(height).toBeLessThan(original);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(height).toBe(original);
});
test('retry replaces the failed check beside the same original', async ({ page }) => {
  await openComparison(page, 375, 'retry');
  const original = await page.getByRole('region', { name: 'Original' }).elementHandle();
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('main').getByText('Die Beträge stimmen überein.')).toBeVisible();
  expect(await original.evaluate((node) => node.isConnected)).toBe(true);
});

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

for (const width of [375, 1280, 1920] as const) {
  test(`comparison skeleton reserves the work and values columns at ${width} px`, async ({
    page,
    context,
  }) => {
    const loader = await context.newPage();
    await Promise.all([openComparison(page, width, 'read'), openComparison(loader, width, 'loading')]);
    const positions = (source: Page) =>
      source
        .getByRole('main')
        .locator('.record-columns [data-pattern-region]')
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => node.closest('[data-pattern]')?.getAttribute('data-pattern') === 'record-page')
            .map((node) => {
              const { left, top, width } = node.getBoundingClientRect();
              return { name: node.getAttribute('data-pattern-region'), left, width, top };
            }),
        );
    const ready = await positions(page);
    const loading = await positions(loader);
    expect(loading.map(({ name, left, width }) => ({ name, left, width }))).toEqual(
      ready.map(({ name, left, width }) => ({ name, left, width })),
    );
    const tops = (regions: typeof ready) =>
      regions
        .filter(({ name }) => name === 'facts' || name === 'original' || name === 'main')
        .map(({ top }) => top);
    expect(tops(loading)).toEqual(tops(ready));
  });
}

for (const width of [375, 1280, 1920] as const) {
  for (const example of ['read', 'form', 'loading'] as const) {
    test(`ordinary record before comparison ${example} at ${width} px`, async ({ page }, info) => {
      await page.addInitScript(() => {
        window.ordinaryRecord = true;
      });
      await openComparison(page, width, example);
      await expect(page.getByRole('region', { name: 'Angaben' })).toHaveCount(0);
      await capture(page, info.outputDir, `before-${example}-${width}`);
    });
  }
}
