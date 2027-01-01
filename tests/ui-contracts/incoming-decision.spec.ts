import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture, answerHeldWrite, expectHeldWrite, nextStepPanel } from './open-fixture';

async function open(page: Page, mode: Window['recordMode'] = 'clean') {
  await page.addInitScript((value) => {
    window.recordMode = value;
  }, mode);
  await openContractFixture(page, 'incoming-record', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: mode === 'standard' ? 'Haustechnik Sonnenberg' : 'Handel Nord',
  });
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const calls = (page: Page) => page.evaluate(() => window.uiContractWrites.calls);

test('a double press approves once and its second click cannot follow the replacement action', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-01T10:00:00Z') });
  await open(page);
  const approve = button(page, 'Freigeben');
  await approve.dblclick();
  await expectHeldWrite(page, 'approve');
  await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
  await expect(button(page, 'Skonto bis bearbeiten')).toHaveCount(0);
  await expect(approve).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('main').getByText('Zu prüfen', { exact: true })).toBeVisible();
  await page.clock.pauseAt(new Date('2026-12-01T10:01:00Z'));
  await answerHeldWrite(page, null);
  const next = button(page, 'Nächste prüfen');
  await expect(next).toBeVisible();
  await expect(nextStepPanel(page)).toContainText('Noch 8 Rechnungen zu prüfen');
  await next.click();
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([]);
  await expect(page.getByRole('alert').getByText('Die Rechnung NL-204518 ist freigegeben.')).toBeVisible();
  await page.clock.runFor(750);
  await next.click();
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/rechnungen/eingang/40000000-0000-4000-8000-000000000002',
  ]);
  expect(await calls(page)).toHaveLength(1);
});

test('a transport failure retries the displayed version with its original attempt', async ({ page }) => {
  await open(page);
  const approve = button(page, 'Freigeben');
  await approve.click();
  await expectHeldWrite(page, 'approve');
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('alert').getByText(/konnte den Vorgang nicht bestätigen/)).toBeVisible();
  await approve.click();
  await expectHeldWrite(page, 'approve', 'approve');
  const [first, retry] = await calls(page);
  expect(first?.input).toMatchObject({ version: 2, attemptKey: expect.any(String) });
  expect(retry).toEqual(first);
  await answerHeldWrite(page, null);
});

