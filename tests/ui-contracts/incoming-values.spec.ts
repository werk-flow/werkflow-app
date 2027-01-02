import { typeIntoDatePickerById } from '../golden/support/steps/shared';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { appFonts } from './app-fonts';

async function mount(page: Page, mode: 'standard' | 'pdf-scan' | 'mismatch' | 'unnumbered', width = 1280) {
  await page.setViewportSize({ width, height: 820 });
  await page.addInitScript((value) => {
    window.recordMode = value;
  }, mode);
  const heading = {
    'pdf-scan': 'NL-204518.pdf',
    standard: 'Haustechnik Sonnenberg und Partner GmbH',
    mismatch: 'Handel Nord',
    unnumbered: 'Handel Nord',
  }[mode];
  await openContractFixture(page, 'incoming-record', { stylesheet: true, extraCss: appFonts(), heading });
}
const clearCheck = 'Beträge passen zusammen, keine doppelte Rechnung gefunden.';
const writes = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map((c) => c.input));

/**
 * Clicks a control in the facts column beside the original. A scroll of the page resizes that column in the
 * next frame, which moves its buttons. A click that scrolls the page by itself can press before that frame and
 * release after it, beside the button. So the page goes to its end first, and the column gets its full height.
 * The click may still scroll inside the column, which resizes nothing.
 */
async function clickInFacts(control: Locator) {
  await control.evaluate(async (button) => {
    const body = button.closest('[data-page-body]');
    if (!body) throw new Error('The control is not in a page body.');
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    while (body.scrollTop + body.clientHeight < body.scrollHeight - 1) {
      body.scrollTop = body.scrollHeight;
      await nextFrame();
      await nextFrame();
    }
    button.scrollIntoView({ block: 'nearest' });
  });
  await control.click();
}

async function refreshInvoice(page: Page, hidden?: boolean) {
  await page.evaluate((value) => {
    if (value !== undefined) window.invoiceHidden = value;
    window.recordMode = 'clean';
    window.invoiceRevision = 3;
    if (value !== undefined) window.dispatchEvent(new Event('ui-contract:route-refresh'));
    else window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
  }, hidden);
}

