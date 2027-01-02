import { expect, test, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite } from './open-fixture';
import { openRequest, refreshRequest } from './request-record-page';

async function edit(page: Page) {
  const editButton = page.getByRole('button', { name: 'Bearbeiten', exact: true });
  if (await editButton.isVisible()) await editButton.click();
  else {
    await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  }
  return page.getByRole('dialog', { name: 'Anfrage bearbeiten' });
}

test('saving only the summary omits hidden caller fields and both untouched Berlin times', async ({
  page,
}) => {
  await openRequest(page, { read: 'customer', stylesheet: true });
  const dialog = await edit(page);
  await expect(dialog.getByRole('group', { name: 'Eingangsdatum' })).toHaveAccessibleDescription(
    'Pflichtfeld',
  );
  await dialog.getByLabel('Anliegen').fill(' Kessel bleibt kalt ');
  await refreshRequest(page, 'changed-caller');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'updateClientRequest');
  await expect(dialog.getByRole('button', { name: 'Wird gespeichert…' })).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    requestId: 'contract-request',
    summary: 'Kessel bleibt kalt',
    expected: { summary: 'Heizung fällt aus' },
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(visibleText(page, 'Änderungen gespeichert.')).toBeVisible();
});

test('reverting an edit closes without a write or success, removing the callback clears it explicitly', async ({
  page,
}) => {
  await openRequest(page, { stylesheet: true });
  const dialog = await edit(page);
  await dialog.getByLabel('Anliegen').fill('Anderes');
  await dialog.getByLabel('Anliegen').fill('Heizung fällt aus ');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  await expect(textInDom(page, 'Änderungen gespeichert.')).toHaveCount(0);
  await edit(page);
  await dialog.getByRole('button', { name: 'Rückruf entfernen' }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'updateClientRequest');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    requestId: 'contract-request',
    callbackDueAt: null,
    expected: { callbackDueAt: '2026-10-01T10:00:00.000Z' },
  });
  await answerHeldWrite(page, null);
});

test('a responsible person who lost access meanwhile is named as the reason', async ({ page }) => {
  await openRequest(page, { stylesheet: true });
  const dialog = await edit(page);
  await dialog.getByLabel('Anliegen').fill('Kessel bleibt kalt');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'updateClientRequest');
  await answerHeldWrite(page, 'assignee_not_found');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Diese Person kann aktuell nicht als zuständig ausgewählt werden. Wähle eine andere.',
  );
  await expect(dialog.getByLabel('Anliegen')).toHaveValue('Kessel bleibt kalt');
});

for (const width of [375, 1280]) {
  test(`at ${width} px a conflict keeps the draft until reopening with the latest caller`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openRequest(page, { stylesheet: true });
    const dialog = await edit(page);
    const caller = dialog.getByRole('textbox', { name: 'Name', exact: true });
    await caller.fill('Ines Beispiel');
    await refreshRequest(page, 'customer');
    await expect(caller).toHaveValue('Ines Beispiel');
    await refreshRequest(page, 'caller');
    await page.evaluate(() => {
      window.uiContractRequestRead = 'changed-caller';
    });
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expectHeldWrite(page, 'updateClientRequest');
    await answerHeldWrite(page, 'stale_request');
    await expect(dialog.getByRole('alert')).toHaveText(
      'Die Anfrage hat sich inzwischen geändert. Kopiere deine Änderungen und öffne die Anfrage erneut.',
    );
    await expect(caller).toHaveValue('Ines Beispiel');
    await expect(textInDom(page, 'Änderungen gespeichert.')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expectHeldWrite(page, 'updateClientRequest', 'updateClientRequest');
    expect(await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input))).toEqual(
      Array(2).fill({
        requestId: 'contract-request',
        callerName: 'Ines Beispiel',
        expected: { callerName: 'Ines Imhof' },
      }),
    );
    await answerHeldWrite(page, 'stale_request');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await edit(page);
    await expect(caller).toHaveValue('Bernd Beispiel');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
  });
}
