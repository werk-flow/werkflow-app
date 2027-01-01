import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { catalogRow, packageUnconfirmedLayer, packageUnconfirmedRows } from './leistungspakete-markers';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { expectReadable } from './readable';

// „Textbaustein anlegen“ (docs/features/commercial-and-finance.md): the new
// Textbaustein shows as a pending row while its save runs, stays marked until
// the next read carries it, and a refused save takes the row back while the
// dialog keeps the typed text with the reason.

const openTextBlocks = (page: Page) =>
  openContractFixture(page, 'textbausteine', { stylesheet: true, heading: 'Textbausteine' });

async function createTextBlock(page: Page): Promise<void> {
  await openTextBlocks(page);
  await page.getByRole('button', { name: 'Textbaustein anlegen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Name', exact: false }).fill('Einleitung Wartung');
  await dialog.getByRole('textbox', { name: 'Text', exact: false }).fill('Vielen Dank für Ihre Anfrage.');
  await dialog.getByRole('button', { name: 'Textbaustein anlegen', exact: true }).click();
  await expectHeldWrite(page, 'save-text-block');
}

function newRow(page: Page) {
  return page
    .getByRole('button', { name: 'Einleitung Wartung', exact: true, includeHidden: true })
    .filter({ visible: true });
}

test('a Textbaustein appears once when its page read lands before the save answer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await createTextBlock(page);
  await expect(newRow(page)).toHaveCount(1);
  // Deliver the authoritative read while the pending dialog still blocks pointer input.
  await page
    .getByRole('button', { name: 'Gespeicherten Stand lesen', includeHidden: true })
    .dispatchEvent('click');
  await expect(visibleText(page, '3 Textbausteine', true)).toBeVisible();
  await expectHeldWrite(page, 'save-text-block');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(newRow(page)).toHaveCount(1);
  await expect(visibleText(page, '2 Textbausteine', true)).toBeVisible();
  await expect(packageUnconfirmedRows(page)).toHaveCount(0);
  await expect(packageUnconfirmedLayer(page)).not.toHaveAttribute('data-unconfirmed-layer');
  await expect(
    catalogRow(page, 'Einleitung Wartung').getByRole('button', { name: 'Aktionen öffnen', exact: true }),
  ).toBeEnabled();
});

for (const width of [375, 1280]) {
  test(`a new Textbaustein shows a pending row before the answer and confirms on the next read at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await createTextBlock(page);
    await expect(newRow(page)).toBeVisible();
    await expect(packageUnconfirmedRows(page).filter({ visible: true })).toHaveCount(1);
    await answerHeldWrite(page, null);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(packageUnconfirmedRows(page).filter({ visible: true })).toHaveCount(1);
    await expect(newRow(page)).toHaveCount(1);
    await expect(packageUnconfirmedLayer(page)).toHaveAttribute('data-unconfirmed-layer');
    // Simulate the incoming read even while the success banner covers the fixture control.
    await page.getByRole('button', { name: 'Gespeicherten Stand lesen' }).dispatchEvent('click');
    await expect(newRow(page)).toBeVisible();
    await expect(packageUnconfirmedRows(page)).toHaveCount(0);
    await expect(newRow(page)).toHaveCount(1);
    await expect(packageUnconfirmedLayer(page)).not.toHaveAttribute('data-unconfirmed-layer');
    if (width === 375)
      await expect(
        catalogRow(page, 'Einleitung Wartung').getByRole('button', { name: 'Aktionen öffnen', exact: true }),
      ).toBeEnabled();
  });
}

test('a refused new Textbaustein takes its pending row back and keeps the typed text', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await createTextBlock(page);
  await expect(newRow(page)).toBeVisible();
  await answerHeldWrite(page, 'save_failed');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('Der Textbaustein konnte nicht gespeichert werden.');
  await expect(dialog.getByRole('textbox', { name: 'Name', exact: false })).toHaveValue('Einleitung Wartung');
  await expect(newRow(page)).toHaveCount(0);
  await expect(packageUnconfirmedRows(page)).toHaveCount(0);
});

test('an empty new Textbaustein names both missing fields and saves nothing until they are filled', async ({
  page,
}) => {
  await openTextBlocks(page);
  await page.getByRole('button', { name: 'Textbaustein anlegen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const name = dialog.getByRole('textbox', { name: 'Name', exact: false });
  const text = dialog.getByRole('textbox', { name: 'Text', exact: false });
  const save = dialog.getByRole('button', { name: 'Textbaustein anlegen', exact: true });
  await save.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription('Gib dem Textbaustein einen Namen.');
  await expect(text).toHaveAccessibleDescription('Schreib den Text, den der Baustein einfügt.');
  await expectReadable(dialog.getByText('Gib dem Textbaustein einen Namen.'));
  await expectReadable(dialog.getByText('Schreib den Text, den der Baustein einfügt.'));
  await name.fill('Einleitung Wartung');
  await text.fill('Vielen Dank für Ihre Anfrage.');
  await save.click();
  // The whole call history: the empty press wrote nothing.
  await expectHeldWrite(page, 'save-text-block');
});

test('the use narrows the list through the address, and a new Textbaustein starts with it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTextBlocks(page);
  await page.getByRole('button', { name: 'Verwendung: Alle' }).click();
  await page.getByRole('radio', { name: 'Schluss', exact: true }).click();
  const request = await page.evaluate(() => {
    const next = window.listNavigationContract.requests.pop() ?? '';
    window.listNavigationContract.commit(next);
    return next;
  });
  expect(new URL(request, 'https://werkflow.test').searchParams.get('art')).toBe('schluss');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Verwendung: Schluss', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verwendung: Schluss entfernen' })).toBeVisible();

  await page.getByRole('button', { name: 'Textbaustein anlegen', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByRole('combobox', { name: 'Verwendung', exact: false }),
  ).toHaveText('Schluss');
});

test('the preview shows every paragraph of a Textbaustein', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openTextBlocks(page);
  const body = page.getByRole('complementary').getByText('Wir freuen uns');
  await expect(body).toHaveText('Wir freuen uns auf Ihren Auftrag.\n\nMit freundlichen Grüßen');
  await expect(body).toBeInViewport({ ratio: 1 });
  // A clamped or cut off paragraph keeps its text and only hides it.
  const hidden = await body.evaluate((element) => ({
    below: element.scrollHeight - element.clientHeight,
    beside: element.scrollWidth - element.clientWidth,
  }));
  expect(hidden).toEqual({ below: 0, beside: 0 });
});

test('the new text preview waits for the saved version before editing again', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await createTextBlock(page);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Vorschau: Einleitung Wartung, Einleitung' }).click();
  const edit = page.getByRole('complementary').getByRole('button', { name: 'Bearbeiten' });
  await expect(edit).toBeDisabled();
  await expect(newRow(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Gespeicherten Stand lesen' }).dispatchEvent('click');
  await expect(edit).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await edit.click();
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Name' })).toHaveValue(
    'Einleitung Wartung',
  );
});

test('a saved text block beyond page one leaves the list on the first read', async ({ page }) => {
  await createTextBlock(page);
  await answerHeldWrite(page, null);
  await expect(newRow(page)).toBeVisible();
  await page.getByRole('button', { name: 'Volle Seite lesen' }).dispatchEvent('click');
  await expect(newRow(page)).toHaveCount(0);
  await expect(visibleText(page, '51 Textbausteine', true)).toBeVisible();
  await expect(packageUnconfirmedLayer(page)).not.toHaveAttribute('data-unconfirmed-layer');
});