for (const scenario of ['save', 'unchanged replay', 'discard', 'return to a stale draft'])
  test('a scan waits for refreshed values after ' + scenario, async ({ page }) => {
    const replay = scenario === 'unchanged replay';
    if (replay) await page.clock.install({ time: new Date('2026-03-10T10:00:00Z') });
    await mount(page, 'pdf-scan', 375);
    const font = (name: string) =>
      page.getByRole('heading', { name, exact: true }).evaluate((el) => getComputedStyle(el).font);
    expect(await font('Rechnungsdaten')).toEqual(await font('Original'));
    const main = page.getByRole('main');
    const form = main.locator('form');
    await expect(form.getByRole('combobox', { name: 'USt.-Satz' })).toHaveText('19 %');
    const regions = main.locator('[data-pattern-region="original"],[data-pattern-region="facts"]');
    const order = await regions.evaluateAll((els) => els.map((el) => el.getAttribute('data-pattern-region')));
    expect(order).toEqual(['original', 'facts']);
    await form.getByText('Werte speichern').click();
    await expect(form.getByText('Trage den Bruttobetrag ein.')).toBeVisible();
    expect(await writes(page)).toEqual([]);
    await form.getByLabel('Brutto').fill('119');
    const number = form.getByLabel('Rechnungsnummer');
    await number.fill('E-1');
    await typeIntoDatePickerById(form, 'issueDate', '2026-03-10');
    await form.getByRole('combobox', { name: 'Lieferant' }).click();
    await page.getByRole('button', { name: 'Neuen Lieferanten anlegen' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill('Nord');
    await page.getByRole('button', { name: 'Übernehmen' }).click();
    await form.getByText('Werte speichern').click();
    await expectHeldWrite(page, 'review');
    if (replay) {
      await answerHeldWrite(page, 'save_failed');
      await form.getByText('Werte speichern').click();
      await expectHeldWrite(page, 'review', 'review');
      const [first, retry] = await writes(page);
      expect(retry).toEqual(first);
    }
    await answerHeldWrite(page, scenario === 'save' || replay ? null : 'stale_version');
    if (scenario === 'return to a stale draft') {
      await expect(form.getByText('Neu-3')).toBeVisible();
      await refreshInvoice(page);
      await expect(main.getByText(clearCheck)).toBeVisible();
      await refreshInvoice(page, true);
      await expect(number).toBeHidden();
      await refreshInvoice(page, false);
      await expect(number).toHaveValue('E-1');
      await page.getByRole('link', { name: 'Eingangsrechnungen' }).click();
      await page.getByRole('alertdialog').getByText('Verwerfen', { exact: true }).click();
      const requests = await page.evaluate(() => window.listNavigationContract.requests);
      expect(requests).toEqual(['http://localhost/rechnungen/eingang']);
      await refreshInvoice(page, true);
      await expect(page.getByRole('heading', { name: 'Handel Nord' })).toBeHidden();
      await refreshInvoice(page, false);
      await expect(page.getByRole('button', { name: 'Freigeben' })).toBeEnabled();
      return;
    }
    if (scenario === 'discard') {
      await form.getByText('Neue Fassung öffnen').click();
      await page.getByRole('alertdialog').getByText('Verwerfen und öffnen').click();
    } else await expect(page.getByRole('alert').getByText('Werte gespeichert.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ablehnen' })).toHaveCount(0);
    await expect(number).toBeDisabled();
    await expect(number).toHaveValue('E-1');
    if (replay) {
      await page.clock.fastForward(16_000);
      await expect(form.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
      await expect(form.getByRole('button', { name: 'Werte speichern' })).toBeDisabled();
      await expect(number).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Ablehnen' })).toHaveCount(0);
    }
    await refreshInvoice(page);
    await expect(form).toHaveCount(0);
  });

test('an unchanged missing imported number allows an order correction, but changed whitespace is invalid', async ({
  page,
}) => {
  await mount(page, 'unnumbered');
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Werte korrigieren' }).click();
  const number = page.getByLabel('Rechnungsnummer');
  await expect(number).toHaveValue('');
  await number.press('Tab');
  await expect(number).not.toHaveAttribute('aria-invalid', 'true');
  await expect(number).not.toHaveAttribute('aria-required', 'true');
  await number.fill('  ');
  await number.press('Tab');
  await expect(number).toHaveAccessibleDescription('Trage die Rechnungsnummer ein.');
  await number.clear();
  await expect(number).not.toHaveAttribute('aria-invalid', 'true');
  await clickInFacts(page.getByRole('button', { name: 'Weitere Angaben' }));
  await page.getByLabel('Bestellnummer').fill('B-11');
  await clickInFacts(page.getByRole('button', { name: 'Werte speichern' }));
  await expectHeldWrite(page, 'review');
  expect(await writes(page)).toEqual([expect.objectContaining({ edits: { orderNumber: 'B-11' } })]);
  await answerHeldWrite(page, null);
  await expect(number).toHaveCount(0);
});

test('a new scan requires a number on blur', async ({ page }) => {
  await mount(page, 'pdf-scan');
  const number = page.getByLabel('Rechnungsnummer');
  await number.press('Tab');
  await expect(number).toHaveAccessibleDescription('Trage die Rechnungsnummer ein.');
});

test('leaving a cleared invoice number reports the problem before submit and correcting it clears it', async ({
  page,
}) => {
  await mount(page, 'mismatch');
  await page.getByRole('button', { name: 'Werte korrigieren' }).click();
  const number = page.getByLabel('Rechnungsnummer');
  await number.clear();
  await number.press('Tab');
  await expect(number).toHaveAccessibleDescription('Trage die Rechnungsnummer ein.');
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  expect(await writes(page)).toEqual([]);
  await number.fill('E-2');
  await expect(number).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('main').getByText('Trage die Rechnungsnummer ein.')).toHaveCount(0);
});

test('a changed retry keeps the draft for comparison and opens an already displayed revision without another write', async ({
  page,
}) => {
  await mount(page, 'mismatch');
  await page.getByRole('button', { name: 'Werte korrigieren' }).click();
  const number = page.getByLabel('Rechnungsnummer');
  const save = page.getByRole('button', { name: 'Werte speichern' });
  await number.fill('Neu-3');
  await clickInFacts(save);
  await expectHeldWrite(page, 'review');
  await answerHeldWrite(page, 'save_failed');
  await number.fill('E-4');
  await clickInFacts(save);
  await expectHeldWrite(page, 'review', 'review');
  const [original, retry] = await writes(page);
  expect(original).toMatchObject({
    version: 2,
    attemptKey: expect.any(String),
    edits: { invoiceNumber: 'Neu-3' },
  });
  if (!original || typeof original !== 'object') throw new Error('Missing first review request');
  expect(retry).toEqual({ ...original, edits: { invoiceNumber: 'E-4' } });
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('main').getByText('Neu-3')).toBeVisible();
  await expect(number).toHaveValue('E-4');
  await expect(save).toBeDisabled();
  await refreshInvoice(page);
  await expect(page.getByRole('main').getByText(clearCheck)).toBeVisible();
  await clickInFacts(page.getByRole('button', { name: 'Neue Fassung öffnen' }));
  await page.getByRole('button', { name: 'Verwerfen und öffnen' }).click();
  await expect(number).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Freigeben' })).toBeEnabled();
  expect(await writes(page)).toEqual([original, retry]);
});

