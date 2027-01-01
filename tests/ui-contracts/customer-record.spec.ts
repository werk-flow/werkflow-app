import { expect, test, type Locator, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

test('a failed customer read keeps the open follow-up and its draft through recovery', async ({ page }) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  await page.getByRole('button', { name: 'Nächsten Schritt bearbeiten' }).click();
  const draft = page.getByRole('dialog').getByLabel('Notiz');
  await draft.fill('Morgen zurückrufen');
  const toggle = page.getByRole('button', { name: 'Kundendaten umschalten', includeHidden: true });
  await toggle.dispatchEvent('click');
  const record = page.getByRole('group', { name: 'Geladene Arbeit', includeHidden: true });
  await expect(record.locator('[data-slot="stale-content"]')).toHaveAttribute('inert', '');
  await expect(draft).toHaveValue('Morgen zurückrufen');
  await toggle.dispatchEvent('click');
  await expect(record.locator('[data-slot="stale-content"]')).toHaveCount(0);
  await expect(draft).toHaveValue('Morgen zurückrufen');
});

test('a failed refresh of an empty request list offers a retry until the next successful read', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const toggle = page.getByRole('button', { name: 'Anfragen umschalten' });
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toHaveCount(0);
  await toggle.click();
  await retry.click();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
  await toggle.click();
  await expect(retry).toHaveCount(0);
});

test('a visit change still refreshes a job retained after a failed work read', async ({ page }) => {
  await page.clock.install();
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  await page.getByRole('button', { name: 'Arbeitsdaten umschalten' }).click();
  await page.evaluate(() =>
    window.calendarContract.emit('planning_occurrences', { id: 'visit', job_id: '1' }),
  );
  await page.clock.runFor(250);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
});

/** Opens the follow-up whose owner lost access. */
async function openFollowUpEditor(page: Page): Promise<{ dialog: Locator; owner: Locator }> {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  await page.getByRole('button', { name: 'Zugang umschalten' }).click();
  await expect(visibleText(page, 'Neu zuweisen')).toBeVisible();
  await page.getByRole('button', { name: 'Nächsten Schritt bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nachfassaktion bearbeiten' });
  return { dialog, owner: dialog.getByRole('combobox', { name: 'Zuständig' }) };
}

test('an owner without access stays named, is not offered and keeps the follow-up when another field changes', async ({
  page,
}) => {
  const { dialog, owner } = await openFollowUpEditor(page);
  await expect(owner).toHaveText('Sabine Kirsch');
  await owner.click();
  await expect(page.getByRole('option')).toHaveText(['Jana Weber']);
  await page.keyboard.press('Escape');

  await dialog.getByRole('textbox', { name: 'Titel' }).fill('Freigabe für Haus 6 einholen');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-follow-up');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject([
    expect.any(String),
    'todo',
    { title: 'Freigabe für Haus 6 einholen', ownerUserId: 'contract-admin' },
  ]);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
});

test('a new owner who lost access before the save is refused by reason and the dialog keeps the input', async ({
  page,
}) => {
  const { dialog, owner } = await openFollowUpEditor(page);
  await dialog.getByRole('textbox', { name: 'Titel' }).fill('Freigabe für Haus 6 einholen');
  await owner.click();
  await page.getByRole('option', { name: 'Jana Weber' }).click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-follow-up');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject([
    expect.any(String),
    'todo',
    { title: 'Freigabe für Haus 6 einholen', ownerUserId: 'contract-office' },
  ]);
  await answerHeldWrite(page, 'owner_not_found');

  await expect(dialog.getByRole('alert')).toHaveText(
    'Diese Person kann aktuell nicht als zuständig ausgewählt werden. Wähle eine andere.',
  );
  await expect(dialog.getByRole('textbox', { name: 'Titel' })).toHaveValue('Freigabe für Haus 6 einholen');
  await expect(owner).toHaveText('Jana Weber');
});
