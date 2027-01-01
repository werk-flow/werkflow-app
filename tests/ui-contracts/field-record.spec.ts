import { inScope } from '../../lib/testing/drift/patterns';
import { expect, test, type Page } from '@playwright/test';
import { fieldRecordLayout } from '../../lib/testing/drift/field-record-layout';
import { layoutFindings } from '../../lib/testing/drift/layout-measure';
import { openContractFixture } from './open-fixture';

async function openField(page: Page, example: 'ready' | 'refused' = 'ready') {
  await page.addInitScript((example) => {
    window.uiContractDriftLayout = { page: 'field', fault: 'live-field', example };
  }, example);
  await openContractFixture(page, 'drift-layouts', { stylesheet: true, heading: 'Wärmepumpe prüfen' });
}

for (const width of [375, 768, 1280, 1920] as const) {
  test(`the field work at ${width} px keeps one action and preserves a draft across tabs and a direct link`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openField(page);
    const next = page.getByRole('button', { name: 'Einsatz abschließen' });
    await expect(next).toBeVisible();
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Meine Aufträge', exact: true }),
    ).toHaveAttribute('href', '/auftraege');
    const layout = fieldRecordLayout('ready');
    expect(
      await inScope(page, 'main', () =>
        layoutFindings(page, {
          pattern: layout.pattern,
          arrangement: layout[width === 768 ? 375 : width],
          selected: false,
        }),
      ),
    ).toEqual([]);
    const contact = page.getByRole('main').getByText('Kontakt', { exact: true });
    await expect(contact).toBeVisible({ visible: width >= 1280 });
    const draft = page.getByRole('textbox', { name: 'Notiz' });
    await draft.fill('Druck geprüft');
    await page.getByRole('tab', { name: 'Auftrag', exact: true }).click();
    await expect(draft).toBeHidden();
    await expect(next).toBeVisible();
    await expect(page.getByRole('button', { name: 'Arbeitszeit beenden' })).toBeVisible();
    await page.evaluate(() => {
      location.hash = 'anlage-1';
    });
    await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('main').locator('#anlage-1')).toBeFocused();
    await expect(contact).toBeVisible();
    await page.getByRole('tab', { name: 'Arbeitsnachweis' }).click();
    await next.focus();
    const originalAction = await next.elementHandle();
    await page.setViewportSize({ width: width === 375 ? 1920 : 375, height: 812 });
    await expect(contact).toBeVisible({ visible: width === 375 });
    await expect(next).toBeVisible();
    await expect(next).toBeFocused();
    expect(await next.evaluate((button, original) => button === original, originalAction)).toBe(true);
    await expect(draft).toHaveValue('Druck geprüft');
  });
}

test('the phone bar shows the whole page title beside the AI button', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openField(page);
  // The app's shell keeps this room free in the bar for its search and report buttons.
  await page.evaluate(() => document.documentElement.style.setProperty('--shell-actions', '80px'));
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: 'Mit KI zusammenfassen' })).toBeVisible();
  const title = main.getByRole('navigation', { name: 'Pfad' }).getByText('Einsatz', { exact: true });
  const room = await title.evaluate((crumb) => crumb.clientWidth - crumb.scrollWidth);
  expect(room, 'the title is cut off').toBeGreaterThanOrEqual(0);
});

test('a same-job search link reveals equipment when Next changes the fragment without hashchange', async ({
  page,
}) => {
  await openField(page);
  await page.evaluate(() => {
    const hit = document.createElement('a');
    hit.href = '#anlage-1';
    hit.textContent = 'Zur Anlage';
    hit.onclick = (event) => {
      event.preventDefault();
      requestAnimationFrame(() => history.pushState(null, '', hit.href));
      hit.remove();
    };
    document.body.prepend(hit);
  });
  await page.getByRole('link', { name: 'Zur Anlage' }).click();
  await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('main').locator('#anlage-1')).toBeFocused();
});

test('a link to equipment that failed to load focuses the error and exposes its retry', async ({ page }) => {
  await openField(page, 'refused');
  await page.evaluate(() => {
    location.hash = 'anlage-1';
  });
  await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('alert')).toBeFocused();
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const main = page.getByRole('main');
  await expect(main.locator('[aria-disabled] #anlage-1')).toHaveCount(0);
  await expect(main.locator('#anlage-1')).toBeVisible();
});
