import { expect, test, type Locator, type Page } from '@playwright/test';
import { selectFromSearchable, typeIntoDatePickerById, visibleText } from '../golden/support/steps/shared';
import { dragPointer } from './calendar-views-support';
import { openContractFixture } from './open-fixture';

// A park takes the card off the calendar at once and waits for its context dialog, whose code
// downloads on demand. Whatever happens to that download, the park ends once and the card returns.

const card = (page: Page): Locator => page.getByRole('button', { name: 'Heizungswartung', exact: true });
const waiting = (page: Page): Locator => page.getByRole('dialog', { name: 'Formular wird geladen' });
const form = (page: Page): Locator => page.getByRole('dialog', { name: 'Parkplatz-Kontext' });
const downloads = (page: Page): Promise<number> =>
  page.evaluate(() => window.uiContractManualEntryButton.downloads);
const arrive = (page: Page, loaded: boolean): Promise<void> =>
  page.evaluate((value) => window.uiContractManualEntryButton.answer?.(value), loaded);
const parks = (page: Page): Promise<Window['uiContractParking']> =>
  page.evaluate(() => window.uiContractParking);

/** Parks from the card's popover without the pointer, the focus or a press before it. */
async function park(page: Page): Promise<void> {
  await card(page).click();
  await page.getByRole('button', { name: 'Parken', exact: true }).dispatchEvent('click');
}

async function expectCardBack(page: Page, ended: number): Promise<void> {
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(card(page)).toBeVisible();
  await expect(page.getByLabel('Geparkt', { exact: true })).toHaveText('0');
  expect(await parks(page)).toEqual({ begun: ended, settled: ended });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractParking = { begun: 0, settled: 0 };
  });
  await openContractFixture(page, 'calendar-park', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractManualEntryButton.held = true;
  });
});

test('closing the loading window cancels the park once, and the dialog arriving later opens nothing', async ({
  page,
}) => {
  await park(page);
  await expect(waiting(page)).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  expect(await parks(page)).toEqual({ begun: 1, settled: 0 });

  await page.keyboard.press('Escape');
  await expectCardBack(page, 1);
  await arrive(page, true);
  await expectCardBack(page, 1);

  await park(page);
  await expect(form(page)).toBeVisible();
  expect(await downloads(page)).toBe(1);
});

test('a failed download says so and cancels the park once, and the next park loads the dialog', async ({
  page,
}) => {
  await park(page);
  await expect(waiting(page)).toBeVisible();
  await arrive(page, false);
  await expect(page.getByRole('alert')).toContainText('Das Formular konnte nicht geladen werden.');
  await expectCardBack(page, 1);

  await park(page);
  await expect(waiting(page)).toBeVisible();
  await arrive(page, true);
  await expect(form(page)).toBeVisible();
  expect(await parks(page)).toEqual({ begun: 2, settled: 1 });
  await form(page).getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expectCardBack(page, 2);
  expect(await downloads(page)).toBe(2);
});

test('a saved park keeps its dialog until the contexts are read again, so that read closes no later one', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.uiContractManualEntryButton.held = false;
  });
  await park(page);
  await selectFromSearchable(page, form(page).locator('#parking-responsible'), 'Alex Test');
  await typeIntoDatePickerById(form(page), 'parking-review-date', '2026-10-01');
  await form(page).getByRole('button', { name: 'Kontext speichern', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.calendarWriteContract.calls.length)).toBe(1);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect.poll(() => page.evaluate(() => window.uiContractAnswerContexts !== undefined)).toBe(true);

  await page.keyboard.press('Escape');
  await expect(form(page)).toBeVisible();
  await page.evaluate(() => window.uiContractAnswerContexts?.());
  await expect(form(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Rückgängig', exact: true })).toBeVisible();
  await expect(page.getByLabel('Geparkt', { exact: true })).toHaveText('1');
  expect(await parks(page)).toEqual({ begun: 1, settled: 1 });
});

test('the pointer on „Parken“ starts the download, an opened card alone does not', async ({ page }) => {
  await card(page).click();
  await expect(page.getByRole('button', { name: 'Parken', exact: true })).toBeVisible();
  expect(await downloads(page)).toBe(0);
  await page.getByRole('button', { name: 'Parken', exact: true }).hover();
  expect(await downloads(page)).toBe(1);
});

test('dragging over the loading Parkplatz starts the download before drop', async ({ page }) => {
  await dragPointer(page, card(page), page.getByRole('button', { name: 'Parkplatz' }), {
    beforeRelease: async () => {
      await expect.poll(() => downloads(page)).toBe(1);
      await arrive(page, true);
    },
  });
  await expect(form(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expectCardBack(page, 1);
});

test('a refused drag restores the visit and retries the same draft once with undo', async ({ page }) => {
  await page.evaluate(() => {
    window.uiContractManualEntryButton.held = false;
  });
  await dragPointer(page, card(page), page.getByRole('button', { name: 'Parkplatz' }));
  const dialog = form(page);
  await selectFromSearchable(page, dialog.locator('#parking-reason'), 'Material');
  await dialog.getByLabel('Notiz (optional)').fill('Ventil fehlt');
  await selectFromSearchable(page, dialog.locator('#parking-responsible'), 'Alex Test');
  await typeIntoDatePickerById(dialog, 'parking-review-date', '2026-10-01');
  const save = dialog.getByRole('button', { name: 'Kontext speichern' });
  const submitWhileHeld = async () => {
    await save.click();
    await expect(save).toBeDisabled();
    await dialog.locator('form').dispatchEvent('submit');
  };
  await submitWhileHeld();
  expect(await page.evaluate(() => window.calendarWriteContract.calls.length)).toBe(1);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'failure'));
  await expect(dialog).toContainText('Der Parkplatz-Kontext konnte nicht gespeichert werden.');
  await expect(page.getByLabel('Geparkt', { exact: true })).toHaveText('0');
  expect(await parks(page)).toEqual({ begun: 1, settled: 1 });
  await expect(dialog.getByRole('button', { name: 'Abbrechen', exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Notiz (optional)')).toHaveValue('Ventil fehlt');
  await page.evaluate(() => {
    window.uiContractRefuseParkRetry = true;
  });
  await save.click();
  await expect(
    visibleText(page, 'Interne Termine werden abgesagt oder verschoben, nicht geparkt.'),
  ).toBeVisible();
  expect(await page.evaluate(() => window.calendarWriteContract.calls.length)).toBe(1);
  expect(await parks(page)).toEqual({ begun: 1, settled: 1 });
  await page.evaluate(() => {
    window.uiContractRefuseParkRetry = false;
  });
  await submitWhileHeld();
  const calls = await page.evaluate(() => window.calendarWriteContract.calls);
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
  await expect(page.getByLabel('Geparkt', { exact: true })).toHaveText('1');
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'success'));
  await expect.poll(() => page.evaluate(() => window.uiContractAnswerContexts !== undefined)).toBe(true);
  await page.evaluate(() => window.uiContractAnswerContexts?.());
  await expect(page.getByRole('button', { name: 'Rückgängig', exact: true })).toBeVisible();
  expect(await parks(page)).toEqual({ begun: 2, settled: 2 });
});
