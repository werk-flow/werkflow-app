import { expect, test, type Page } from '@playwright/test';
import { catalogRow, packageUnconfirmedLayer, packageUnconfirmedRows } from './leistungspakete-markers';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Textbaustein anlegen“ (docs/features/commercial-and-finance.md): the new
// Textbaustein shows as a pending row while its save runs, stays marked until
// the next read carries it, and a refused save takes the row back while the
// dialog keeps the typed text with the reason.

async function createTextBlock(page: Page): Promise<void> {
  await openContractFixture(page, 'textbausteine', { stylesheet: true });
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
    const surface = page.getByRole('main', { includeHidden: true });
    // Deliver the authoritative read while the pending dialog still blocks pointer input.
    await surface.getByText('Gespeicherten Stand lesen', { exact: true }).dispatchEvent('click');
    await expect(surface.getByText('3 Textbausteine', { exact: true })).toBeVisible();
    await expectHeldWrite(page, 'save-text-block');
    await answerHeldWrite(page, null);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(newRow(page)).toHaveCount(1);
    await expect(surface.getByText('2 Textbausteine', { exact: true })).toBeVisible();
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
  await openContractFixture(page, 'textbausteine', { stylesheet: true });
  const row = page.getByRole('row').filter({ hasText: 'Schluss Standard' });
  const menuName = { name: 'Aktionen öffnen', exact: true } as const;
  const cell = row.getByRole('cell').filter({ has: page.getByRole('button', menuName) });
  const menu = cell.getByRole('button', menuName);
  const [cellBox, menuBox] = await Promise.all([cell.boundingBox(), menu.boundingBox()]);
  if (!cellBox || !menuBox) throw new Error('The actions cell and its menu are rendered.');
  expect(cellBox.x + cellBox.width - (menuBox.x + menuBox.width)).toBeLessThanOrEqual(8);
  await menu.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await cell.click({ position: { x: 2, y: cellBox.height / 2 } });
  await expect(page.getByRole('dialog', { name: 'Textbaustein bearbeiten' })).toBeVisible();
});