test('an intermediate revision cannot end or restart the reopen wait and a missed refresh can be retried', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-03-10T10:00:00Z') });
  await page.addInitScript(() => {
    window.invoiceRevision = 1;
  });
  await mount(page, 'mismatch');
  await page.getByRole('button', { name: 'Werte korrigieren' }).click();
  const number = page.getByLabel('Rechnungsnummer');
  await number.fill('E-2');
  const save = page.getByRole('button', { name: 'Werte speichern' });
  await clickInFacts(save);
  await expectHeldWrite(page, 'review');
  await answerHeldWrite(page, 'stale_version');
  const reopen = page.getByRole('button', { name: 'Neue Fassung öffnen' });
  await clickInFacts(reopen);
  await page.getByRole('button', { name: 'Verwerfen und öffnen' }).click();
  await expect(reopen).toHaveAttribute('aria-busy', 'true');
  await page.clock.fastForward(10_000);
  await page.evaluate(() => {
    window.recordMode = 'clean';
    window.invoiceRevision = 2;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(page.getByRole('main').getByText(clearCheck)).toBeVisible();
  await expect(number).toBeDisabled();
  await page.clock.fastForward(6_000);
  const banner = page.getByRole('alert');
  await expect(banner).toContainText('Die Ansicht ist noch nicht aktuell.');
  await expect(banner).not.toContainText('gespeichert');
  await expect(save).toBeDisabled();
  await expect(number).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Freigeben' })).toHaveCount(0);
  await page.evaluate(() => {
    window.invoiceRevision = 3;
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(number).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Freigeben' })).toBeEnabled();
  expect(await writes(page)).toHaveLength(1);
});

test('a retry keeps edits, version and key across resizes and shows the new version', async ({ page }) => {
  await mount(page, 'mismatch');
  await page.getByRole('button', { name: 'Werte korrigieren' }).click();
  const number = page.getByLabel('Rechnungsnummer');
  await expect(number).toHaveValue('NL-204518');
  await number.fill('E-2');
  await refreshInvoice(page);
  await expect(page.getByRole('main').getByText(clearCheck)).toBeVisible();
  await expect(number).toHaveValue('E-2');
  const save = page.getByRole('button', { name: 'Werte speichern' });
  await clickInFacts(save);
  await expectHeldWrite(page, 'review');
  await page.getByRole('link', { name: 'Eingangsrechnungen' }).click();
  await expect(page.getByRole('button', { name: 'Verwerfen', exact: true })).toBeDisabled();
  await page.getByRole('alertdialog').getByText('Abbrechen').click();
  const competing = /Freigeben|Weitere Aktionen|Skonto bis bearbeiten/;
  await expect(page.getByRole('button', { name: competing })).toHaveCount(0);
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await answerHeldWrite(page, 'save_failed');
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(number).toHaveValue('E-2');
  }
  await clickInFacts(save);
  await expectHeldWrite(page, 'review', 'review');
  const [original, retry] = await writes(page);
  const edits = { invoiceNumber: 'E-2' };
  expect(original).toMatchObject({ version: 2, attemptKey: expect.any(String), edits });
  expect(retry).toEqual(original);
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('main').getByText('Neu-3')).toBeVisible();
  await expect(number).toHaveValue('E-2');
  await clickInFacts(page.getByRole('button', { name: 'Neue Fassung öffnen' }));
  await expect(page.getByRole('alertdialog').getByText('Verwerfen und öffnen')).toBeVisible();
});

for (const [result, exit] of [
  ['stale_version', 'Abbrechen'],
  ['stale_version', 'Escape'],
  ['replayed', 'Schließen'],
  ['replayed', 'Escape'],
] as const)
  test('supplier refresh after ' + result + ' stays read-only after ' + exit, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-10T10:00:00Z') });
    await mount(page, 'standard', exit === 'Escape' ? 375 : 1280);
    await page.getByRole('button', { name: 'Lieferant zuordnen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Zuordnen', exact: true }).click();
    await expectHeldWrite(page, 'review');
    await expect(dialog.getByRole('button', { name: 'Schließen' })).toBeDisabled();
    if (exit !== 'Escape') await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await answerHeldWrite(page, result);
    if (result === 'stale_version') {
      const reopen = dialog.getByRole('button', { name: 'Neue Fassung öffnen' });
      await reopen.click();
      await expect(reopen).toHaveAttribute('aria-busy', 'true');
    } else
      await expect(
        page.getByRole('alert', { includeHidden: true }).getByText('Lieferant zugeordnet.'),
      ).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Schließen' })).toBeEnabled();
    await expect(dialog.getByRole('button', { name: 'Zuordnen', exact: true })).toBeDisabled();
    const retry = page.getByRole('button', { name: 'Erneut versuchen' });
    if (exit === 'Escape') {
      await page.clock.fastForward(10_000);
      await page.keyboard.press('Escape');
    } else {
      await page.clock.fastForward(16_000);
      await expect(retry).toBeEnabled();
      await dialog.getByRole('button', { name: exit, exact: true }).click();
    }
    await expect(dialog).toHaveCount(0);
    const competing =
      /Lieferant zuordnen|Werte korrigieren|Freigeben|Ablehnen|Strittig|Weitere Aktionen|Skonto bis bearbeiten/i;
    await expect(page.getByRole('button', { name: competing })).toHaveCount(0);
    if (exit === 'Escape') await page.clock.fastForward(6_000);
    await expect(page.getByRole('main').getByText(/Die Ansicht ist noch nicht aktuell/)).toBeVisible();
    await expect(retry).toBeEnabled();
    await expect(retry).toBeFocused();
    await page.evaluate(() => {
      window.recordMode = 'clean';
    });
    await retry.click();
    await expect(page.getByRole('main').getByText(clearCheck)).toBeVisible();
    await expect(page.getByRole('button', { name: competing })).toHaveCount(0);
    await page.clock.fastForward(16_000);
    await page.evaluate(() => {
      window.invoiceRevision = 3;
    });
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Freigeben' })).toBeEnabled();
    expect(await writes(page)).toHaveLength(1);
  });

