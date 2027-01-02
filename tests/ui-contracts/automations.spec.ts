import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { visibleText } from '../golden/support/steps/shared';

// „Automationen“ (docs/features/automations.md): a press on a stage lists its customers in the same frame, dragging and the arrow keys
// move the chart without choosing one, and a new link leaves through the office's own apps.

const requests = (page: Page) => page.evaluate(() => window.listNavigationContract.requests);
const stage = (page: Page, name: string) => page.getByRole('button', { name }).filter({ visible: true });

async function open(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'automations', { stylesheet: true });
}

async function left(page: Page, name: string): Promise<number> {
  const box = await stage(page, name).boundingBox();
  if (!box) throw new Error(`The stage ${name} is rendered.`);
  return Math.round(box.x);
}

const answer = (page: Page, ...args: Parameters<typeof window.answerAutomationsStep>) =>
  page.evaluate((given) => window.answerAutomationsStep(...given), args);
/** The list under the chart: one section, which carries the step's name. */
const list = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const results = (page: Page) => page.getByRole('main').locator('[data-pattern-region="results"]');
const customers = (page: Page) => results(page).getByRole('group');
const placeholders = (page: Page) => results(page).locator('[data-slot="list-row"][data-skeleton]');

for (const width of [375, 1280])
  test(`a press on a step shows its own title, count and rows while the answer is held at ${width}px`, async ({
    page,
  }) => {
    await open(page, width);
    await expect(customers(page)).toHaveCount(2);

    // Not seen yet: its name and number, and the shape of its rows instead of another step's customers.
    await stage(page, 'Bereit 3 Kunden').click();
    await expect(stage(page, 'Bereit 3 Kunden')).toHaveAttribute('aria-pressed', 'true');
    await expect(list(page, 'Bereit')).toContainText(/^Bereit3/);
    await expect(list(page, 'Link gesendet')).toHaveCount(0);
    await expect(customers(page)).toHaveCount(0);
    await expect(placeholders(page)).toHaveCount(3);

    // Nobody stands in this one, which the number says already.
    await stage(page, 'Fotos da 0 Kunden').click();
    await expect(list(page, 'Fotos da')).toContainText('Kein Kunde in diesem Schritt');
    await expect(placeholders(page)).toHaveCount(0);
    expect(await requests(page)).toEqual(['/ui-contracts?schritt=bereit', '/ui-contracts?schritt=fotos']);

    await stage(page, 'Bereit 3 Kunden').click();
    await answer(page, 'bereit');
    await expect(customers(page)).toHaveCount(3);
    // The press has ended: the page itself marks the step it lists.
    await expect(stage(page, 'Bereit 3 Kunden')).toHaveAttribute('aria-pressed', 'true');
    await expect(stage(page, 'Link gesendet 2 Kunden')).toHaveAttribute('aria-pressed', 'false');

    // Seen before: its last rows at once, then the fresh ones.
    await stage(page, 'Link gesendet 2 Kunden').click();
    await expect(list(page, 'Link gesendet')).toContainText('Familie Oberländer');
    await expect(customers(page)).toHaveCount(2);
    await expect(placeholders(page)).toHaveCount(0);
    await answer(page, 'gesendet', { only: 'Renate Söllner' });
    await expect(customers(page)).toHaveCount(1);
  });

test('a step whose read fails says so, and one seen before keeps its customers; going back leaves no step behind', async ({
  page,
}) => {
  await open(page, 1280);
  await expect(list(page, 'Link gesendet')).toContainText('Familie Oberländer');
  await expect(stage(page, 'Link gesendet')).toHaveAccessibleName('Link gesendet 2 Kunden');
  await expect(stage(page, 'Link gesendet')).toHaveAttribute('aria-pressed', 'true');
  await expect(stage(page, 'Geöffnet')).toHaveAccessibleName('Geöffnet 1 Kunde');
  await stage(page, 'Bereit 3 Kunden').click();
  await expect(list(page, 'Bereit')).toBeVisible();
  // The browser's own way back ends the held press.
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts', true));
  await expect(list(page, 'Link gesendet')).toContainText('Renate Söllner');

  await stage(page, 'Bereit 3 Kunden').click();
  await answer(page, 'bereit');
  await expect(customers(page)).toHaveCount(3);
  await stage(page, 'Link gesendet 2 Kunden').click();
  await answer(page, 'gesendet', 'fails');
  await expect(visibleText(page, 'Die Kunden konnten nicht aktualisiert werden.')).toBeVisible();
  await expect(list(page, 'Link gesendet')).toContainText('Renate Söllner');

  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await stage(page, 'Geöffnet 1 Kunde').click();
  await answer(page, 'geoeffnet', 'fails');
  await expect(visibleText(page, 'Die Automationen konnten nicht geladen werden')).toBeVisible();
  await expect(customers(page)).toHaveCount(0);
});