test('a dispute keeps its reason through a conflict and requires another look at the new version', async ({
  page,
}) => {
  await open(page);
  const label = 'Als strittig markieren';
  await button(page, label).click();
  const dialog = page.getByRole('dialog');
  const submit = dialog.getByRole('button', { name: label });
  const reason = dialog.getByRole('textbox', { name: 'Grund' });
  await submit.click();
  await expect(reason).toBeFocused();
  await expect(dialog).toContainText('Der Grund fehlt');
  await reason.fill('Falsche Menge');
  await page.evaluate(() => {
    window.invoiceRevision = 3;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await submit.click();
  await expectHeldWrite(page, 'dispute');
  expect((await calls(page))[0]?.input).toMatchObject({ version: 2, reason: 'Falsche Menge' });
  await answerHeldWrite(page, 'stale_version');
  await expect(dialog).toContainText('Jemand hat die Rechnung geändert');
  await expect(reason).toHaveValue('Falsche Menge');
  await dialog.getByRole('button', { name: 'Rechnung prüfen' }).click();
  await button(page, label).click();
  await expect(reason).toHaveValue('Falsche Menge');
  await submit.click();
  await expectHeldWrite(page, 'dispute', 'dispute');
  expect((await calls(page))[1]?.input).toMatchObject({ version: 4, reason: 'Falsche Menge' });
  await answerHeldWrite(page, null);
  await expect(nextStepPanel(page)).toContainText('Noch 8 Rechnungen');
  await expect(button(page, 'Freigeben')).toHaveCount(0);
  await hideInvoice(page, true);
  await expect(nextStepPanel(page)).toBeHidden();
  await hideInvoice(page, false);
  await expect(button(page, 'Freigeben')).toBeVisible();
  await expect(nextStepPanel(page)).toContainText('Falsche Menge');
});

async function hideInvoice(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    window.invoiceHidden = value;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, hidden);
}

test('a dispute confirmed after leaving does not replace the reason on return', async ({ page }) => {
  await open(page);
  const label = 'Als strittig markieren';
  await button(page, label).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Falsche Menge');
  await dialog.getByRole('button', { name: label }).click();
  await expectHeldWrite(page, 'dispute');
  await hideInvoice(page, true);
  await expect(nextStepPanel(page)).toBeHidden();
  await answerHeldWrite(page, null);
  await hideInvoice(page, false);
  await expect(nextStepPanel(page)).toContainText('Falsche Menge');
  await expect(button(page, 'Freigeben')).toBeEnabled();
});

test('a disputed revisit offers approval, rejection and reopening without a second dispute', async ({
  page,
}) => {
  await open(page, 'disputed');
  await expect(nextStepPanel(page)).toContainText('Klärung mit dem Lieferanten');
  await expect(nextStepPanel(page)).toContainText('Falsche Menge');
  await expect(button(page, 'Freigeben')).toBeVisible();
  await expect(button(page, 'Als strittig markieren')).toHaveCount(0);
  await button(page, 'Ablehnen').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Nie bestellt');
  await dialog.getByRole('button', { name: 'Ablehnen' }).click();
  await expectHeldWrite(page, 'reject');
  await answerHeldWrite(page, null);
  await expect(nextStepPanel(page)).toContainText('Noch 1 Rechnung zu prüfen');
  const startReopening = async () => {
    await button(page, 'Weitere Aktionen').click();
    await page.getByRole('menuitem', { name: 'Wieder öffnen' }).click();
  };
  await startReopening();
  await dialog.getByRole('textbox').fill('Irrtum');
  const reopen = dialog.getByRole('button', { name: 'Wieder öffnen' });
  await reopen.click();
  const writes: [string, ...string[]] = ['reject', 'reopen'];
  for (const [code, text] of [
    ['credit_note_in_use', 'Diese Gutschrift ist einer Rechnung zugeordnet.'],
    ['credit_still_expected', 'oder es wurde bereits eine zugeordnet.'],
  ] as const) {
    await expectHeldWrite(page, ...writes);
    await answerHeldWrite(page, code);
    await expect(dialog).toContainText(text);
    // The page comes first: the same attempt would fail again. The reason stays.
    await dialog.getByRole('button', { name: 'Rechnung prüfen' }).click();
    await startReopening();
    await expect(dialog.getByRole('textbox')).toHaveValue('Irrtum');
    await reopen.click();
    writes.push('reopen');
  }
  await expectHeldWrite(page, ...writes);
  await answerHeldWrite(page, null);
  await expect(button(page, 'Freigeben')).toBeVisible();
});

test('a missing supplier offers assignment, dispute and rejection, then no card for an empty queue', async ({
  page,
}) => {
  await open(page, 'standard');
  await expect(page.getByRole('main').getByText('Noch nicht zugeordnet')).toBeVisible();
  await expect(button(page, 'Lieferant zuordnen')).toBeVisible();
  await expect(button(page, 'Als strittig markieren')).toBeVisible();
  await button(page, 'Ablehnen').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Nie bestellt');
  await dialog.getByRole('button', { name: 'Ablehnen' }).click();
  await expectHeldWrite(page, 'reject');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('main').getByText('Abgelehnt', { exact: true })).toBeVisible();
  await expect(nextStepPanel(page)).toHaveCount(0);
});

