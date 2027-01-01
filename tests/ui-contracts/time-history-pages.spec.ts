import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const role of ['admin', 'employee'] as const) {
  test(`${role} pages the complete history without splitting an activity or losing its day`, async ({
    page,
  }) => {
    const office = role === 'admin';
    await page.setViewportSize({ width: office ? 1280 : 375, height: 800 });
    await page.addInitScript(() => {
      window.longHistory = true;
    });
    await openContractFixture(page, `entry-history-${role}`, { stylesheet: true });
    const history = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
    const pages = history.getByRole('navigation', { name: 'Zeiteinträge' });
    const rows = history.locator('[data-time-entry]:visible');
    await expect(pages).toContainText(office ? '1–50 von 102' : '1–50 von 51');
    await expect(rows).toHaveCount(50);
    const day = history.getByRole('heading', { level: 3 });
    if (!office) await expect(day).toHaveCount(1);
    const heading = office ? '' : await day.innerText();
    await pages.getByRole('button', { name: 'Weiter' }).click();
    if (office) await pages.getByRole('button', { name: 'Weiter' }).click();
    await expect(pages).toContainText(office ? '101–102 von 102' : '51–51 von 51');
    await expect(rows).toHaveCount(office ? 2 : 1);
    if (!office) await expect(day).toHaveText(heading);
    for (const row of await rows.all()) {
      await expect(row.getByRole('button', { name: 'Korrigieren', exact: true })).toBeEnabled();
    }
    await pages.getByRole('button', { name: 'Zurück' }).click();
    await expect(rows).toHaveCount(50);
    if (office) {
      // Page two disappears during a refresh. Its return must not move the reader.
      const refresh = history.getByRole('button', { name: 'Einträge aktualisieren' });
      await page.evaluate(() => {
        window.longHistory = false;
      });
      await refresh.click();
      await expect(rows).toHaveCount(6);
      await page.evaluate(() => {
        window.longHistory = true;
      });
      await refresh.click();
      await expect(pages).toContainText('1–50 von 102');
    }
  });
}

function firstRowTop(nodes: Element[]) {
  return Math.min(...nodes.map((node) => node.getBoundingClientRect().top));
}

test('the employee day stays above its activities and the first row keeps its loading position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => {
    window.holdHistory = true;
    window.longHistory = true;
  });
  await openContractFixture(page, 'entry-history-employee', { stylesheet: true, extraCss: appFonts() });
  const history = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
  const loadingRows = history.locator('[data-slot="list-row"][data-skeleton]');
  await expect(loadingRows).toHaveCount(5);
  await page.evaluate(() => document.fonts.ready);
  const loadingTop = await loadingRows.evaluateAll(firstRowTop);
  await page.evaluate(() => window.releaseHistory());
  const day = history.getByRole('heading', { level: 3 });
  await expect(day).toHaveText('Montag, 7. September 2026');
  const rows = history.locator('[data-time-entry]');
  await expect(rows).toHaveCount(50);
  const firstTop = await rows.evaluateAll(firstRowTop);
  expect(Math.abs(firstTop - loadingTop)).toBeLessThanOrEqual(4);
  await history.getByRole('navigation', { name: 'Zeiteinträge' }).scrollIntoViewIfNeeded();
  await expect(day).toBeInViewport();
});

test('the phone shows the active status after the sheet closes and clears it from the chip', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openContractFixture(page, 'entry-history-employee', { stylesheet: true });
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  await sheet.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Abgelehnt' }).click();
  await sheet.getByRole('button', { name: 'Ergebnisse anzeigen' }).click();
  await expect(page.getByRole('main').getByText('Keine Einträge gefunden', { exact: true })).toBeVisible();
  const counted = page.getByRole('button', { name: /^Filter\s*1$/ });
  await expect(counted).toBeFocused();
  await page.getByRole('button', { name: 'Status: Abgelehnt entfernen' }).click();
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
  await expect(page.getByRole('heading', { level: 3 })).toBeVisible();
});

for (const width of [375, 1280]) {
  test(`the history holds its heading, toolbar and first result at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      window.holdHistory = true;
    });
    await openContractFixture(page, 'entry-history-admin', { stylesheet: true, extraCss: appFonts() });
    const history = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
    const table = width >= 1280;
    const results = table ? history.getByRole('table') : history.locator('[data-slot="list-row"]:visible');
    const rows = table ? results.locator('tbody tr') : results;
    await expect(results).not.toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    const positions = () =>
      Promise.all([
        history
          .getByRole('heading', { name: 'Zeiteinträge', exact: true })
          .evaluate((node) => node.getBoundingClientRect().top),
        history
          .getByRole('button', { name: 'Einträge aktualisieren' })
          .evaluate((node) => node.getBoundingClientRect().top),
        results.evaluateAll(firstRowTop),
      ]);
    const waiting = await positions();
    const loadingTop = await rows.evaluateAll(firstRowTop);
    await page.evaluate(() => window.releaseHistory());
    await expect(history.getByText('6 Einträge gefunden')).toBeVisible();
    if (table) {
      const headings = [
        'Mitarbeiter',
        'Typ',
        'Zeitstempel',
        'Status',
        'Manuell',
        'Bearbeitet am',
        'Aktionen',
      ];
      await expect(results.getByRole('columnheader')).toHaveText(headings);
      const entry = results.locator('[data-time-entry="correction:day:start"]');
      await expect(entry.getByRole('cell')).toHaveText([
        'Alex Test',
        'Arbeit · Start',
        '07.09.2026, 07:00',
        'Genehmigt',
        '',
        '08.09.2026, 12:00',
        'Korrigieren',
      ]);
    }
    const ready = await positions();
    // Leave the other half of the 8 px allowance for the correction above the list.
    expect(Math.abs((await rows.evaluateAll(firstRowTop)) - loadingTop)).toBeLessThanOrEqual(4);
    expect(
      Math.max(...ready.map((y, index) => Math.abs(y - (waiting[index] ?? Infinity)))),
    ).toBeLessThanOrEqual(8);
  });
}