test('dragging moves the chart and chooses no stage, the arrow keys move it too', async ({ page }) => {
  await open(page, 1280);
  const start = await left(page, 'Fotos da');
  await stage(page, 'Fotos da').hover();
  await page.mouse.down();
  const box = await stage(page, 'Fotos da').boundingBox();
  if (!box) throw new Error('The dragged stage is rendered.');
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 20, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => left(page, 'Fotos da')).toBe(start + 90);
  expect(await requests(page)).toEqual([]);

  await stage(page, 'Fotos da').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => left(page, 'Fotos da')).toBe(start + 50);
  await page.getByRole('button', { name: 'Zurück zur Mitte', exact: true }).click();
  await expect.poll(() => left(page, 'Fotos da')).toBe(start);

  // The next press on the same stage is a choice again.
  await stage(page, 'Fotos da').click();
  expect(await requests(page)).toEqual(['/ui-contracts?schritt=fotos']);
});

test('Tab to a stage that was moved out of sight brings the chart back', async ({ page }) => {
  await open(page, 1280);
  const top = async () => (await stage(page, 'Link gesendet').boundingBox())?.y;
  const start = await top();
  await stage(page, 'Link gesendet').focus();
  for (let press = 0; press < 5; press += 1) await page.keyboard.press('ArrowUp');
  await expect.poll(top).toBeLessThan(start ?? 0);
  await page.keyboard.press('Tab');
  await expect(stage(page, 'Geöffnet')).toBeFocused();
  await expect.poll(top).toBe(start);
});

test('a failed refresh keeps the customers and an open dialog, and can be tried again', async ({ page }) => {
  await open(page, 1280);
  await page.getByRole('button', { name: 'Neuer Link', exact: true }).filter({ visible: true }).click();
  const form = page.getByRole('dialog', { name: 'Neuer Link', exact: true });
  await form.getByRole('textbox', { name: 'Name' }).fill('Erika Beispiel');
  await page.evaluate(() => window.dispatchEvent(new Event('contract-automations-read-fails')));
  const notice = visibleText(page, 'Die Kunden konnten nicht aktualisiert werden. Bitte versuche es erneut.');
  await expect(notice).toBeVisible();
  await expect(form.getByRole('textbox', { name: 'Name' })).toHaveValue('Erika Beispiel');
  await expect(visibleText(page, 'Renate Söllner')).toBeVisible();
  await discardDialogEdits(page);
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(visibleText(page, 'Renate Söllner')).toBeVisible();
});

test('a new link and a reminder both put the focus on WhatsApp', async ({ page }) => {
  await open(page, 1280);
  const whatsApp = page.getByRole('link', { name: 'WhatsApp', exact: true });
  await page.getByRole('button', { name: 'Neuer Link', exact: true }).filter({ visible: true }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Erika Beispiel');
  await page.getByRole('button', { name: 'Link erstellen' }).click();
  await expectHeldWrite(page, 'create');
  await answerHeldWrite(page, null);
  await expect(whatsApp).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Erinnern' }).click();
  await expectHeldWrite(page, 'create', 'further-link');
  await answerHeldWrite(page, null);
  await expect(whatsApp).toBeFocused();
});

test('„Neuer Link“ keeps a refused name and number, then offers the finished message', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, 375);
  await page.getByRole('button', { name: 'Neuer Link', exact: true }).filter({ visible: true }).click();
  const form = page.getByRole('dialog', { name: 'Neuer Link', exact: true });
  await form.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await expect(form.getByText('Bitte gib einen Namen ein.')).toBeVisible();
  await form.getByRole('textbox', { name: 'Name' }).fill('Erika Beispiel');
  // A number nobody can be reached at is no recipient: the form keeps it and says so.
  await form.getByRole('textbox', { name: 'Handynummer' }).fill('01');
  await form.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await expect(form.getByText('Die Telefonnummer ist zu kurz. Prüf sie bitte noch mal.')).toBeVisible();
  await form.getByRole('textbox', { name: 'Handynummer' }).fill('0170/5550109');
  await form.getByRole('textbox', { name: 'Handynummer' }).press('Enter');
  await expectHeldWrite(page, 'create');
  await answerHeldWrite(page, 'too_many_attempts');
  await expect(form.getByRole('alert')).toContainText('in 24 Stunden 500 Links erstellt');
  await expect(form.getByRole('textbox', { name: 'Name' })).toHaveValue('Erika Beispiel');
  // A look at the number rewrites it as it was sent. The repeat is the same attempt, so it adds no second customer.
  await form.getByRole('textbox', { name: 'Handynummer' }).focus();
  await form.getByRole('textbox', { name: 'Handynummer' }).blur();
  await expect(form.getByRole('textbox', { name: 'Handynummer' })).toHaveValue('0170 5550109');
  await form.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await expectHeldWrite(page, 'create', 'create');
  const [first, repeat] = await page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input));
  expect(first).toMatchObject({ customerName: 'Erika Beispiel', customerPhone: '0170 5550109' });
  expect(repeat).toEqual(first);
  await answerHeldWrite(page, null);

  const share = page.getByRole('dialog', { name: 'Link für Erika Beispiel', exact: true });
  const address = (name: string) => share.getByRole('link', { name, exact: true }).getAttribute('href');
  expect(await address('WhatsApp')).toMatch(/^https:\/\/wa\.me\/491705550109\?text=Guten%20Tag/);
  expect(await address('E-Mail')).toMatch(/^mailto:\?subject=/);
  expect(await address('SMS')).toMatch(/^sms:\+491705550109\?&body=/);
  await expect(share.getByText('ACDE-FGHJ', { exact: true })).toBeVisible();
  await share.getByRole('button', { name: 'Kopieren', exact: true }).click();
  await expect(share.getByRole('button', { name: 'Kopiert', exact: true })).toBeVisible();
  const message = share.getByText('Guten Tag,');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await message.textContent());
});

