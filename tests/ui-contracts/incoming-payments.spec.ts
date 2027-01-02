import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, nextStepPanel, openContractFixture } from './open-fixture';

type Mode = NonNullable<Window['paymentMode']>;
async function mount(page: Page, mode: Mode, offsetCount = 2, today = '2027-01-01') {
  await page.clock.setFixedTime(new Date(today + 'T12:00:00Z'));
  await page.addInitScript(
    ({ mode, offsetCount }) => {
      window.recordMode = 'clean';
      window.invoiceState = 'approved';
      window.paymentMode = mode;
      window.offsetCount = offsetCount;
      if (mode === 'open') window.comparisonMode = 'missing';
    },
    { mode, offsetCount },
  );
  await openContractFixture(page, 'incoming-record', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Handel Nord',
  });
  return page.getByRole('region', { name: 'Zahlungen', exact: true });
}
async function refresh(page: Page, mode: Mode, entryRead?: Window['entryRead']) {
  await page.evaluate(
    ([value, entry]) => {
      window.paymentMode = value;
      window.entryRead = entry;
      window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
    },
    [mode, entryRead] as const,
  );
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pay = 'Zahlung erfassen';
const offset = 'Verrechnen';
const refund = 'Erstattung erfassen';
const calls = (page: Page) => page.evaluate(() => window.uiContractWrites.calls);

for (const width of [375, 1280]) {
  test(
    'on a later visit only the confirmed open amount drives the next action at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      const history = await mount(page, 'open');
      await expect(history).toContainText('Noch keine Zahlung');
      await expect(nextStepPanel(page).filter({ visible: true })).toContainText('Noch 1.487,50 € offen');
      await expect(nextStepPanel(page).filter({ visible: true })).toContainText(
        'Skonto bis 01.01.2027, sonst fällig am 17.01.2027.',
      );
      await refresh(page, 'partial');
      await expect(nextStepPanel(page).filter({ visible: true })).toContainText('Noch 1.387,50 € offen');
      await expect(history).toContainText('28.12.2026 · erfasst von Mara Muster');
      await refresh(page, 'paid');
      await expect(history).toContainText('1.487,50 €');
      await expect(nextStepPanel(page).filter({ visible: true })).toHaveCount(0);
      await refresh(page, 'offset');
      await expect(history.getByRole('link', { name: 'Verrechnet mit Gutschrift GS-30131' })).toHaveAttribute(
        'href',
        /eingang\/.*2$/,
      );
      await expect(history.getByRole('button')).toHaveAccessibleName('Aktionen öffnen');
      await refresh(page, 'credit');
      await expect(nextStepPanel(page).filter({ visible: true })).toContainText('214,20 € Guthaben');
      await expect(nextStepPanel(page).filter({ visible: true })).toContainText(
        'Bei diesem Lieferanten sind 2 Rechnungen offen.',
      );
      await expect(history).toContainText('Noch nichts verrechnet oder erstattet');
      await expect(history).toContainText('Hier steht, wofür ihr die Gutschrift genutzt habt.');
      await expect(button(page, offset)).toBeEnabled();
      await expect(button(page, refund)).toBeEnabled();
      await refresh(page, 'refund');
      await expect(button(page, offset)).toHaveCount(0);
      await button(page, refund).click();
      await expect(page.getByRole('dialog').getByLabel('Eingegangen am')).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: refund }).click();
      await expectHeldWrite(page, 'payment');
      expect((await calls(page))[0]?.input).toMatchObject({
        kind: 'refund',
        amountCents: 21420,
        expectedBalanceCents: -21420,
        side: 'supplier',
      });
      await answerHeldWrite(page, null);
    },
  );
}

for (const [mode, label, operation, next] of [
  ['open', pay, 'payment', 'paid'],
  ['credit', offset, 'offset', 'offset'],
] as const) {
  test(label + ' locks the record until the replacement balance includes the entry', async ({ page }) => {
    const history = await mount(page, mode);
    await button(page, label).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: label, exact: true }).click();
    await expectHeldWrite(page, operation);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
    const menu = button(page, 'Weitere Aktionen');
    await expect(menu).toHaveCount(0);
    await expect(button(page, label)).toHaveCount(0);
    await refresh(page, 'loading');
    await expect(history.locator('[data-slot="skeleton"]')).not.toHaveCount(0);
    await expect(menu).toHaveCount(0);
    // An entry of somebody else also changes the balance. It confirms nothing about this one.
    await refresh(page, mode === 'open' ? 'partial' : next, 'unrelated');
    await expect(history.locator('[data-slot="skeleton"]')).toHaveCount(0);
    for (const name of [label, pay, 'Weitere Aktionen', 'Bestellung zuordnen'])
      await expect(button(page, name)).toHaveCount(0);
    await refresh(page, next);
    if (next === 'paid') {
      await expect(history).toContainText('1.487,50 €');
      await expect(menu).toBeVisible();
    } else {
      await expect(history.getByRole('link')).toBeVisible();
      await expect(button(page, pay)).toBeVisible();
      await expect(menu).toHaveCount(0);
    }
  });
}

