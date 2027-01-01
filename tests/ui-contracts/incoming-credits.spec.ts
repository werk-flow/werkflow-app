import { expect, test, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture, nextStepPanel } from './open-fixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const calls = (page: Page) => page.evaluate(() => window.uiContractWrites.calls);
type Extra = 'invoice' | 'unknown' | 'zero' | 'missing' | 'disputed';
async function open(page: Page, mode: Window['creditMode'] | Extra) {
  await page.addInitScript((value) => {
    window.recordMode = value === 'disputed' ? value : 'clean';
    if (value === 'invoice' || value === 'unknown' || value === 'disputed') {
      window.comparisonMode = 'filled';
      window.unknownCredit = value === 'unknown';
    } else if (value === 'zero' || value === 'missing')
      window.comparisonMode = value === 'zero' ? 'fits' : 'failed';
    else if (value) window.creditMode = value;
  }, mode);
  await openContractFixture(page, 'incoming-record', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Handel Nord',
  });
}
/** Lets a wrong confirmation reach the screen before its absence is checked. */
const twoFrames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
const expectLabel = 'Mit Gutschrift freigeben';
const assign = 'Freigeben und zuordnen';
test('approval keeps the reviewed draft and key across a lost answer and another amount', async ({
  page,
}) => {
  await open(page, 'invoice');
  await expect(nextStepPanel(page)).toContainText('146,37 € zu viel berechnet');
  await expect(button(page, 'Ohne Gutschrift freigeben')).toBeEnabled();
  await button(page, expectLabel).click();
  const dialog = page.getByRole('dialog');
  const amount = dialog.getByLabel('Erwartete Gutschrift, brutto');
  await expect(amount).toHaveValue('146,37');
  await expect(dialog).toContainText(
    '123,00 € netto und 19 % USt. Nicht enthalten: Lieferung frei Baustelle, 60,00 € netto.',
  );
  await expect(dialog.getByLabel('Grund')).toHaveValue(/Kupferrohr.*Pumpe/i);
  await dialog.getByLabel('Grund').fill('Teillieferung');
  const send = button(page, 'Freigeben');
  for (const [index, value] of ['119,00', '120,00', '119,00'].entries()) {
    await amount.fill(value);
    await send.click();
    await expect(send).toHaveAttribute('aria-busy', 'true');
    await answerHeldWrite(page, index === 2 ? null : 'lost');
    if (index !== 2) await expect(dialog).toContainText('nicht bestätigen');
  }
  const [a, b, c] = await calls(page);
  expect(a?.input).toMatchObject({
    gross: 11900,
    reason: 'Teillieferung',
    version: 2,
    attemptKey: expect.any(String),
  });
  expect(b?.input).toMatchObject({ gross: 12000, attemptKey: expect.any(String) });
  expect(b?.input).not.toMatchObject({ attemptKey: Object(a?.input).attemptKey });
  expect(a).toEqual(c);
  await expect(button(page, 'Nächste prüfen')).toBeVisible();
  await expect(page.getByRole('main').getByText('Noch nicht eingegangen')).toBeVisible();
});
for (const mode of ['zero', 'missing', 'unknown'] as const)
  test('the comparison makes no amount up for ' + mode, async ({ page }) => {
    await open(page, mode);
    if (mode !== 'unknown') {
      await expect(button(page, 'Freigeben')).toBeVisible();
      await expect(button(page, expectLabel)).toHaveCount(0);
      return;
    }
    await expect(nextStepPanel(page)).toContainText('3 Abweichungen prüfen');
    await button(page, expectLabel).click();
    await expect(page.getByLabel('Erwartete Gutschrift, brutto')).toHaveValue('');
  });