test('a customer whose photos arrived shows how many, one who sent none says nothing', async ({ page }) => {
  await open(page, 1280);
  const sent = page.getByRole('group', { name: 'Familie Oberländer', exact: true });
  await expect(sent).toBeVisible();
  await expect(sent).not.toContainText('angekommen');
  await stage(page, 'KI hat geprüft 1 Kunde').click();
  await answer(page, 'geprueft');
  const checked = page.getByRole('group', { name: 'Heinz Brandt', exact: true });
  await expect(checked).toContainText('2 Fotos angekommen');
  // Photos that wait to be sent do not keep the case.
  await checked.getByRole('button', { name: 'Aktionen öffnen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Löschen', exact: true }).click();
  await expect(
    page.getByRole('alertdialog', { name: 'Link für „Heinz Brandt“ löschen?', exact: true }),
  ).toBeVisible();
});

test('„Erinnern“ stands only on a due customer and opens its link; a failure can be tried again', async ({
  page,
}) => {
  await open(page, 1280);
  await expect(page.getByRole('button', { name: 'Erinnern', exact: true })).toHaveCount(1);
  await expect(visibleText(page, '0170 5550101 · Link vom 20.12.2026')).toBeVisible();
  await page.getByRole('button', { name: 'Erinnern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Link für Renate Söllner', exact: true });
  await expect(dialog).toBeVisible();
  await expectHeldWrite(page, 'further-link');
  await answerHeldWrite(page, 'link_failed');
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expectHeldWrite(page, 'further-link', 'further-link');
  await answerHeldWrite(page, null);
  await expect(dialog.getByRole('link', { name: 'WhatsApp', exact: true })).toBeVisible();
  // A computer sends no SMS.
  await expect(dialog.getByRole('link', { name: 'SMS', exact: true })).toHaveCount(0);
});

test('an expired link offers „Neuer Link“ once on the row and opens the customer’s link dialog', async ({
  page,
}) => {
  await open(page, 375);
  await page.evaluate(() => window.dispatchEvent(new Event('contract-automations-link-expired')));
  const row = page.getByRole('group', { name: 'Renate Söllner', exact: true });
  const link = row.getByRole('button', { name: 'Neuer Link', exact: true });
  await expect(link).toBeVisible();
  await expect(row.getByRole('button', { name: 'Erinnern' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Aktionen öffnen' }).click();
  await expect(page.getByRole('menuitem', { name: 'Löschen' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Neuer Link' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await link.click();
  await expect(page.getByRole('dialog', { name: 'Link für Renate Söllner', exact: true })).toBeVisible();
  await expectHeldWrite(page, 'further-link');
});

test('„Löschen“ waits for the answer and keeps a refusal in its confirmation', async ({ page }) => {
  await open(page, 375);
  const row = page.getByRole('group', { name: 'Familie Oberländer', exact: true });
  await row.getByRole('button', { name: 'Aktionen öffnen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Löschen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Link für „Familie Oberländer“ löschen?' });
  await confirmation.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expectHeldWrite(page, 'delete');
  await answerHeldWrite(page, 'photo_case_has_request');
  await expect(confirmation.getByRole('alert')).toContainText('inzwischen alles abgeschickt');
  await confirmation.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expectHeldWrite(page, 'delete', 'delete');
  await answerHeldWrite(page, null);
  await expect(confirmation).toHaveCount(0);
  await expect(visibleText(page, 'Der Link für „Familie Oberländer“ wurde gelöscht.')).toBeVisible();
});
