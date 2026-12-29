import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { catalogRow, packageUnconfirmedLayer, packageUnconfirmedRows } from './leistungspakete-markers';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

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

for (const width of [375, 1280]) {
  test(`a Textbaustein appears once when its page read lands before the save answer at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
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
  });

  test(`a refused new Textbaustein takes its pending row back and keeps the typed text at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await createTextBlock(page);
    await expect(newRow(page)).toBeVisible();
    await answerHeldWrite(page, 'save_failed');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toContainText(
      'Der Textbaustein konnte nicht gespeichert werden.',
    );
    await expect(dialog.getByRole('textbox', { name: 'Name', exact: false })).toHaveValue(
      'Einleitung Wartung',
    );
    await expect(newRow(page)).toHaveCount(0);
    await expect(packageUnconfirmedRows(page)).toHaveCount(0);
  });
}

test("a press on the actions cell's padding opens the row, while its menu stays at the cell's end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTextBlocks(page);
  const row = page.getByRole('row').filter({ hasText: 'Schluss Standard' });
  const menuName = { name: 'Aktionen öffnen', exact: true } as const;
  const cell = row.getByRole('cell').filter({ has: page.getByRole('button', menuName) });
  const menu = cell.getByRole('button', menuName);
  const [cellBox, menuBox, inset] = await Promise.all([
    cell.boundingBox(),
    menu.boundingBox(),
    cell.evaluate((element) => parseFloat(getComputedStyle(element).paddingRight)),
  ]);
  if (!cellBox || !menuBox) throw new Error('The actions cell and its menu are rendered.');
  expect(cellBox.x + cellBox.width - (menuBox.x + menuBox.width)).toBeCloseTo(inset, 0);
  await menu.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await cell.click({ position: { x: 2, y: cellBox.height / 2 } });
  await expect(page.getByRole('dialog', { name: 'Textbaustein bearbeiten' })).toBeVisible();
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

test('from 1536 px the preview shows the whole text with its line breaks and gives the focus back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openTextBlocks(page);
  const pane = page.getByRole('complementary');
  await expect(pane.getByRole('heading', { name: 'Schluss Standard' })).toBeVisible();
  expect(await pane.getByText('Wir freuen uns').innerText()).toBe(
    'Wir freuen uns auf Ihren Auftrag.\n\nMit freundlichen Grüßen',
  );
  await pane.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Textbaustein bearbeiten' })).toBeVisible();
  await page.keyboard.press('Escape');
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Vorschau: Schluss Standard, Schluss' })).toBeFocused();
});

test('„Textbaustein anlegen“ is hidden while the list failed to load', async ({ page }) => {
  await openTextBlocks(page);
  const create = page.getByRole('button', { name: 'Textbaustein anlegen', exact: true });
  await expect(create).toBeVisible();
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?q=neue&fehler=1'));
  await expect(page.getByRole('alert').getByText('Textbausteine konnten nicht geladen werden')).toBeVisible();
  await expect(create).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Textbausteine durchsuchen' })).toBeEditable();
});

test('the phone shows every filter option whole, centred in its row and apart from the button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openTextBlocks(page);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  const options = sheet.getByRole('radio');
  await expect(options).toHaveCount(6);
  await expect(sheet.getByRole('radio', { name: 'Positionstext', exact: true })).toBeInViewport({ ratio: 1 });
  const places = await options.evaluateAll((radios) =>
    radios.map((radio) => {
      const mark = radio.getBoundingClientRect();
      const row = radio.closest('label')?.getBoundingClientRect() ?? new DOMRect();
      return { offset: (mark.top + mark.bottom - row.top - row.bottom) / 2, bottom: mark.bottom };
    }),
  );
  for (const { offset } of places) expect(offset).toBeCloseTo(0, 0);
  const button = await sheet.getByRole('button', { name: 'Ergebnisse anzeigen' }).boundingBox();
  // Half of the 44 px row under the mark, and the sheet's 16 px gap.
  expect((button?.y ?? 0) - (places.at(-1)?.bottom ?? 0)).toBeGreaterThanOrEqual(28);
  expect(await sheet.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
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

test('a pending text block stays out of the archive even before the answer', async ({ page }) => {
  await createTextBlock(page);
  await expect(newRow(page)).toBeVisible();
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?ansicht=archiviert'));
  await expect(visibleText(page, 'Du hast noch keinen Textbaustein archiviert.', true)).toBeVisible();
  await expect(newRow(page)).toHaveCount(0);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(newRow(page)).toHaveCount(0);
  await expect(packageUnconfirmedLayer(page)).not.toHaveAttribute('data-unconfirmed-layer');
});
