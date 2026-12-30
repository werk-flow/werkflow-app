import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function openHistory(page: Page, total: number, width = 375) {
  await page.setViewportSize({ width, height: 812 });
  await page.addInitScript((count) => {
    window.correctionHistory = { total: count };
  }, total);
  await openContractFixture(page, 'correction-history', { stylesheet: true, extraCss: appFonts() });
  const history = page.getByRole('region', { name: 'Zeitkorrekturen', exact: true });
  const rows = history.getByRole('listitem');
  const more = history.getByRole('button', { name: 'Alle anzeigen', exact: true });
  const pages = history.getByRole('navigation', { name: 'Zeitkorrekturen' });
  const question = (revision: number) => rows.filter({ hasText: new RegExp(`Version ${revision}(?!\\d)`) });
  const answer = (revision: number) => question(revision).getByRole('textbox', { name: 'Antwort' });
  return { history, rows, more, pages, question, answer };
}

for (const count of [1, 3]) {
  test(`phone preview needs no disclosure for a page of ${count}`, async ({ page }) => {
    const { rows, more, pages } = await openHistory(page, count);
    await expect(rows).toHaveCount(count);
    await expect(more).toHaveCount(0);
    await expect(pages).toHaveCount(0);
  });
}

test('the phone disclosure keeps focus and Tab reaches the fourth answer in server order', async ({
  page,
}) => {
  const { history, rows, more, question, answer } = await openHistory(page, 4);
  await expect(rows).toHaveCount(3);
  await expect(rows).toContainText(['Version 1', 'Version 2', 'Version 3']);
  const answers = history.getByRole('textbox', { name: 'Antwort' });
  await answer(1).fill('Um sieben.');
  await question(3).getByRole('button', { name: 'Erneut einreichen' }).press('Tab');
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(more).toHaveCSS('height', '44px');
  await more.press('Enter');
  const less = history.getByRole('button', { name: 'Weniger anzeigen', exact: true });
  await expect(less).toBeFocused();
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  await expect(rows).toContainText(['Version 1', 'Version 2', 'Version 3', 'Version 4']);
  await page.keyboard.press('Tab');
  await expect(answer(4)).toBeFocused();
  await answer(4).fill('Um acht.');
  await less.press('Space');
  await expect(more).toBeFocused();
  await expect(answers).toHaveCount(3);
  await more.press('Enter');
  await expect(answer(4)).toHaveValue('Um acht.');
  await expect(answer(1)).toHaveValue('Um sieben.');
});

for (const total of [50, 51]) {
  test(`showing all keeps the server page boundary for ${total} corrections`, async ({ page }) => {
    const { rows, more, pages, answer } = await openHistory(page, total, 320);
    await expect(rows).toHaveCount(3);
    await more.click();
    await expect(rows).toHaveCount(50);
    await expect(rows).toContainText(Array.from({ length: 50 }, (_, i) => `Version ${i + 1}`));
    if (total === 50) {
      await expect(pages).toHaveCount(0);
      return;
    }
    await expect(pages).toContainText('1–50 von 51');
    await answer(50).fill('Bis zwölf.');
    await pages.getByRole('button', { name: 'Weiter' }).click();
    await expect(pages).toContainText('51–51 von 51');
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute('data-testid', 'time-correction-history-51');
    await expect(answer(51)).toHaveValue('');
    await expect(more).toHaveCount(0);
    await pages.getByRole('button', { name: 'Zurück' }).click();
    await expect(pages).toContainText('1–50 von 51');
    await expect(rows).toHaveCount(3);
    await expect(rows).toContainText(['Version 1', 'Version 2', 'Version 3']);
    await more.click();
    await expect(answer(50)).toHaveValue('Bis zwölf.');
  });
}

test('an expanded page keeps draft answers through a failed refresh and keyboard retry', async ({ page }) => {
  const { history, more, rows, question, answer } = await openHistory(page, 4);
  await more.click();
  const fourth = answer(4);
  await fourth.fill('Um acht.');
  await answer(1).fill('Um sieben.');
  await question(1).getByRole('button', { name: 'Erneut einreichen' }).click();
  await expectHeldWrite(page, 'resubmit-time-correction');
  await page.evaluate(() => {
    window.correctionHistory = { total: 4, fail: true };
  });
  await answerHeldWrite(page, null);
  const stale = history.locator('[inert]');
  await expect(stale).toContainText('Version 4');
  await fourth.focus();
  await expect(fourth).not.toBeFocused();
  const less = history.getByRole('button', { name: 'Weniger anzeigen' });
  await less.focus();
  await expect(less).not.toBeFocused();
  await page.evaluate(() => {
    window.correctionHistory = { total: 5 };
  });
  await history.getByRole('button', { name: 'Erneut versuchen' }).press('Enter');
  await expect(rows).toHaveCount(5);
  await expect(fourth).toHaveValue('Um acht.');
  await expect(more).toHaveCount(0);
});

test('tablet and desktop show the entire page once, including drafts made on a phone', async ({ page }) => {
  const { rows, more, history, answer } = await openHistory(page, 4, 640);
  await expect(rows).toHaveCount(3);
  await answer(1).fill('Um sieben.');
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(rows).toHaveCount(4);
    await expect(more).toHaveCount(0);
    await expect(history.getByRole('textbox', { name: 'Antwort' })).toHaveCount(4);
    await expect(answer(1)).toHaveValue('Um sieben.');
  }
});

test('empty corrections keep the muted reason and next step in the compact stack', async ({ page }) => {
  const { history } = await openHistory(page, 0);
  const empty = history.locator('[data-slot=empty-state]');
  await expect(empty).toContainText('Noch keine Zeitkorrekturen vorhanden.');
  await expect(empty).toContainText('Du hast noch keine Korrektur beantragt.');
  await expect(empty).toContainText('Stimmt eine Zeit nicht, korrigiere sie am Eintrag.');
  const note = history.getByText('Vorschläge ändern die wirksame Zeit erst nach der Freigabe.');
  const muted = await note.evaluate((node) => getComputedStyle(node).color);
  await expect(empty).toHaveCSS('color', muted);
  await expect(empty.locator('span')).toHaveCSS('color', muted);
  await expect(history.getByRole('region', { name: 'Korrekturliste' })).toHaveCount(0);
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    const body = history.locator('[data-pattern-region=content]');
    expect(
      await body.evaluate((node) => node.getBoundingClientRect().height),
      `${width} px`,
    ).toBeLessThanOrEqual(172);
    await expect(empty).toBeInViewport({ ratio: 1 });
  }
});