test('the set-off read failure focuses retry and a later answer respects moved focus', async ({ page }) => {
  await mount(page, 'credit');
  await page.evaluate(() => {
    window.offsetCount = -1;
  });
  await button(page, offset).press('Enter');
  const dialog = page.getByRole('dialog');
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeFocused();
  await page.evaluate(() => {
    window.holdChoices = true;
    window.offsetCount = 2;
  });
  await retry.press('Enter');
  const close = dialog.getByRole('button', { name: 'Schließen' });
  await close.focus();
  await page.evaluate(() => window.dispatchEvent(new Event('choices-ready')));
  await expect(dialog.getByRole('radio', { checked: true })).toBeVisible();
  await expect(close).toBeFocused();
});

test('only taking back the last set-off allows the office to reopen the invoice', async ({ page }) => {
  const history = await mount(page, 'paid');
  const menu = button(page, 'Weitere Aktionen');
  await expect(menu).toBeVisible();
  await refresh(page, 'offset');
  await expect(history.getByRole('link')).toBeVisible();
  await expect(menu).toHaveCount(0);
  await refresh(page, 'offset-undone');
  await expect(history).toContainText('Falsche Rechnung');
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Wieder öffnen' })).toBeEnabled();
});

test('the balance fails independently and a failed refresh keeps only the last readable history', async ({
  page,
}) => {
  const history = await mount(page, 'loading');
  await expect(history.getByRole('listitem', { includeHidden: true })).toBeVisible();
  await expect(button(page, pay)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('payments-failed')));
  await expect(history).toContainText('Zahlungen konnten nicht geladen werden');
  await expect(nextStepPanel(page).filter({ visible: true })).toHaveCount(0);
  await page.evaluate(() => {
    window.paymentMode = 'partial';
  });
  await history.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(history).toContainText('Mara Muster');
  await refresh(page, 'failed');
  await expect(page.getByRole('status').getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(history).toContainText('Mara Muster');
  await expect(history.getByRole('button')).toHaveCount(0);
  await expect(button(page, pay)).toHaveCount(0);
});

for (const [kind, label] of [
  ['payment', 'Bleibt offen'],
  ['skonto', 'Skonto'],
  ['reduction', 'Nachlass'],
] as const) {
  test(
    'supplier part payment and ' + label + ' share one write and lock the decision and order',
    async ({ page }) => {
      await mount(page, 'open', 2, kind === 'payment' ? '2027-01-02' : '2027-01-01');
      if (kind === 'payment')
        await expect(nextStepPanel(page).filter({ visible: true })).toContainText('Fällig am 17.01.2027.');
      await expect(button(page, 'Bestellung zuordnen')).toBeVisible();
      await button(page, pay).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Betrag').fill('1400');
      if (kind === 'reduction') {
        await dialog.getByRole('radio', { name: label }).check();
        await dialog.getByLabel('Grund').fill('Kulanz');
      }
      await expect(dialog.getByRole('radio', { name: label })).toBeChecked();
      const save = dialog.getByRole('button', { name: pay });
      await save.dblclick();
      await expectHeldWrite(page, 'payment');
      for (const name of ['Weitere Aktionen', 'Bestellung zuordnen'])
        await expect(page.getByRole('button', { name, includeHidden: true })).toHaveCount(0);
      expect((await calls(page))[0]?.input).toMatchObject({
        kind,
        side: 'supplier',
        amountCents: 140000,
        ...(kind === 'payment' ? { expectedBalanceCents: 148750 } : { expectedOpenCents: 148750 }),
      });
      await refresh(page, 'partial');
      await answerHeldWrite(
        page,
        kind === 'payment' ? 'supplier_invoice_not_payable' : 'open_amount_changed',
      );
      await expect(dialog).toContainText(
        kind === 'payment' ? 'nicht mehr zur Zahlung freigegeben' : 'Der offene Betrag hat sich geändert',
      );
      await expect(dialog).toContainText('1.487,50 €');
      await discardDialogEdits(page);
      await expect(nextStepPanel(page).filter({ visible: true })).toContainText('1.387,50 €');
    },
  );
}

for (const count of [1, 5, 6]) {
  test('the proposed invoice and maximum stay together for ' + count + ' choices', async ({ page }) => {
    await mount(page, 'credit', count);
    await button(page, offset).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('radio')).toHaveCount(count > 5 ? 0 : count);
    const amount = dialog.getByLabel('Betrag');
    await expect(amount).toHaveValue('214,20');
    await expect(
      count > 5 ? dialog.getByRole('combobox') : dialog.getByRole('radio', { checked: true }),
    ).toBeFocused();
    await expect(dialog).toContainText('Danach sind noch 469,80 € auf der Rechnung offen.');
    if (count > 5) {
      await dialog.getByRole('combobox').click();
      await page.getByRole('option', { name: /NL-204519/ }).click();
      await expect(amount).toHaveValue('100,00');
    } else await expect(dialog.getByRole('radio', { name: /NL-204377/ })).toBeChecked();
    await dialog.getByRole('button', { name: offset, exact: true }).click();
    await expectHeldWrite(page, 'offset');
    expect((await calls(page))[0]?.input).toMatchObject({ amountCents: count > 5 ? 10000 : 21420 });
    await answerHeldWrite(page, 'set_off_exceeds_open');
    await expect(dialog).toContainText('Der Betrag ist höher');
  });
}

