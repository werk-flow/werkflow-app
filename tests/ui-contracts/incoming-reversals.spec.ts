import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, nextStepPanel, openContractFixture } from './open-fixture';

type World = NonNullable<Window['invoiceEntries']>;
async function open(
  page: Page,
  world: Partial<World> = {},
  comparison: Window['comparisonMode'] | 'none' = 'fits',
) {
  await page.addInitScript(
    ([entries, mode]) => {
      window.recordMode = 'clean';
      window.invoiceState = 'approved';
      window.invoiceEntries = { undone: {}, ...entries };
      if (mode !== 'none') window.comparisonMode = mode;
    },
    [world, comparison] as const,
  );
  await openContractFixture(page, 'incoming-record', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Handel Nord',
  });
}
/** A read of the page, with what the database holds by then. */
const refresh = (page: Page, change: Partial<World> = {}) =>
  page.evaluate((next) => {
    if (window.invoiceEntries) window.invoiceEntries = { ...window.invoiceEntries, ...next };
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, change);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const calls = (page: Page) => page.evaluate(() => window.uiContractWrites.calls);
const menus = (page: Page) => page.getByRole('main').getByRole('button', { name: 'Aktionen öffnen' });
async function start(page: Page, region: string) {
  // Sections above that still load move the row when they arrive, which closes its open menu.
  await expect(page.getByRole('main').getByRole('status', { name: /geladen/ })).toHaveCount(0);
  await section(page, region).getByRole('listitem').getByRole('button', { name: 'Aktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Zurücknehmen' }).click();
  return page.getByRole('dialog');
}

const entries = [
  {
    kind: 'order',
    region: 'Bestellung und Lieferung',
    row: 'Bestellung B-2026-0214',
    what: 'die Zuordnung der Bestellung',
    effect:
      'WerkFlow vergleicht Rechnung NL-204518 neu, diesmal ohne die manuelle Zuordnung zu Bestellung B-2026-0214.',
    missing: 'link_not_found',
    after: 'Noch 1.341,13 € offen',
  },
  {
    kind: 'assignment',
    region: 'Erwartete Gutschrift',
    row: 'Gutschrift GS-30131 zugeordnet',
    what: 'die Zuordnung der Gutschrift',
    effect:
      'Für Rechnung NL-204518 erwartest du die 146,37 € aus Gutschrift GS-30131 wieder und bestehende Verrechnungen bleiben erhalten.',
    missing: 'entry_not_found',
    after: 'Noch 1.341,13 € offen',
  },
  {
    kind: 'setOff',
    region: 'Zahlungen',
    row: 'Verrechnet mit Gutschrift GS-30131',
    what: 'die Verrechnung',
    effect:
      'WerkFlow berechnet die offenen Beträge von Rechnung NL-204518 und Gutschrift GS-30131 ohne die Verrechnung über 146,37 € neu.',
    missing: 'set_off_not_found',
    after: 'Noch 1.487,50 € offen',
  },
] as const;

for (const [index, { kind, region, row, what, effect, missing, after }] of entries.entries()) {
  test('a failure and a lost answer keep the one attempt to take back: ' + kind, async ({ page }) => {
    await page.setViewportSize({ width: index ? 375 : 1280, height: 812 });
    await open(page);
    const item = section(page, region).getByRole('listitem');
    await expect(item).toContainText(row);
    await expect(item).toContainText('erfasst von Mara Muster');
    const dialog = await start(page, region);
    await expect(dialog).toHaveAccessibleName(what.replace('die ', '') + ' zurücknehmen');
    await expect(dialog).toHaveAccessibleDescription(effect);
    const reason = dialog.getByLabel('Grund');
    await expect(reason).toBeFocused();
    await button(page, 'Zurücknehmen').click();
    await expect(dialog).toContainText('Gib einen Grund an.');
    expect(await calls(page)).toEqual([]);

    await reason.fill('Falsch zugeordnet');
    await button(page, 'Zurücknehmen').click();
    await expectHeldWrite(page, kind);
    await expect(button(page, 'Wird zurückgenommen…')).toBeDisabled();
    await expect(reason).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await answerHeldWrite(page, 'save_failed');
    await expect(dialog.getByRole('alert')).toHaveText(
      `WerkFlow konnte ${what} nicht zurücknehmen. Versuche es erneut.`,
    );
    await reason.fill('Falscher Beleg');
    await button(page, 'Zurücknehmen').click();
    await expectHeldWrite(page, kind, kind);
    await answerHeldWrite(page, 'lost');
    await expect(dialog.getByRole('alert')).toHaveText(
      `Es ist unklar, ob ${what} zurückgenommen wurde. Versuche es mit denselben Angaben erneut.`,
    );
    await expect(reason).not.toBeEditable();
    await expect(reason).toBeEnabled();
    await expect(button(page, 'Abbrechen')).toHaveCount(0);
    // The button and the X only close the dialog.
    await expect(dialog.getByRole('button', { name: 'Schließen' })).toHaveCount(2);
    // A refusal before the key is checked says nothing about the lost attempt.
    await button(page, 'Erneut versuchen').click();
    await expectHeldWrite(page, kind, kind, kind);
    await answerHeldWrite(page, 'not_authorized');
    await expect(reason).not.toBeEditable();
    await button(page, 'Erneut versuchen').click();
    await expectHeldWrite(page, kind, kind, kind, kind);
    const [first, second, ...repeated] = await calls(page);
    const key = { attemptKey: expect.any(String), organizationId: 'contract-organization' };
    expect(second?.input).toMatchObject({ kind, reason: 'Falscher Beleg', ...key });
    expect(first?.input).toEqual({ ...Object(second?.input), reason: 'Falsch zugeordnet' });
    for (const call of repeated) expect(call).toEqual(second);
    await answerHeldWrite(page, null);

    await expect(dialog).toHaveCount(0);
    await expect(visibleText(page, what.replace('die', 'Die') + ' ist zurückgenommen.')).toBeVisible();
    await expect(item).toHaveCount(1);
    await expect(item).toContainText('Zurückgenommen am 28.12.2026 von Mara Muster: Falscher Beleg');
    await expect(item.getByRole('button')).toHaveCount(0);
    await expect(item.locator(':focus')).toHaveCount(1);
    await expect(nextStepPanel(page).filter({ visible: true })).toContainText(after);
  });

  test('an entry somebody else took back offers no second attempt: ' + kind, async ({ page }) => {
    await open(page);
    const dialog = await start(page, region);
    await dialog.getByLabel('Grund').fill('Falsch');
    await button(page, 'Zurücknehmen').click();
    await answerHeldWrite(page, missing);
    await expect(dialog.getByRole('alert')).toHaveText('Dieser Eintrag ist nicht verfügbar.');
    await expect(button(page, 'Zurücknehmen')).toBeDisabled();
    await button(page, 'Abbrechen').click();
    const item = section(page, region).getByRole('listitem');
    await expect(item).toContainText('von Mara Muster: Von Kim');
    await expect(item.getByRole('button')).toHaveCount(0);
  });

  test('every menu and the payment wait for the read with this reversal: ' + kind, async ({ page }) => {
    await open(page, { deferred: true });
    await expect(menus(page)).toHaveCount(3);
    const dialog = await start(page, region);
    await dialog.getByLabel('Grund').fill('Falsch');
    await button(page, 'Zurücknehmen').click();
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
    const locked = async () => {
      for (const menu of await menus(page).all()) await expect(menu).toBeDisabled();
      await expect(menus(page)).toHaveCount(3);
      // Only the row that saves is busy. The others keep their dots.
      for (const entry of entries)
        await expect(
          section(page, entry.region).getByRole('listitem').getByRole('button', { name: 'Aktionen öffnen' }),
        ).toHaveJSProperty('ariaBusy', entry.kind === kind ? 'true' : null);
      await expect(button(page, 'Zahlung erfassen')).toBeDisabled();
    };
    await locked();
    // A read from before the save, and one that holds only the reversal of another entry.
    const unrelated = kind === 'order' ? 'assignment' : 'order';
    await refresh(page, { undone: {} });
    await locked();
    await refresh(page, { undone: { [unrelated]: 'Anderer Eintrag' } });
    await expect(page.getByRole('main')).toContainText('Anderer Eintrag');
    await expect(button(page, 'Zahlung erfassen')).toBeDisabled();
    await refresh(page, { undone: { [kind]: 'Falsch' } });
    await expect(button(page, 'Zahlung erfassen')).toBeEnabled();
    for (const menu of await menus(page).all()) await expect(menu).toBeEnabled();
  });
}

test('the amount stays beside the first line of a title that wraps', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page);
  const item = section(page, 'Zahlungen').getByRole('listitem');
  const middle = (text: string) =>
    item.getByText(text, { exact: true }).evaluate((element) => {
      const [line] = element.getClientRects();
      return line ? line.top + line.height / 2 : null;
    });
  // The number is the title's second line.
  const [title, number, amount] = [
    await middle('Verrechnet mit Gutschrift GS-30131'),
    await middle('GS-30131'),
    await middle('146,37 €'),
  ];
  expect(number).toBeGreaterThan(Number(title) + 10);
  expect(Math.abs(Number(amount) - Number(title))).toBeLessThanOrEqual(2);
});

