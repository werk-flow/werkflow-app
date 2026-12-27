import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openContractFixture(page, 'return-focus-month', { stylesheet: true });
});

const month = (page: Page) => page.getByRole('grid', { name: 'Monat' });
/** The „+" of a day, in the tab order before the day's entries. */
const plan = (page: Page, day: string) =>
  month(page).getByRole('button', { name: `Termin am ${day} planen`, exact: true });

/** Deletes the open entry from the keyboard and waits until its dialog is gone. */
async function deleteEntry(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Eintrag' });
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).press('Enter');
  await expect(dialog).toBeHidden();
}

async function refresh(page: Page) {
  await page.evaluate(() => window.returnFocusRefresh?.());
}

test('the only block of a month day hands the focus to the next tab stop, past the pointer-only day number', async ({
  page,
}) => {
  const block = month(page).getByRole('button', { name: /^Emil/ });
  await block.press('Enter');
  await deleteEntry(page);
  await expect(block).toBeFocused();
  await refresh(page);
  await expect(block).toHaveCount(0);
  await expect(plan(page, '10.9.')).toBeFocused();
});

test('a block deleted from the popover of „+1 mehr" hands the focus on when the button goes with it', async ({
  page,
}) => {
  const more = month(page).getByRole('button', { name: '+1 mehr' });
  await more.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: /^Dora/ }).press('Enter');
  await deleteEntry(page);
  await refresh(page);
  await expect(more).toHaveCount(0);
  await expect(plan(page, '9.9.')).toBeFocused();
});

test('a visit cancelled from its card popover hands the focus to the next tab stop', async ({ page }) => {
  const visit = month(page).getByRole('button', { name: /Wartung/ });
  await visit.press('Enter');
  await page.getByRole('button', { name: 'Termin bearbeiten' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Geplanten Termin bearbeiten' });
  await dialog.getByRole('button', { name: 'Termin absagen' }).press('Enter');
  await dialog.getByRole('textbox', { name: 'Begründung' }).fill('Der Kunde ist verreist.');
  await dialog.getByRole('button', { name: 'Status speichern' }).press('Enter');
  await expect.poll(() => page.evaluate(() => window.calendarWriteContract.calls.length)).toBe(1);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect(dialog).toBeHidden();
  await expect(visit).toBeFocused();
  await refresh(page);
  await expect(visit).toHaveCount(0);
  await expect(plan(page, '11.9.')).toBeFocused();
});