test('an approval from elsewhere keeps the pending assignment open and then offers the payment', async ({
  page,
}) => {
  await mount(page, 'standard');
  await page.getByRole('button', { name: 'Lieferant zuordnen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Zuordnen', exact: true }).click();
  await expectHeldWrite(page, 'review');
  await page.evaluate(() => {
    window.invoiceState = 'approved';
    window.paymentMode = 'open';
  });
  await refreshInvoice(page);
  await expect(page.getByRole('region', { name: 'Zahlungen', includeHidden: true })).toHaveCount(1);
  await expect(dialog).toBeVisible();
  await answerHeldWrite(page, 'stale_version');
  // An approved invoice takes no supplier any more, so the answered dialog closes itself.
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zahlung erfassen' })).toBeEnabled();
  expect(await writes(page)).toHaveLength(1);
});

test('assignment names every duplicate and needs a reason before sending all ids', async ({ page }) => {
  await mount(page, 'standard');
  await page.getByRole('button', { name: 'Lieferant zuordnen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/DE999000637/)).toBeVisible();
  await expect(dialog.getByText(/GmbH \(neu\)/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Zuordnen', exact: true }).click();
  await expectHeldWrite(page, 'review');
  await answerHeldWrite(page, 'supplier_invoice_duplicate');
  await expect(dialog.getByRole('link', { name: 'Ansehen' })).toHaveCount(2);
  const accept = dialog.getByRole('button', { name: 'Trotzdem aufnehmen' });
  await accept.click();
  await expect(dialog.getByLabel('Grund')).toBeFocused();
  await dialog.getByLabel('Grund').fill('Zweite Lieferung');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog.getByLabel('Grund')).toHaveValue('Zweite Lieferung');
  await accept.click();
  await expectHeldWrite(page, 'review', 'review');
  const invoiceIds = ['40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002'];
  expect((await writes(page))[1]).toMatchObject({ duplicateOf: { invoiceIds, reason: 'Zweite Lieferung' } });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});

test('a discarded scan can be rejected without a values write', async ({ page }) => {
  await mount(page, 'pdf-scan');
  await page.getByLabel('Rechnungsnummer').fill('E-1');
  await clickInFacts(page.getByRole('button', { name: 'Abbrechen' }));
  await page.getByRole('alertdialog').getByText('Verwerfen', { exact: true }).click();
  await expect(page.getByLabel('Rechnungsnummer')).toHaveValue('');
  await page.getByRole('button', { name: 'Ablehnen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Nie bestellt');
  await dialog.getByRole('button', { name: 'Ablehnen' }).click();
  await expectHeldWrite(page, 'reject');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('button', { name: 'Werte speichern' })).toHaveCount(0);
});

test('only the supplier review asks before discarding a changed assignment', async ({ page }) => {
  await mount(page, 'standard');
  const open = page.getByRole('button', { name: 'Lieferant zuordnen' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Lieferant zuordnen' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await open.click();
  const supplier = dialog.getByRole('combobox', { name: 'Lieferant' });
  await supplier.click();
  await page.getByRole('button', { name: 'Neuen Lieferanten anlegen' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Nord');
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(supplier).toContainText('Nord');
  for (const gesture of ['Escape', 'outside']) {
    if (gesture === 'Escape') await page.keyboard.press('Escape');
    else await page.mouse.click(12, 12);
    const question = page.getByRole('alertdialog', { includeHidden: true });
    await expect(question).toHaveCount(1);
    await expect(question).toHaveAccessibleName('Ungespeicherte Änderungen verwerfen?');
    await question.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(question).toHaveCount(0);
    await expect(supplier).toContainText('Nord');
  }
});

test('a new supplier name in invoice assignment would be lost and asks before closing', async ({ page }) => {
  await mount(page, 'standard');
  await page.getByRole('button', { name: 'Lieferant zuordnen' }).click();
  await page.getByRole('combobox', { name: 'Lieferant' }).click();
  await page.getByRole('button', { name: 'Neuen Lieferanten anlegen' }).click();
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Nord');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zurück' }).click();
  await expect(name).toHaveValue('Nord');
});