test('closing after a lost answer offers the entry again only from a newer read', async ({ page }) => {
  await open(page);
  const dialog = await start(page, 'Zahlungen');
  await dialog.getByLabel('Grund').fill('Falsch');
  await button(page, 'Zurücknehmen').click();
  // The first attempt was saved. Only its answer got lost.
  await page.evaluate(() => {
    if (window.invoiceEntries) window.invoiceEntries.undone = { setOff: 'Falsch' };
  });
  await answerHeldWrite(page, 'lost');
  await expect(dialog).toContainText('Es ist unklar');
  await dialog.locator('form').getByRole('button', { name: 'Schließen' }).click();
  await expect(dialog).toHaveCount(0);
  const item = section(page, 'Zahlungen').getByRole('listitem');
  await expect(item).toContainText('Zurückgenommen am 28.12.2026');
  await expect(item.getByRole('button')).toHaveCount(0);
  await expect(button(page, 'Zahlung erfassen')).toBeEnabled();
});

test('a refused reopening names no step while an earlier answer is missing', async ({ page }) => {
  await open(page, { unseen: true, note: true }, 'none');
  await button(page, 'Weitere Aktionen').click();
  await page.getByRole('menuitem', { name: 'Wieder öffnen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Grund').fill('Falsch');
  await button(page, 'Wieder öffnen').click();
  await answerHeldWrite(page, 'lost');
  await dialog.getByLabel('Grund').fill('Falscher Beleg');
  await button(page, 'Wieder öffnen').click();
  await expectHeldWrite(page, 'reopen', 'reopen');
  await refresh(page, { unseen: false });
  await answerHeldWrite(page, 'credit_note_in_use');
  // The lost attempt hides every menu, so the step would lead nowhere.
  await expect(dialog.getByRole('alert')).toHaveText('Diese Gutschrift ist einer Rechnung zugeordnet.');
});

test('a failed history read keeps the last rows without their menus and retries there', async ({ page }) => {
  await open(page);
  await expect(menus(page)).toHaveCount(3);
  await refresh(page, { failed: true });
  for (const { region, row } of entries.slice(0, 2)) {
    const shown = section(page, region);
    await expect(shown).toContainText(row);
    await expect(shown.getByRole('button', { name: 'Aktionen öffnen' })).toHaveCount(0);
  }
  const notice = page
    .getByRole('status')
    .filter({ hasText: 'Die Zuordnungen konnten nicht geladen werden.' });
  await expect(notice).toHaveCount(2);
  // The set-off comes with the payments, whose own read succeeded.
  await expect(menus(page)).toHaveCount(1);
  await page.evaluate(() => {
    if (window.invoiceEntries) window.invoiceEntries.failed = false;
  });
  const credits = page
    .getByRole('main')
    .locator('[data-stale]')
    .filter({ has: section(page, 'Erwartete Gutschrift') });
  await credits.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(notice).toHaveCount(0);
  await expect(menus(page)).toHaveCount(3);
});

for (const { state, note, region, row } of [
  { state: 'approved', note: true, region: 'Erwartete Gutschrift', row: 'Rechnung NL-204518 zugeordnet' },
  { state: 'to_check', note: false, region: 'Verlauf', row: 'Bestellung B-2026-0214' },
] as const)
  test('a failed read after an empty history offers its retry: ' + state, async ({ page }) => {
    await open(page, { note, unseen: true }, 'none');
    await expect(section(page, 'Zahlungen')).toBeVisible();
    await page.evaluate((next) => {
      window.invoiceState = next;
    }, state);
    await refresh(page);
    const shown = section(page, region);
    await refresh(page, { unseen: false, failed: true });
    await expect(shown).toContainText('Die Zuordnungen konnten nicht geladen werden');
    await page.evaluate(() => {
      if (window.invoiceEntries) window.invoiceEntries.failed = false;
    });
    await shown.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(shown.getByRole('listitem').filter({ hasText: row })).toBeVisible();
  });

for (const answer of ['lost', null])
  test(`a set-off taken back does not lock a document reopened meanwhile: ${answer ?? 'saved'}`, async ({
    page,
  }) => {
    await open(page, { deferred: true });
    const dialog = await start(page, 'Zahlungen');
    await dialog.getByLabel('Grund').fill('Falsch');
    await button(page, 'Zurücknehmen').click();
    await page.evaluate(() => {
      window.invoiceState = 'to_check';
    });
    await answerHeldWrite(page, answer);
    if (answer) await dialog.locator('form').getByRole('button', { name: 'Schließen' }).click();
    await expect(dialog).toHaveCount(0);
    await refresh(page);
    await expect(button(page, 'Freigeben')).toBeEnabled();
  });

test('a first failed history read leaves the comparison and the payments in place', async ({ page }) => {
  await open(page, { failed: true });
  for (const region of ['Erwartete Gutschrift', 'Bestellung und Lieferung'])
    await expect(section(page, region)).toContainText('Die Zuordnungen konnten nicht geladen werden');
  await expect(section(page, 'Bestellung und Lieferung')).toContainText('überein');
  await expect(button(page, 'Zahlung erfassen')).toBeEnabled();
  await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
});

test('a manual order without a comparison stays in the history', async ({ page }) => {
  await open(page, {}, 'none');
  const dialog = await start(page, 'Verlauf');
  await expect(dialog).toHaveAccessibleDescription(
    'Bestellung B-2026-0214 ist danach der Rechnung NL-204518 nicht mehr manuell zugeordnet.',
  );
  await page.keyboard.press('Escape');
  await expect(section(page, 'Verlauf').getByRole('button', { name: 'Aktionen öffnen' })).toBeFocused();
});

test('a receipt beside another expectation names its own one', async ({ page }) => {
  await open(page, { several: true });
  const credits = section(page, 'Erwartete Gutschrift');
  await expect(credits.getByRole('group', { name: 'Ersatzteil' })).toBeVisible();
  await expect(credits.getByRole('listitem')).toContainText('22.12.2026 · Preisnachlass fehlt.');
});

test('the credit note leads to both entries, and reopens when both are taken back', async ({ page }) => {
  await open(page, { note: true }, 'none');
  for (const [region, row] of [
    ['Erwartete Gutschrift', 'Rechnung NL-204518 zugeordnet'],
    ['Zahlungen', 'Verrechnet mit Rechnung NL-204518'],
  ] as const) {
    await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
    await expect(section(page, region).getByRole('link', { name: row })).toHaveAttribute(
      'href',
      /eingang\/.*2$/,
    );
    const dialog = await start(page, region);
    await expect(dialog).toContainText('Rechnung NL-204518');
    await expect(dialog).toContainText('Gutschrift GS-30131');
    await dialog.getByLabel('Grund').fill('Falsch');
    await button(page, 'Zurücknehmen').click();
    await answerHeldWrite(page, null);
    await expect(section(page, region)).toContainText('Zurückgenommen am');
  }
  await expect(nextStepPanel(page).filter({ visible: true })).toContainText('146,37 € Guthaben');
  await button(page, 'Weitere Aktionen').click();
  await expect(page.getByRole('menuitem', { name: 'Wieder öffnen' })).toBeEnabled();
});

for (const [code, world, text] of [
  ['credit_still_expected', {}, 'zuerst die Zuordnung der Gutschrift zurück.'],
  ['credit_still_expected', { undone: { assignment: 'Falsch' } }, 'zuerst „Nicht mehr erwarten“.'],
  ['credit_note_in_use', { note: true }, 'zuerst die Zuordnung zur Rechnung zurück.'],
  [
    'supplier_invoice_set_off',
    { note: true, undone: { assignment: 'Falsch' } },
    'Nimm unter „Zahlungen“ zuerst die Verrechnung zurück.',
  ],
  ['credit_still_expected', { creditsFailed: true }, 'Zu dieser Rechnung wird noch eine Gutschrift'],
  ['credit_still_expected', { failed: true }, 'Zu dieser Rechnung wird noch eine Gutschrift erwartet'],
] as const)
  test(`an outdated page that tries to reopen names the step: ${text}`, async ({ page }) => {
    await open(page, { unseen: true, note: 'note' in world }, 'none');
    await button(page, 'Weitere Aktionen').click();
    await page.getByRole('menuitem', { name: 'Wieder öffnen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Grund').fill('Falsch');
    await button(page, 'Wieder öffnen').click();
    await expectHeldWrite(page, 'reopen');
    await refresh(page, { unseen: false, ...world });
    await answerHeldWrite(page, code);
    await expect(dialog.getByRole('alert')).toContainText(text);
    await expect(dialog.getByLabel('Grund')).toHaveValue('Falsch');
    // The same attempt would fail again, so the dialog leads back to the page.
    await expect(button(page, 'Wieder öffnen')).toHaveCount(0);
    await button(page, 'Rechnung prüfen').click();
    await expect(dialog).toHaveCount(0);
    await expect(button(page, 'Weitere Aktionen')).toHaveCount(0);
  });