for (const [mode, effect] of [
  ['full', '1.341,13 € offen'],
  ['partial', '27,37 € bleiben offen'],
  ['paid', '146,37 € als Guthaben'],
] as const)
  test('the note shows the effect and locks every decision while saving: ' + mode, async ({ page }) => {
    await open(page, mode);
    await expect(nextStepPanel(page)).toContainText(effect);
    await expect(page.getByRole('main')).toContainText('keine doppelte Gutschrift gefunden');
    await expect(page.getByRole('main')).toContainText('Kim Muster: Rohr nicht geliefert');
    await expect(page.getByRole('main').getByText('Fällig am', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('main').getByText('Skonto bis', { exact: true })).toHaveCount(0);
    await button(page, assign).click();
    await expectHeldWrite(page, 'assign');
    await expect(button(page, 'Nur freigeben')).toBeDisabled();
    await expect(button(page, 'Ablehnen')).toBeDisabled();
    await expect(button(page, assign)).toHaveAttribute('aria-busy', 'true');
    expect((await calls(page))[0]?.input).toMatchObject({
      approve: true,
      open: 14637,
      covered: mode === 'partial' ? 11900 : 14637,
      setOff: mode === 'paid' ? 0 : mode === 'partial' ? 11900 : 14637,
    });
    await answerHeldWrite(page, null);
    await expect(button(page, 'Nächste prüfen')).toBeVisible();
    await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
  });
for (const [code, text] of [
  ['expected_credit_changed', 'Jemand hat die erwartete Gutschrift'],
  ['open_amount_changed', 'Der Betrag hat sich geändert'],
  ['credit_note_used_up', 'schon ganz zugeordnet'],
] as const)
  test(code + ' requires a fresh confirmation of the reviewed choice', async ({ page }) => {
    await open(page, 'many');
    await expect(page.getByRole('radio', { name: /NL-204518/ })).toBeChecked();
    await page.getByRole('radio', { name: /NL-22/ }).check();
    await button(page, assign).click();
    await page.evaluate(() => {
      window.creditMode = 'paid';
    });
    await answerHeldWrite(page, code);
    await expect(page.getByRole('alert')).toContainText(text);
    await expect(nextStepPanel(page).filter({ visible: true })).toContainText('schon bezahlt');
    expect(await calls(page)).toHaveLength(1);
    expect((await calls(page))[0]?.input).toMatchObject({ expectedId: 'second', open: 16000 });
  });
test('each expectation stays until individually closed with a reason', async ({ page }) => {
  await open(page, 'two');
  const menu = button(page, 'Aktionen öffnen');
  await expect(menu).toHaveCount(2);
  await page.getByRole('group', { name: 'Ersatzteil' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Nicht mehr erwarten' }).click();
  await button(page, 'Nicht mehr erwarten').click();
  await expect(page.getByLabel('Grund')).toBeFocused();
  await page.getByLabel('Grund').fill('Ersatzlieferung');
  await button(page, 'Nicht mehr erwarten').click();
  await answerHeldWrite(page, null);
  await expect(menu).toHaveCount(1);
  await button(page, 'Gutschrift zuordnen').click();
  await page.getByRole('dialog').getByText('Gutschrift wählen…').click();
  await page.getByRole('option', { name: /GS-3/ }).click();
  await button(page, 'Zuordnen').click();
  await expectHeldWrite(page, 'giveUp', 'assign');
  expect((await calls(page))[1]?.input).toMatchObject({ approve: false, covered: 11900, setOff: 10000 });
  await answerHeldWrite(page, null);
  // 119,00 € of 146,37 € have come, so the rest stays expected and the invoice stays approved.
  const main = page.getByRole('main');
  await expect(main.getByText('Teilweise eingegangen')).toBeVisible();
  await expect(main.getByText('27,37 €', { exact: true })).toBeVisible();
  await expect(menu).toHaveCount(1);
  await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
  // Giving the rest up leaves the received part assigned, so the invoice still cannot be reopened.
  await menu.click();
  await page.getByRole('menuitem', { name: 'Nicht mehr erwarten' }).click();
  await page.getByLabel('Grund').fill('Rest erlassen');
  await button(page, 'Nicht mehr erwarten').click();
  await answerHeldWrite(page, null);
  await expect(menu).toHaveCount(0);
  await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
});
test('the picker starts on itself while its notes load, then leads to the choice', async ({ page }) => {
  await open(page, 'one');
  await page.evaluate(() => {
    window.answerNotes = () => {};
  });
  await button(page, 'Gutschrift zuordnen').click();
  const dialog = page.getByRole('dialog', { name: 'Gutschrift zuordnen' });
  await expect(dialog.getByRole('status', { name: 'Gutschriften werden geladen' })).toBeVisible();
  await expect(dialog).toBeFocused();
  await expect(button(page, 'Abbrechen')).toBeEnabled();
  await expect(button(page, 'Zuordnen')).toBeDisabled();
  await page.evaluate(() => window.answerNotes?.());
  const choice = dialog.getByRole('combobox', { name: 'Gutschrift' });
  await expect(choice).toBeEnabled();
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(choice).toBeFocused();
});
test('a closed expectation shows its save on its row until the new balance arrives', async ({ page }) => {
  await open(page, 'two');
  await page.evaluate(() => {
    window.deferCredit = true;
  });
  const part = page.getByRole('group', { name: 'Ersatzteil' });
  await part.getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Nicht mehr erwarten' }).click();
  await page.getByLabel('Grund').fill('Ersatzlieferung');
  await button(page, 'Nicht mehr erwarten').click();
  await answerHeldWrite(page, null);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(part.getByRole('status', { name: 'Wird gespeichert' })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
  await expect(part).toHaveCount(0);
  await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(0);
});
test('another refresh during a save neither confirms it nor unlocks the credits', async ({ page }) => {
  await open(page, 'two');
  const part = page.getByRole('group', { name: 'Ersatzteil' });
  const rest = page.getByRole('group', { name: 'Rohr nicht geliefert' });
  const refreshWith = (mode: 'one' | 'two') =>
    page.evaluate((value) => {
      window.creditMode = value;
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    }, mode);
  await page.evaluate(() => {
    window.deferCredit = true;
  });
  await part.getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Nicht mehr erwarten' }).click();
  await page.getByLabel('Grund').fill('Ersatzlieferung');
  await button(page, 'Nicht mehr erwarten').click();
  await expectHeldWrite(page, 'giveUp');
  // Both reads answer with the balances from before the save.
  await refreshWith('two');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('dialog')).toBeHidden();
  await refreshWith('two');
  await twoFrames(page);
  await expect(part.getByRole('status', { name: 'Wird gespeichert' })).toBeVisible();
  await expect(rest.getByRole('button')).toBeDisabled();
  await expect(textInDom(page, 'Die Gutschrift wird nicht mehr erwartet.')).toHaveCount(0);
  await refreshWith('one');
  await expect(part).toHaveCount(0);
  await expect(rest.getByRole('button')).toBeEnabled();
  await expect(visibleText(page, 'Die Gutschrift wird nicht mehr erwartet.')).toBeVisible();
});
test('a repeated approval is confirmed at once when its first save is already on screen', async ({
  page,
}) => {
  await open(page, 'invoice');
  await button(page, expectLabel).click();
  await button(page, 'Freigeben').click();
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('dialog')).toContainText('nicht bestätigen');
  await page.evaluate(() => {
    window.deferCredit = true;
    window.invoiceRevision = 3;
    window.invoiceState = 'approved';
    window.creditMode = 'one';
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  // The modal hides the page behind it from the roles.
  await expect(textInDom(page, 'Noch nicht eingegangen')).toBeAttached();
  await button(page, 'Freigeben').click();
  await expectHeldWrite(page, 'expect', 'expect');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Rechnung freigegeben, Gutschrift über')).toBeVisible();
  await expect(button(page, 'Nächste prüfen')).toBeEnabled();
});
test('an approval confirmed after leaving offers the payment on return', async ({ page }) => {
  await open(page, 'invoice');
  await button(page, expectLabel).click();
  await button(page, 'Freigeben').click();
  await expectHeldWrite(page, 'expect');
  const hide = (hidden: boolean) =>
    page.evaluate((value) => {
      window.invoiceHidden = value;
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    }, hidden);
  await hide(true);
  await expect(nextStepPanel(page)).toBeHidden();
  await answerHeldWrite(page, null);
  await hide(false);
  await expect(button(page, 'Zahlung erfassen')).toBeEnabled();
  await expect(button(page, 'Nächste prüfen')).toHaveCount(0);
});
test('reopening is offered only once no credit is expected any more', async ({ page }) => {
  await open(page, 'one');
  await expect(button(page, 'Gutschrift zuordnen')).toBeVisible();
  await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
  await button(page, 'Aktionen öffnen').click();
  await page.getByRole('menuitem', { name: 'Nicht mehr erwarten' }).click();
  await page.getByLabel('Grund').fill('Ersatzlieferung');
  await button(page, 'Nicht mehr erwarten').click();
  await answerHeldWrite(page, null);
  await button(page, 'Weitere Aktionen').click();
  await expect(page.getByRole('menuitem', { name: 'Wieder öffnen' })).toBeEnabled();
});
test('a disputed invoice can be approved with an expected credit and keeps its reason', async ({ page }) => {
  await open(page, 'disputed');
  await expect(nextStepPanel(page)).toContainText('Klärung mit dem Lieferanten');
  await expect(nextStepPanel(page)).toContainText('Falsche Menge');
  await expect(button(page, 'Ohne Gutschrift freigeben')).toBeEnabled();
  await expect(button(page, 'Ablehnen')).toBeEnabled();
  await button(page, expectLabel).click();
  await button(page, 'Freigeben').click();
  await expectHeldWrite(page, 'expect');
  expect((await calls(page))[0]?.input).toMatchObject({ gross: 14637, version: 2 });
  await answerHeldWrite(page, null);
  await expect(page.getByRole('main').getByText('Noch nicht eingegangen')).toBeVisible();
});
test('a credit note below zero is an amount to pay and shows its deadlines', async ({ page }) => {
  await open(page, 'owed');
  await expect(page.getByRole('main').getByText('Fällig am', { exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByText('Skonto bis', { exact: true })).toBeVisible();
});
test('a failed credit read retries independently', async ({ page }) => {
  await open(page, 'failed');
  await page.evaluate(() => {
    window.creditMode = 'one';
  });
  await button(page, 'Erneut versuchen').click();
  await expect(button(page, 'Gutschrift zuordnen')).toBeVisible();
});
test('an approved note says when its assignments are unknown and offers reopening after the retry', async ({
  page,
}) => {
  await open(page, 'assigned_failed');
  await expect(page.getByRole('main')).toContainText('Die Zuordnungen konnten nicht geladen werden');
  await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
  await page.evaluate(() => {
    window.creditMode = 'released';
  });
  await button(page, 'Erneut versuchen').click();
  await button(page, 'Weitere Aktionen').click();
  await expect(page.getByRole('menuitem', { name: 'Wieder öffnen' })).toBeEnabled();
  await expect(page.getByRole('region', { name: 'Erwartete Gutschrift' })).toHaveCount(0);
});

test('a late answer replays the displayed note amounts even after trying another decision', async ({
  page,
}) => {
  await open(page, 'full');
  await button(page, assign).click();
  await expectHeldWrite(page, 'assign');
  await page.evaluate(() => {
    window.creditMode = 'paid';
  });
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('alert')).toContainText('nicht bestätigen');
  await button(page, 'Nur freigeben').click();
  await expectHeldWrite(page, 'assign', 'approve');
  await expect(button(page, 'Nur freigeben')).toHaveAttribute('aria-busy', 'true');
  await expect(button(page, assign)).not.toHaveAttribute('aria-busy', 'true');
  await answerHeldWrite(page, 'decision_not_allowed');
  await button(page, assign).click();
  await expectHeldWrite(page, 'assign', 'approve', 'assign');
  const [first, , retry] = await calls(page);
  expect(retry).toEqual(first);
  await answerHeldWrite(page, null);
});
test('a slow read leaves the checks available', async ({ page }) => {
  await open(page, 'loading');
  await expect(page.getByRole('region', { name: 'Erwartete Gutschrift' }).getByRole('status')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Prüfung', exact: true })).toBeVisible();
});

test('a revised invoice keeps the edited expectation for comparison and a new confirmation', async ({
  page,
}) => {
  await open(page, 'invoice');
  await button(page, expectLabel).click();
  const amount = page.getByLabel('Erwartete Gutschrift, brutto');
  await amount.fill('90,00');
  await page.getByLabel('Grund').fill('Rücksendung');
  await button(page, 'Freigeben').click();
  await page.evaluate(() => {
    window.invoiceRevision = 3;
  });
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('alert')).toContainText('Vergleiche');
  await button(page, expectLabel).click();
  await expect(amount).toHaveValue('90,00');
  await expect(page.getByLabel('Grund')).toHaveValue('Rücksendung');
  await expect(page.getByRole('dialog')).toContainText('146,37 € zu viel berechnet');
  await button(page, 'Freigeben').click();
  await expectHeldWrite(page, 'expect', 'expect');
  expect((await calls(page))[1]?.input).toMatchObject({ gross: 9000, version: 3 });
});
test('a changed expectation keeps the waiver reason beside the new balance', async ({ page }) => {
  await open(page, 'one');
  const waive = async () => {
    await button(page, 'Aktionen öffnen').click();
    await page.getByRole('menuitem', { name: 'Nicht mehr erwarten' }).click();
  };
  await waive();
  await page.getByLabel('Grund').fill('Ersatz erhalten');
  await button(page, 'Nicht mehr erwarten').click();
  await page.evaluate(() => {
    window.changedCredit = true;
  });
  await answerHeldWrite(page, 'expected_credit_changed');
  await expect(page.getByRole('alert')).toContainText('gerade geändert');
  await waive();
  await expect(page.getByLabel('Grund')).toHaveValue('Ersatz erhalten');
  await expect(page.getByRole('dialog')).toContainText('119,00 €');
  expect(await calls(page)).toHaveLength(1);
});
test('a lost assignment keeps the reviewed amount in the choice, effect and retry', async ({ page }) => {
  await open(page, 'many');
  await page.getByRole('radio', { name: /NL-22/ }).check();
  await button(page, assign).click();
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('alert')).toContainText('nicht bestätigen');
  await page.evaluate(() => {
    window.changedCredit = true;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(page.getByRole('radio', { name: /NL-204518.*150,00/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /NL-22.*160,00/ })).toBeChecked();
  await expect(nextStepPanel(page).filter({ visible: true })).toContainText('von 160,00 €');
  await button(page, assign).click();
  await expectHeldWrite(page, 'assign', 'assign');
  const [first, retry] = await calls(page);
  expect(retry).toEqual(first);
  await answerHeldWrite(page, 'expected_credit_changed');
  await expect(page.getByRole('radio', { name: /NL-22.*170,00/ })).toBeChecked();
});
test('a refreshed proposal keeps an eligible selection and pending stays on assignment until refresh', async ({
  page,
}) => {
  await open(page, 'many');
  await page.getByRole('radio', { name: /NL-22/ }).check();
  await button(page, assign).click();
  await page.evaluate(() => {
    window.changedCredit = true;
  });
  await answerHeldWrite(page, 'open_amount_changed');
  await expect(page.getByRole('alert')).toContainText('Betrag hat sich geändert');
  await expect(page.getByRole('radio', { name: /NL-22.*170,00/ })).toBeChecked();
  await expect(page.getByRole('main').getByText('Zu Rechnung NL-22')).toHaveCount(0);
  await page.evaluate(() => {
    window.deferCredit = true;
  });
  await button(page, assign).click();
  await expectHeldWrite(page, 'assign', 'assign');
  expect((await calls(page))[1]?.input).toMatchObject({ expectedId: 'second', open: 17000 });
  await page.evaluate(() => {
    window.changedCredit = false;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(page.getByRole('radio', { name: /NL-204518.*146,37/ })).toBeVisible();
  await answerHeldWrite(page, null);
  await expect.poll(() => page.evaluate(() => window.invoiceState)).toBe('approved');
  await expect(button(page, assign)).toHaveAttribute('aria-busy', 'true');
  await expect(button(page, 'Nur freigeben')).not.toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
  await expect(button(page, 'Nächste prüfen')).toBeVisible();
});
