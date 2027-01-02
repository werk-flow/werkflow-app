import { ANSWER_LOST } from '@werkflow/copy/action-messages';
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

test('a lost follow-up save keeps the draft and retries the same key until the text changes', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  await page.getByRole('button', { name: 'Nachfassaktion anlegen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Nachfassaktion anlegen' });
  const title = dialog.getByLabel('Titel');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await title.fill('Morgen zurückrufen');
  await save.click();
  await expectHeldWrite(page, 'create-follow-up');
  await answerHeldWrite(page, 'transport');
  await expect(dialog.getByRole('alert')).toHaveText(ANSWER_LOST);
  await expect(title).toHaveValue('Morgen zurückrufen');
  await save.click();
  await expectHeldWrite(page, 'create-follow-up', 'create-follow-up');
  await answerHeldWrite(page, 'create_failed');
  await expect(dialog.getByRole('alert')).toHaveText('Die Nachfassaktion konnte nicht gespeichert werden.');
  await title.fill('Freigabe für Haus 6 einholen');
  await save.click();
  await expectHeldWrite(page, 'create-follow-up', 'create-follow-up', 'create-follow-up');
  const [first, retry, changed] = await page.evaluate(() =>
    window.uiContractWrites.calls.map(({ input }): unknown => (Array.isArray(input) ? input[2] : null)),
  );
  expect(first).toEqual(expect.any(String));
  expect(retry).toBe(first);
  expect(changed).toEqual(expect.any(String));
  expect(changed).not.toBe(first);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
});

test('a lost follow-up edit shows the failure beside the draft', async ({ page }) => {
  const { dialog } = await openFollowUpEditor(page);
  const note = dialog.getByLabel('Notiz');
  await note.fill('Morgen zurückrufen');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-follow-up');
  await answerHeldWrite(page, 'transport');
  await expect(dialog.getByRole('alert')).toHaveText(ANSWER_LOST);
  await expect(note).toHaveValue('Morgen zurückrufen');
});

test('a lost completion shows an error banner and releases the follow-up for another press', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const complete = page.getByRole('button', { name: 'Nächsten Schritt erledigen' });
  await complete.click();
  await expectHeldWrite(page, 'transition-follow-up');
  await answerHeldWrite(page, 'transport');
  await expect(page.getByRole('alert').filter({ hasText: ANSWER_LOST })).toBeVisible();
  await complete.click();
  await expectHeldWrite(page, 'transition-follow-up', 'transition-follow-up');
  await answerHeldWrite(page, null);
});

test('the customer page lists its invoices, links to all of them and keeps a failed read apart', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const record = page.getByRole('group', { name: 'Geladene Arbeit' });
  // The name holds the status and the amount: they tell two drafts without a number apart.
  const row = record.getByRole('link', { name: /RE-2037-011.*Ausgestellt.*1\.234,56/ });
  await expect(row).toContainText('Rechnung an Hausverwaltung Lindenhof GmbH');
  await expect(record.getByRole('link', { name: 'Alle 6 Rechnungen anzeigen' })).toHaveAttribute(
    'href',
    '/rechnungen?kunde=10000000-0000-4000-8000-000000000003',
  );
  const toggle = page.getByRole('button', { name: 'Rechnungen umschalten' });
  const retry = record.getByRole('button', { name: 'Erneut versuchen' });
  // A failed refresh keeps the rows and offers the retry; an empty answer says so.
  await toggle.click();
  await expect(row).toBeVisible();
  await expect(retry).toHaveCount(1);
  await toggle.click();
  await expect(retry).toHaveCount(0);
  await expect(visibleText(record, 'Für diesen Kunden gibt es noch keine Rechnung.')).toBeVisible();
});