test('the Skonto day appears immediately, rolls back with a refusal and answers only its finding on save', async ({
  page,
}) => {
  await open(page, 'skonto');
  const facts = page.getByRole('main').locator('[data-pattern-region="facts"]');
  await expect(facts.getByRole('button', { name: /bearbeiten/ })).toHaveCount(0);
  await expect(facts).toContainText('Skonto bis');
  await page
    .getByRole('main')
    .locator('[data-pattern-region="main"]')
    .getByRole('button', { name: 'Skonto bis bearbeiten' })
    .click();
  await expect(button(page, 'Speichern')).toBeVisible();
  await page.keyboard.type('03012027');
  await button(page, 'Speichern').click();
  await expectHeldWrite(page, 'day');
  await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
  await expect(facts).toContainText('03.01.2027');
  await answerHeldWrite(page, 'invalid_input');
  await expect(facts).not.toContainText('03.01.2027');
  await expect(page.getByRole('main').getByText(/Angaben sind unvollständig/)).toBeVisible();
  await button(page, 'Speichern').click();
  await expectHeldWrite(page, 'day', 'day');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('main').getByText(/Auf der Rechnung steht Skonto/)).toHaveCount(0);
  await expect(nextStepPanel(page)).toContainText('Mit Skonto bis 03.01.2027');
  await expect(facts.getByRole('button', { name: /bearbeiten/ })).toHaveCount(1);
  await facts.getByRole('button', { name: 'Skonto bis bearbeiten' }).click();
  await expect(button(page, 'Speichern')).toBeVisible();
  await button(page, 'Leeren').click();
  await button(page, 'Speichern').click();
  await expectHeldWrite(page, 'day', 'day', 'day');
  expect((await calls(page))[2]?.input).toMatchObject({ day: null, version: 3 });
  await answerHeldWrite(page, null);
  await expect(page.getByRole('main').getByText(/Auf der Rechnung steht Skonto/)).toBeVisible();
});

test('a repeated Skonto save closes at once when the lost first answer is already on screen', async ({
  page,
}) => {
  await open(page, 'skonto');
  await button(page, 'Skonto bis bearbeiten').click();
  await expect(button(page, 'Speichern')).toBeVisible();
  await page.keyboard.type('03012027');
  await button(page, 'Speichern').click();
  await expectHeldWrite(page, 'day');
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('main')).toContainText('konnte den Vorgang nicht bestätigen');
  await page.evaluate(() => {
    window.invoiceRevision = 3;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(button(page, 'Speichern')).toBeVisible();
  await button(page, 'Speichern').click();
  await expectHeldWrite(page, 'day', 'day');
  const [first, retry] = await calls(page);
  expect(retry).toEqual(first);
  await answerHeldWrite(page, 'replayed');
  await expect(button(page, 'Speichern')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an open Skonto editor never overwrites a newer deadline on refresh', async ({ page }) => {
  await page.addInitScript(() => {
    window.invoiceDay = '2027-01-03';
  });
  await open(page, 'skonto');
  const pencil = button(page, 'Skonto bis bearbeiten');
  await pencil.click();
  await expect(button(page, 'Speichern')).toBeVisible();
  await page.keyboard.type('05012027');
  await page.evaluate(() => {
    window.invoiceRevision = 3;
    window.invoiceDay = '2027-01-08';
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(nextStepPanel(page)).toContainText('08.01.2027');
  await button(page, 'Speichern').click();
  await expectHeldWrite(page, 'day');
  expect((await calls(page))[0]?.input).toMatchObject({ day: '2027-01-05', version: 2 });
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('main')).toContainText('Jemand hat die Rechnung geändert');
  await button(page, 'Abbrechen').click();
  await expect(page.getByRole('main').locator('[data-pattern-region="facts"]')).toContainText('08.01.2027');
});

test('a Skonto refusal stays visible after the competing date removes its finding', async ({ page }) => {
  await open(page, 'skonto');
  await button(page, 'Skonto bis bearbeiten').click();
  await expect(button(page, 'Speichern')).toBeVisible();
  await page.keyboard.type('05012027');
  await button(page, 'Speichern').click();
  await expectHeldWrite(page, 'day');
  await page.evaluate(() => {
    window.invoiceDay = '2027-01-08';
  });
  await answerHeldWrite(page, 'stale_version');
  await expect(nextStepPanel(page)).toContainText('08.01.2027');
  await expect(page.getByRole('main').getByText(/Auf der Rechnung steht Skonto/)).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('05.01.2027');
  await expect(page.getByRole('alert')).toContainText('nicht gespeichert');
});