for (const [mode, action] of [
  ['credit', offset],
  ['open', pay],
  ['refund', refund],
] as const) {
  test(action + ' keeps one key through a lost answer, edits and a retry until closed', async ({ page }) => {
    await mount(page, mode);
    const dialog = page.getByRole('dialog');
    const submit = async (name: string, amount: string, response: string | null) => {
      await dialog.getByLabel('Betrag').fill(amount);
      await dialog.getByRole('button', { name, exact: true }).click();
      await expect(dialog.getByLabel('Betrag')).toBeDisabled();
      await answerHeldWrite(page, response);
      if (response)
        await expect(dialog).toContainText(
          response === 'answer_lost'
            ? 'Bleib dafür in diesem Fenster.'
            : 'Ein früherer Versuch hat andere Werte gespeichert.',
        );
    };
    await button(page, action).click();
    await submit(action, '100', 'answer_lost');
    await submit(action, '10', 'attempt_changed');
    await submit(action, '100', 'answer_lost');
    if (action === offset) {
      await dialog.getByRole('button', { name: refund }).click();
      await submit(refund, '10', 'attempt_changed');
    }
    const writes = await calls(page);
    const first = writes[0]?.input;
    if (!first || typeof first !== 'object' || !('attemptKey' in first))
      throw new Error('Missing payment attempt key');
    expect(first.attemptKey).toEqual(expect.any(String));
    for (const write of writes) expect(write.input).toMatchObject({ attemptKey: first.attemptKey });
    expect(writes[2]).toEqual(writes[0]);
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await button(page, action).click();
    await submit(action, '10', null);
    const next = (await calls(page)).at(-1)?.input;
    expect(next).toMatchObject({ attemptKey: expect.any(String) });
    expect(next).not.toMatchObject({ attemptKey: first.attemptKey });
  });
}
test('a refund from a supplier is incoming and leaves no payment step when settled', async ({ page }) => {
  const history = await mount(page, 'refunded');
  await expect(history).toContainText('Erstattung');
  await expect(nextStepPanel(page)).toHaveCount(0);
  await history.getByRole('button', { name: 'Aktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Zurücknehmen' }).click();
  await expect(page.getByRole('dialog')).toContainText(
    'Die Erstattung zählt danach nicht mehr als eingegangen.',
  );
});
test('taking back a supplier entry keeps its reason and retry key', async ({ page }) => {
  const history = await mount(page, 'paid');
  await history.getByRole('button', { name: 'Aktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Zurücknehmen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Grund').fill('Falscher Betrag');
  const save = dialog.getByRole('button', { name: 'Zurücknehmen' });
  await save.click();
  await expectHeldWrite(page, 'reverse');
  await answerHeldWrite(page, 'answer_lost');
  await expect(dialog).toContainText('Die Antwort ist ausgeblieben');
  await dialog.getByLabel('Grund').fill('Falscher Beleg');
  await save.click();
  await expectHeldWrite(page, 'reverse', 'reverse');
  await answerHeldWrite(page, 'attempt_changed');
  await expect(dialog).toContainText('Ein früherer Versuch hat andere Werte gespeichert.');
  await dialog.getByLabel('Grund').fill('Falscher Betrag');
  await save.click();
  await expectHeldWrite(page, 'reverse', 'reverse', 'reverse');
  const [first, changed, retry] = await calls(page);
  if (!first?.input || typeof first.input !== 'object') throw new Error('Missing reversal');
  expect(changed?.input).toEqual({ ...first.input, reason: 'Falscher Beleg' });
  expect(first?.input).toMatchObject({ side: 'supplier', reason: 'Falscher Betrag' });
  expect(retry).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  const menu = button(page, 'Weitere Aktionen');
  await refresh(page, 'paid');
  await expect(history).toContainText('1.487,50 €');
  await expect(menu).toHaveCount(0);
  await refresh(page, 'paid', 'reversed');
  await expect(history).toContainText('Falscher Betrag');
  await expect(menu).toBeVisible();
});
for (const [mode, action, amount, message] of [
  ['credit', offset, '500', 'Der Betrag ist höher'],
  ['open', pay, '', 'Gib einen Betrag über'],
] as const)
  test(action + ' checks the amount when the field is left', async ({ page }) => {
    await mount(page, mode);
    await button(page, action).click();
    const dialog = page.getByRole('dialog');
    const field = dialog.getByLabel('Betrag');
    await field.fill(amount);
    await expect(dialog).not.toContainText(message);
    await field.blur();
    await expect(dialog).toContainText(message);
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(await calls(page)).toEqual([]);
  });
