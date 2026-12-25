import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openContractFixture(page, 'return-focus', { stylesheet: true });
});

const block = (page: Page, day: string, time: RegExp) =>
  page.getByRole('region', { name: day }).getByRole('button', { name: time });

/** Opens the block's dialog from the keyboard, presses one of its buttons and waits until it is gone. */
async function answerDialog(page: Page, time: RegExp, answer: string) {
  await block(page, 'Dienstag', time).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Eintrag' });
  await dialog.getByRole('button', { name: answer, exact: true }).press('Enter');
  await expect(dialog).toBeHidden();
}

async function refresh(page: Page) {
  await page.evaluate(() => window.returnFocusRefresh?.());
}

for (const [place, deleted, neighbour] of [
  ['the next block', /06:00/, /08:00/],
  ['the block before it when only a text field follows', /10:00/, /08:00/],
] as const) {
  test(`a time block deleted by the refresh after its dialog closed hands the focus to ${place}`, async ({
    page,
  }) => {
    await answerDialog(page, deleted, 'Löschen');
    await expect(block(page, 'Dienstag', deleted)).toBeFocused();
    await refresh(page);
    await expect(block(page, 'Dienstag', deleted)).toHaveCount(0);
    await expect(block(page, 'Dienstag', neighbour)).toBeFocused();
  });
}

test('a time block that is gone before its dialog closes hands the focus to the next block', async ({
  page,
}) => {
  await answerDialog(page, /08:00/, 'Sofort löschen');
  await expect(block(page, 'Dienstag', /10:00/)).toBeFocused();
});

test('a time block moved to another day takes the focus along', async ({ page }) => {
  await answerDialog(page, /08:00/, 'Auf Mittwoch legen');
  await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
  await refresh(page);
  await expect(block(page, 'Mittwoch', /08:00/)).toBeFocused();
});

test('a deletion that arrives after the user moved on leaves the focus where they put it', async ({
  page,
}) => {
  await answerDialog(page, /08:00/, 'Löschen');
  await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
  const chosen = page.getByRole('button', { name: 'Davor' });
  await chosen.focus();
  await refresh(page);
  await expect(block(page, 'Dienstag', /08:00/)).toHaveCount(0);
  await expect(chosen).toBeFocused();
});

for (const [change, answer] of [
  ['before the refresh removes the block', 'Löschen'],
  ['while the return waits for a block that is gone', 'Sofort löschen'],
] as const) {
  test(`a tap on an empty spot ${change} keeps the focus from jumping`, async ({ page }) => {
    await page.clock.install();
    await answerDialog(page, /08:00/, answer);
    if (answer === 'Löschen') await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
    await page.getByRole('heading', { name: 'Komponentenverträge' }).click();
    if (answer === 'Löschen') await refresh(page);
    await expect(block(page, 'Dienstag', /08:00/)).toHaveCount(0);
    await page.clock.runFor(3_000);
    expect(
      await page.evaluate(() => document.activeElement === document.body),
      'The tapped page keeps the focus.',
    ).toBe(true);
  });
}

test('a list that turned from table to stacked rows behind a dialog returns the focus to the stacked row', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Tabellenzeile öffnen' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Zeile' });
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Listenzeile öffnen' })).toBeFocused();
});
