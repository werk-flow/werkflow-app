import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { answerFieldEditor, fieldEditorLoads, holdFieldEditor, openContractFixture } from './open-fixture';

test.use({ hasTouch: true });

test.describe('calendar selection on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test.beforeEach(async ({ page }) => {
    await openContractFixture(page, 'forgiving-field', { stylesheet: true, extraCss: appFonts() });
    await page.getByRole('main').evaluate((main) => main.setAttribute('data-field-worker', ''));
    await page.evaluate(() => document.fonts.ready);
  });

  test('tapping the selected day closes without reporting a change', async ({ page }) => {
    const date = page.getByRole('group', { name: 'Datum von' });
    await date.getByRole('button', { name: 'Kalender öffnen' }).tap();
    await page.getByRole('gridcell', { selected: true }).getByRole('button').tap();
    await expect(page.getByRole('grid')).toHaveCount(0);
    await expect(date).toBeFocused();
    await expect(date).toContainText('10.12.2026');
    await expect(page.getByRole('button', { name: 'Nächsten Stand zeigen' })).toBeDisabled();
  });

  test('only a populated optional date offers removal and returns focus after clearing', async ({ page }) => {
    const date = page.getByRole('group', { name: 'Termin am' });
    const remove = page.getByRole('button', { name: 'Datum entfernen' });
    await date.getByRole('button').tap();
    await remove.tap();
    await expect(page.getByRole('grid')).toHaveCount(0);
    await expect(date).toBeFocused();
    await expect(date).not.toContainText(/\d/);
    await expect(page.getByLabel('Gespeicherte Termine')).toBeEmpty();
    await date.getByRole('button').tap();
    await expect(page.getByRole('grid')).toBeVisible();
    await expect(remove).toHaveCount(0);
  });

  test('the loading grid can reach the last four-digit December without a year after it', async ({
    page,
  }) => {
    const date = page.getByRole('group', { name: 'Termin am' });
    await date.focus();
    await page.keyboard.type('31129999');
    await expect(date).toContainText('31.12.9999');
    await holdFieldEditor(page);
    await date.getByRole('button').tap();
    await expect(page.getByRole('status', { name: 'Kalender wird geladen' })).toBeVisible();
    await answerFieldEditor(page, true);
    await expect(page.getByRole('gridcell', { selected: true })).toHaveText('31');
  });

  for (const side of ['top', 'bottom']) {
    test(`six weeks and removal fit on the ${side} side without moving on load`, async ({ page }) => {
      const date = page.getByRole('group', { name: 'Termin am' });
      await date.focus();
      await page.keyboard.type('29112026');
      await expect(date).toContainText('29.11.2026');
      await date.evaluate(
        (field, top) => {
          document.body.style.paddingTop = `${Math.max(0, top - field.getBoundingClientRect().top)}px`;
          window.scrollBy(0, field.getBoundingClientRect().top - top);
        },
        side === 'top' ? 620 : 100,
      );
      await holdFieldEditor(page);
      await date.getByRole('button').tap();
      const popup = page.getByRole('dialog');
      await expect(popup.getByRole('status')).toBeVisible();
      await expect(popup).toBeFocused();
      await expect(popup).toHaveAttribute('data-side', side);
      const size = () => popup.evaluate((panel) => [panel.clientWidth, panel.clientHeight]);
      const loading = await size();
      await answerFieldEditor(page, true);
      await expect(popup.getByRole('gridcell')).toHaveCount(42);
      await expect(popup.getByRole('gridcell', { selected: true }).getByRole('button')).toBeFocused();
      await expect(popup).toHaveAttribute('data-side', side);
      expect(await size()).toEqual(loading);
      const remove = popup.getByRole('button', { name: 'Datum entfernen' });
      await expect(popup.getByRole('grid')).toBeInViewport({ ratio: 1 });
      await expect(remove).toBeInViewport({ ratio: 1 });
      expect(await remove.evaluate((button) => button.clientHeight)).toBeGreaterThanOrEqual(44);
    });
  }
});

for (const width of [375, 1280]) {
  const phone = width < 768;
  const role = phone ? 'employee' : 'buero';
  test(`the first ${role} history calendar keeps all six weeks reachable at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: phone ? 812 : 800 });
    await page.clock.setFixedTime(new Date(phone ? '2026-12-30T10:00:00Z' : '2027-01-29T10:00:00Z'));
    await page.addInitScript((own) => {
      window.correctionHistory = own ? { total: 1, submitted: 'own' } : { total: 2, submitted: 'office' };
    }, phone);
    await openContractFixture(page, `entry-history-${role}`, {
      stylesheet: true,
      extraCss: appFonts() + 'main { padding-inline: 16px; }',
    });
    await page.evaluate(() => document.fonts.ready);
    const start = page.getByRole('group', { name: 'Von', exact: true });
    if (phone) {
      await page.getByRole('button', { name: 'Filter', exact: true }).tap();
    } else {
      // The office toolbar leaves enough room below for five weeks and above for six.
      await start.evaluate((field) => {
        document.body.style.paddingTop = `${466 - field.getBoundingClientRect().top}px`;
      });
    }
    await start.getByRole('button', { name: 'Kalender öffnen' }).tap();
    // The contract bundle contains the calendar. Grow it in place as a late download would.
    if (!phone) await page.getByRole('button', { name: 'Zum vorherigen Monat' }).tap();
    const grid = page.getByRole('grid');
    await expect(grid.getByRole('button')).toHaveCount(42);
    if (phone) {
      const popup = page.getByRole('dialog').filter({ has: grid });
      await expect(popup).toBeInViewport({ ratio: 1 });
      expect(
        await grid.getByRole('button').evaluateAll((days) =>
          days.every((day) => {
            const box = day.getBoundingClientRect();
            return box.width >= 44 && box.height >= 44;
          }),
        ),
      ).toBe(true);
    }
    await expect(grid).toBeInViewport({ ratio: 1 });
    const day = phone ? 29 : 30;
    await grid.getByRole('button', { name: new RegExp(`${day}\\. November 2026`) }).tap();
    await expect(grid).toHaveCount(0);
    await expect(start).toContainText(`${day}.11.2026`);
  });
}

test('Alt+Down opens on the selected day and returns to the segmented field without submitting', async ({
  page,
}) => {
  await openContractFixture(page, 'forgiving-field', { stylesheet: true });
  const date = page.getByRole('group', { name: 'Termin am', exact: true });
  const grid = page.getByRole('grid');
  const selected = grid.getByRole('button', { name: /10\. Dezember 2026/ });
  const note = page.getByRole('textbox', { name: 'Notiz' });
  await note.click();
  await page.keyboard.press('Tab');
  await expect(date).toBeFocused();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(selected).toBeFocused();
  await expect(date).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(grid.getByRole('button', { name: /11\. Dezember 2026/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(date).toBeFocused();
  await expect(date).toContainText('10.12.2026');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(selected).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Zum nächsten Monat' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(selected).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(grid).toHaveCount(0);
  await expect(date).toBeFocused();
  await expect(date).toContainText('17.12.2026');
  const saved = page.getByLabel('Gespeicherte Termine');
  await expect(saved).toBeEmpty();
  await page.keyboard.press('ArrowUp');
  await expect(date).toContainText('18.12.2026');
  await page.keyboard.press('Enter');
  await expect(saved).toHaveText('Wartung 2026-12-18');
});

for (const way of ['pointer', 'keyboard'] as const) {
  test(`Escape after a ${way} opening leaves the segments editable`, async ({ page }) => {
    await openContractFixture(page, 'forgiving-field', { stylesheet: true });
    const date = page.getByRole('group', { name: 'Termin am', exact: true });
    await date.locator('[data-segment="day"]').click();
    if (way === 'pointer') await date.getByRole('button', { name: 'Kalender öffnen' }).click();
    else await page.keyboard.press('Alt+ArrowDown');
    await expect(page.getByRole('grid').getByRole('button', { name: /10\. Dezember 2026/ })).toBeFocused();
    // The next key can come before the closing popup leaves the page.
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowUp');
    await expect(date).toContainText('11.12.2026');
    await expect(page.getByRole('grid')).toHaveCount(0);
    await expect(date).toBeFocused();
  });
}

test('a retried calendar download keeps the keyboard in the calendar', async ({ page }) => {
  await openContractFixture(page, 'forgiving-field', { stylesheet: true });
  await holdFieldEditor(page);
  const date = page.getByRole('group', { name: 'Termin am', exact: true });
  await date.locator('[data-segment="day"]').click();
  await page.keyboard.press('Alt+ArrowDown');
  await answerFieldEditor(page, false);
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await retry.press('Enter');
  await expect(retry).toHaveCount(0);
  expect(await fieldEditorLoads(page)).toBe(2);
  await answerFieldEditor(page, true);
  const grid = page.getByRole('grid');
  await expect(grid.getByRole('button', { name: /10\. Dezember 2026/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(grid.getByRole('button', { name: /11\. Dezember 2026/ })).toBeFocused();
  await expect(date).toContainText('10.12.2026');
});
