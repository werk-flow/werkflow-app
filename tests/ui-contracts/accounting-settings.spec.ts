import { test, expect, type Page, type TestInfo, type Locator } from '@playwright/test';
import { appFonts } from './app-fonts';
import { switchScheme } from '@/lib/testing/scheme';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function open(
  page: Page,
  state: 'empty' | 'saved' | 'failed' | 'loading',
  width = 375,
  role: 'admin' | 'buero' = 'buero',
  query = '',
) {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
  await page.route('http://localhost/logo-text-dark.svg', (route) =>
    route.fulfill({ path: 'public/logo-text-dark.svg', contentType: 'image/svg+xml' }),
  );
  await page.addInitScript(
    ({ role, state, query }) => {
      window.sidebarFitRole = role;
      window.sidebarSettings = 'section';
      window.accountingState = state;
      if (location.pathname === '/ui-contracts')
        history.replaceState(null, '', '/einstellungen/buchhaltung' + query);
    },
    { role, state, query },
  );
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    heading: 'Buchhaltung',
    extraCss: appFonts(),
  });
  await page.evaluate(() => document.fonts.ready);
  if (width > 375) {
    await expect(page.getByRole('combobox', { name: 'Organisation wählen' })).toBeVisible();
    await page.getByRole('img', { name: 'WerkFlow' }).evaluate((image) => {
      if (image instanceof HTMLImageElement) return image.decode();
    });
  }
}
function card(page: Page, text: string) {
  return page
    .getByRole('form')
    .locator('[data-slot="list-row"]')
    .filter({ hasText: new RegExp('^' + text) });
}

test('only used or mapped cases stand open and short fields share a 44 px line on a phone', async ({
  page,
}) => {
  await open(page, 'saved');
  await expect(page.getByRole('form')).toHaveCount(1);
  await expect(
    page.getByRole('main').getByText(/Zuletzt gespeichert am 15.12.2026 von Mara Muster/),
  ).toBeVisible();
  const numbers = page.getByRole('textbox', { name: 'Konto', exact: true });
  await expect(numbers).toHaveCount(6);
  const first = card(page, 'Rechnungen mit 19 % USt.');
  const last = card(page, 'Abschlagsrechnungen mit 0 % USt.').getByLabel('Konto');
  await expect(card(page, 'Anzahlungsrechnungen mit 7 % USt.').getByLabel('Konto')).toHaveValue('');
  const key = first.getByLabel('Steuerschlüssel');
  const box = await first.getByLabel('Konto').boundingBox();
  expect(box?.height).toBe(44);
  expect(await key.boundingBox()).toMatchObject({ height: 44, y: box?.y });
  const folded = page.getByRole('button', { name: '3 Fälle, die es bei euch noch nicht gab' });
  await folded.click();
  await expect(numbers).toHaveCount(9);
  await last.fill('0000');
  await folded.click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(last).toBeFocused();
  await expect(last).toHaveAccessibleDescription(/mindestens eine/);
  await folded.click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(last).toBeFocused();
});
test('a first save offers no examples or selected values and validates right beside each field', async ({
  page,
}) => {
  await open(page, 'empty', 1280, 'admin');
  await expect(page.getByRole('main').getByText(/Zuletzt gespeichert/)).toHaveCount(0);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Fälle/ })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Konto', exact: true })).toHaveCount(9);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByLabel('Beraternummer')).toBeFocused();
  await expect(page.getByLabel('Stellen der Sachkonten')).toHaveAccessibleDescription(
    /Gib 4 bis 8 Ziffern an/,
  );
});
test('an unavailable mapping leaves only retry, without an editable blank form', async ({ page }) => {
  await open(page, 'failed');
  await expect(page.getByRole('main').getByText('Die Angaben konnten nicht geladen werden')).toBeVisible();
  await expect(page.getByRole('button', { name: /erneut versuchen/i })).toBeVisible();
  await expect(page.getByRole('form')).toHaveCount(0);
});

test('a lost answer reuses the key, a later edit survives the save and a stale save explains the conflict', async ({
  page,
}) => {
  await open(page, 'saved', 1280);
  const save = page.getByRole('button', { name: 'Speichern' });
  const client = page.getByLabel('Mandantennummer');
  await client.fill('54321');
  await client.press('Enter');
  await expectHeldWrite(page, 'mapping');
  await answerHeldWrite(page, 'update_failed');
  await expect(page.getByRole('form')).toContainText('Versuche es erneut.');
  await save.click();
  await expectHeldWrite(page, 'mapping', 'mapping');
  const calls = () => page.evaluate(() => window.uiContractWrites.calls.map((c) => c.input));
  const [first, retry] = await calls();
  expect(first).toMatchObject({ version: 2, draft: { client: '54321' }, attemptKey: expect.any(String) });
  expect(retry).toEqual(first);
  await client.fill('12345');
  await answerHeldWrite(page, null);
  await expect(client).toHaveValue('12345');
  await save.click();
  await expectHeldWrite(page, 'mapping', 'mapping', 'mapping');
  expect((await calls())[2]).toMatchObject({ version: 3, draft: { client: '12345' } });
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('form')).toContainText(
    'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu.',
  );
});

async function refresh(page: Page) {
  await page.evaluate(() => window.refreshAccounting());
  await expect(page.getByRole('main').getByText(/von Jan Muster/)).toBeVisible();
}

test('a failed refresh keeps the expanded form and newer edits but blocks saving until retry', async ({
  page,
}, info) => {
  await open(page, 'saved');
  const save = page.getByRole('button', { name: 'Speichern' });
  const client = page.getByLabel('Mandantennummer');
  await client.fill('54321');
  await save.click();
  await expectHeldWrite(page, 'mapping');
  await client.fill('12345');
  const fold = page.getByRole('button', { name: /3 Fälle/ });
  await fold.click();
  await answerHeldWrite(page, null);
  await page.evaluate(() => window.refreshAccounting('failed'));
  await expect(page.getByRole('button', { name: /erneut versuchen/i })).toBeVisible();
  const retained = page
    .getByRole('main')
    .locator('form')
    .filter({ hasText: /Konten/ });
  await expect(retained).toBeVisible();
  await expect(retained.getByLabel('Mandantennummer')).toHaveValue('12345');
  await expect(retained.getByText(/3 Fälle/)).toHaveAttribute('aria-expanded', 'true');
  await expect(retained.getByText('Speichern', { exact: true })).toBeDisabled();
  await page.screenshot({ path: info.outputPath('settings-retained.png'), animations: 'disabled' });
  await page.getByRole('button', { name: /erneut versuchen/i }).click();
  await refresh(page);
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(save).toBeEnabled();
  await expect(client).toHaveValue('12345');
  await save.click();
  await expectHeldWrite(page, 'mapping', 'mapping');
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
    version: 3,
    draft: { client: '12345' },
  });
});

test('reverting an edit adopts both the fresh version and its account before saving', async ({ page }) => {
  await open(page, 'saved');
  const client = page.getByLabel('Mandantennummer');
  await client.fill('2');
  await client.fill('10815');
  await refresh(page);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'mapping');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    version: 3,
    draft: { accounts: expect.arrayContaining([expect.objectContaining({ number: '4400' })]) },
  });
});

for (const refusal of [null, 'stale_version'] as const)
  test(`an account stays in its disclosure after a ${refusal ?? 'successful'} save and refresh`, async ({
    page,
  }) => {
    await open(page, 'saved');
    const fold = page.getByRole('button', { name: /3 Fälle/ });
    await fold.click();
    const account = card(page, 'Anzahlungsrechnungen mit 0 %').getByLabel('Konto');
    await account.fill('0000');
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(account).toBeFocused();
    await account.fill('4321');
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expectHeldWrite(page, 'mapping');
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await answerHeldWrite(page, refusal);
    await refresh(page);
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(account).toHaveValue('4321');
    await fold.click();
    await expect(account).toBeHidden();
  });

test('focus follows visible rows before invalid rows in the disclosure', async ({ page }) => {
  await open(page, 'saved');
  const visible = card(page, 'Abschlagsrechnungen mit 19 %').getByLabel('Konto');
  await visible.fill('0');
  await page.getByRole('button', { name: /3 Fälle/ }).click();
  await card(page, 'Anzahlungsrechnungen mit 0 %').getByLabel('Konto').fill('0');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(visible).toBeFocused();
});

for (const width of [375, 1280])
  test(`the first field stays in place after loading at ${width} px`, async ({ page }) => {
    await open(page, 'loading', width);
    const field = page.getByRole('main').locator('[data-slot="field"]').filter({ hasText: 'Beraternummer' });
    const before = await field.boundingBox();
    expect(before).not.toBeNull();
    await refresh(page);
    expect((await field.boundingBox())?.y).toBe(before?.y);
  });

for (const width of [375, 1280])
  test(`the customer numbers keep their height after loading at ${width} px`, async ({ page }) => {
    await open(page, 'loading', width);
    const main = page.getByRole('main');
    const group = main.getByRole('heading', { name: 'Debitorennummern' }).locator('xpath=../..');
    const before = await group.boundingBox();
    expect(before).not.toBeNull();
    await refresh(page);
    await expect(main.getByText(/eine Nummer\. Fehlt eine/)).toBeVisible();
    expect((await group.boundingBox())?.height).toBe(before?.height);
  });

for (const role of ['admin', 'buero'] as const)
  for (const width of [375, 1280]) {
    test(`@ACCEPT Buchhaltung ${role} ${width}`, async ({ page }, info) => {
      await open(page, 'saved', width, role);
      const save = page.getByRole('button', { name: 'Speichern' });
      const capture = async (state: string) => {
        for (const scheme of ['light', 'dark'] as const) {
          await switchScheme(page, scheme);
          await page.screenshot({
            path: info.outputPath(`${role}-${width}-${state}-${scheme}.png`),
            animations: 'disabled',
          });
        }
      };
      await expect(page.getByLabel('Beraternummer')).toHaveValue('1234567');
      await capture('saved');
      if (width === 375) {
        await page
          .getByRole('heading', { name: 'Konten', exact: true })
          .evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await capture('accounts');
      }
      await save.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture('bottom');
      if (role === 'admin') return;
      await page.getByRole('button', { name: /3 Fälle/ }).click();
      await save.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture('expanded');
      await page.getByLabel('Beraternummer').fill('9');
      await save.click();
      await expect(page.getByLabel('Beraternummer')).toBeFocused();
      await capture('invalid');
    });
  }
test('@ACCEPT Buchhaltung month picker at 375 px', async ({ page }, info) => {
  await open(page, 'empty');
  const month = page.getByRole('combobox', { name: 'Wirtschaftsjahr beginnt im' });
  await expect(month).toHaveText('Monat wählen');
  expect((await month.boundingBox())?.height).toBe(44);
  await month.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  for (const state of ['closed', 'open'] as const) {
    if (state === 'open') {
      await month.click();
      await expect(page.getByRole('option')).toHaveCount(12);
    }
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await page.screenshot({
        path: info.outputPath(`buero-375-month-${state}-${scheme}.png`),
        animations: 'disabled',
      });
    }
  }
  await page.getByRole('option', { name: 'Dezember' }).click();
  await expect(month).toHaveText('Dezember');
});

for (const state of ['empty', 'failed', 'loading'] as const)
  for (const width of [375, 1280]) {
    test(`@ACCEPT Buchhaltung ${state} ${width}`, async ({ page }, info) => {
      await open(page, state, width);
      const main = page.getByRole('main');
      if (state === 'loading')
        await expect(
          main.locator('[aria-busy=true]').filter({ hasText: 'Angaben der Steuerberatung' }),
        ).toBeVisible();
      else if (state === 'empty') await expect(main.getByLabel('Beraternummer')).toHaveValue('');
      else await expect(main.getByRole('button', { name: /erneut versuchen/i })).toBeVisible();
      for (const scheme of ['light', 'dark'] as const) {
        await switchScheme(page, scheme);
        await page.screenshot({
          path: info.outputPath(`buero-${width}-${state}-${scheme}.png`),
          animations: 'disabled',
        });
      }
      if (state !== 'empty') return;
      await main
        .getByRole('button', { name: 'Speichern' })
        .evaluate((el) => el.scrollIntoView({ block: 'center' }));
      for (const scheme of ['light', 'dark'] as const) {
        await switchScheme(page, scheme);
        await page.screenshot({
          path: info.outputPath(`buero-${width}-initial-accounts-${scheme}.png`),
          animations: 'disabled',
        });
      }
    });
  }

for (const width of [375, 1280]) {
  for (const role of ['admin', 'buero'] as const) {
    test(`@ACCEPT customer numbers ${role} ${width}: retry, edit and retain a refused number`, async ({
      page,
    }, info) => {
      await open(page, 'saved', width, role);
      const main = page.getByRole('main');
      const search = main.getByRole('textbox', { name: 'Kunde oder Debitorennummer' });
      const dialog = page.getByRole('dialog');
      const number = dialog.getByRole('textbox', { name: 'Debitorennummer', exact: true });
      const save = dialog.getByRole('button', { name: 'Speichern' });
      const capture = async (state: string) => {
        for (const scheme of ['light', 'dark'] as const) {
          await switchScheme(page, scheme);
          await page.screenshot({
            path: info.outputPath(`numbers-${role}-${width}-${state}-${scheme}.png`),
            animations: 'disabled',
          });
        }
      };
      await expect(main.getByText(/^184 Kunden/)).toBeVisible();
      await expect(main.getByText('Gasthaus Am Hafen')).toHaveCount(0);
      await search.fill('West');
      await expect(main.getByText('Kein Kunde gefunden')).toBeVisible();
      await search.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture('empty');
      await page.evaluate(() => {
        window.failCustomerSearch = true;
      });
      await search.fill('hafen');
      const retry = main.getByRole('button', { name: 'Erneut versuchen' });
      await expect(retry).toBeVisible();
      await capture('failed');
      await page.evaluate(() => {
        window.failCustomerSearch = false;
      });
      await retry.click();
      await expect(main.getByText('4 Rechnungen übergeben')).toBeVisible();
      await expect(main.getByText('1 Rechnung übergeben')).toBeVisible();
      await expect(main.getByText('Noch keine Debitorennummer')).toBeVisible();
      const add = main.getByRole('button', { name: 'Nummer eintragen' });
      await add.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture('search');
      await add.click();
      await expect(number).toHaveValue('');
      await number.fill('10001');
      await expect(dialog.getByText(/Sprich das vorher/)).toHaveCount(0);
      await dialog.getByRole('button', { name: /Anderer Name/ }).click();
      await dialog.getByLabel('Länderkürzel', { exact: true }).fill('AB');
      await dialog.getByRole('button', { name: /Anderer Name/ }).click();
      await save.click();
      await expectHeldWrite(page, 'number');
      expect(await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input)).toMatchObject({
        number: '10001',
        details: { country_code: 'AB' },
        version: 0,
      });
      await answerHeldWrite(page, 'invalid_country_code');
      await expect(dialog.getByLabel('Länderkürzel', { exact: true })).toBeFocused();
      await expect(dialog.getByText(/gültiges Länderkürzel/)).toBeVisible();
      await page.keyboard.press('Escape');
      await search.fill('10007');
      await expect(main.getByRole('button', { name: 'Ändern' })).toHaveCount(1);
      await main.getByRole('button', { name: 'Ändern' }).click();
      await expect(number).toBeFocused();
      await expect(number).toHaveValue('10007');
      await expect(dialog.getByText(/Sprich das vorher/)).toHaveCount(0);
      await capture('dialog');
      await number.fill('10107');
      await expect(
        dialog.getByText(/Auf 10007 sind schon 4 Rechnungen übergeben.*nur neue gehen auf 10107/),
      ).toBeVisible();
      await capture('warning');
      await number.fill('10031');
      await number.press('Enter');
      await expectHeldWrite(page, 'number', 'number');
      await expect(dialog.getByRole('button', { name: /Speichert/ })).toBeDisabled();
      await answerHeldWrite(page, 'account_number_taken');
      await expect(dialog.getByText(/Hafenkontor Nord GmbH/)).toBeVisible();
      await expect(number).toHaveValue('10031');
      await number.fill('10107');
      await save.click();
      await expectHeldWrite(page, 'number', 'number', 'number');
      expect(await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input)).toMatchObject({
        number: '10107',
        details: null,
        version: 2,
      });
      await answerHeldWrite(page, null);
      await expect(dialog).toBeHidden();
      await expect(main.getByText('Kein Kunde gefunden')).toBeVisible();
      await search.fill('10107');
      await expect(main.getByText('Debitorennummer 10107')).toBeVisible();
      await main.getByRole('button', { name: 'Ändern' }).click();
      await number.fill('10108');
      await expect(dialog.getByText(/Sprich das vorher/)).toHaveCount(0);
    });
  }
}

async function captureNumberReview(page: Page, info: TestInfo, state: string, anchor?: Locator) {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await anchor?.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.screenshot({
        path: info.outputPath(`review-${state}-${width}-${scheme}.png`),
        animations: 'disabled',
      });
    }
  }
}

const numberSearch = (page: Page) => page.getByRole('textbox', { name: 'Kunde oder Debitorennummer' });

test('a failed mapping keeps search readable and prevents editing without the saved range', async ({
  page,
}, info) => {
  await open(page, 'failed');
  await numberSearch(page).fill('10007');
  await expect(page.getByRole('main').getByText('Debitorennummer 10007')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ändern' })).toBeDisabled();
  await captureNumberReview(page, info, 'mapping-failed');
  await refresh(page);
  await expect(page.getByRole('button', { name: 'Ändern' })).toBeEnabled();
});

test('a failed count leaves the search focused while typing the first term', async ({ page }) => {
  await page.addInitScript(() => {
    window.failCustomerSearch = true;
  });
  await open(page, 'saved');
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await page.evaluate(() => {
    window.failCustomerSearch = false;
  });
  await numberSearch(page).focus();
  await page.keyboard.type('hafen');
  await expect(numberSearch(page)).toBeFocused();
  await expect(numberSearch(page)).toHaveValue('hafen');
  await expect(page.getByRole('main').getByText('Gasthaus Am Hafen')).toBeVisible();
});

test('a failed post-save refresh keeps the rows and prevents a second edit until retry', async ({
  page,
}, info) => {
  await open(page, 'saved');
  await numberSearch(page).fill('hafen');
  const edit = (name: string) =>
    page.getByRole('group', { name, exact: true }).getByRole('button', { name: 'Ändern' });
  await edit('Gasthaus Am Hafen').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Debitorennummer', exact: true }).fill('10107');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'number');
  await page.evaluate(() => {
    window.holdNumberRead = true;
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(edit('Hafenkontor Nord GmbH')).toBeDisabled();
  await page.evaluate(() => {
    window.failCustomerSearch = true;
    window.releaseNumberRead?.();
  });
  const stale = page.getByRole('main').locator('[data-stale=true]');
  await expect(stale.getByText('Hafenkontor Nord GmbH')).toBeVisible();
  await expect(stale.locator('[inert]')).toBeVisible();
  await captureNumberReview(page, info, 'stale', stale.getByRole('button', { name: 'Erneut versuchen' }));
  await page.evaluate(() => {
    window.failCustomerSearch = false;
  });
  await stale.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('main').getByText('Debitorennummer 10107')).toBeVisible();
  await expect(edit('Hafenkontor Nord GmbH')).toBeEnabled();
});

test('a background read leaves a row ready for the keyboard', async ({ page }) => {
  await open(page, 'saved');
  await numberSearch(page).fill('Segelclub');
  const edit = page.getByRole('button', { name: 'Nummer eintragen' });
  await expect(edit).toBeEnabled();
  await page.evaluate(() => {
    window.holdNumberRead = true;
    window.calendarContract.emit('clients');
  });
  await page.waitForFunction(() => window.releaseNumberRead !== undefined);
  await edit.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Debitorennummer eintragen' });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => window.releaseNumberRead?.());
  await expect(dialog).toBeVisible();
});

test('a second office save refreshes the count and account through the customer signal', async ({ page }) => {
  await open(page, 'saved');
  await numberSearch(page).fill('Segelclub');
  await expect(page.getByRole('main').getByText('Noch keine Debitorennummer')).toBeVisible();
  await page.evaluate(() => {
    window.otherOfficeNumber = '10079';
    window.calendarContract.emit('clients');
  });
  await expect(page.getByRole('main').getByText('Debitorennummer 10079')).toBeVisible();
  await expect(page.getByRole('main').getByText(/^185 Kunden/)).toBeVisible();
});

test('namesakes keep their identifying detail from the row to the dialog', async ({ page }, info) => {
  await open(page, 'saved');
  await numberSearch(page).fill('Nordwind');
  await expect(page.getByRole('main').getByText('Nordwind GmbH', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('main').getByText('Kundennummer K-25')).toBeVisible();
  await expect(page.getByRole('main').getByText('Wiesenweg 12')).toBeVisible();
  await captureNumberReview(page, info, 'namesakes', page.getByRole('main').getByText('Wiesenweg 12'));
  await page
    .getByRole('group', { name: /Wiesenweg 12/ })
    .getByRole('button', { name: 'Nummer eintragen' })
    .click();
  await expect(page.getByRole('dialog')).toHaveAccessibleDescription(/Nordwind GmbH.*Wiesenweg 12/);
  await captureNumberReview(page, info, 'namesake-dialog');
});

test('the exact customer number finds namesakes past the result limit', async ({ page }, info) => {
  await open(page, 'saved');
  const search = numberSearch(page);
  await search.fill('Sonnenbogen');
  const main = page.getByRole('main');
  const hint = main.getByText(/Die ersten 20 von 21 Treffern/);
  await expect(hint).toBeVisible();
  await expect(main.getByText('Kundennummer S-21')).toHaveCount(0);
  await captureNumberReview(page, info, 'limit', hint);
  await search.fill('s-21');
  await expect(main.getByText('Kundennummer S-21')).toBeVisible();
  await captureNumberReview(page, info, 'customer-number', search);
  await main.getByRole('button', { name: 'Nummer eintragen' }).click();
  await expect(page.getByRole('dialog')).toHaveAccessibleDescription(/Sonnenbogen GmbH.*S-21/);
});

test('identical unnumbered customers need a distinguishing customer number before assignment', async ({
  page,
}, info) => {
  await open(page, 'saved');
  await numberSearch(page).fill('Seeblick');
  const main = page.getByRole('main');
  await expect(main.getByText('Vergib zuerst eine eindeutige Kundennummer unter Kunden.')).toHaveCount(2);
  await expect(main.getByRole('button', { name: 'Nummer eintragen' })).toHaveCount(0);
  await captureNumberReview(page, info, 'identical', numberSearch(page));
});

async function openNumberDetails(page: Page) {
  await open(page, 'saved');
  await numberSearch(page).fill('hafen');
  await page.getByRole('button', { name: 'Nummer eintragen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Debitorennummer', exact: true }).fill('10107');
  await dialog.getByRole('button', { name: /Anderer Name/ }).click();
  return dialog;
}

test('a failed mapping refresh preserves the number dialog and blocks saving until recovery', async ({
  page,
}, info) => {
  const dialog = await openNumberDetails(page);
  const name = dialog.getByLabel('Name', { exact: true });
  const save = dialog.getByRole('button', { name: 'Speichern' });
  await name.fill('Segelclub Nord');
  await page.evaluate(() => window.refreshAccounting('failed'));
  await expect(name).toHaveValue('Segelclub Nord');
  await expect(dialog.getByText(/Fünf Ziffern/)).toBeVisible();
  await expect(save).toBeDisabled();
  await captureNumberReview(page, info, 'mapping-retry', name);
  await name.press('Enter');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
  await page.evaluate(() => window.refreshAccounting());
  await expect(save).toBeEnabled();
  await save.click();
  await expectHeldWrite(page, 'number');
  expect(await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input)).toMatchObject({
    number: '10107',
    details: { name: 'Segelclub Nord' },
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(numberSearch(page)).toHaveValue('hafen');
  await expect(page.getByRole('main').getByText('Hafenkontor Nord GmbH')).toBeVisible();
});

test('DATEV rejects full inputs instead of saving a valid prefix', async ({ page }, info) => {
  const dialog = await openNumberDetails(page);
  const street = dialog.getByLabel('Straße und Hausnummer');
  const postal = dialog.getByLabel('PLZ');
  const country = dialog.getByLabel('Länderkürzel', { exact: true });
  const save = dialog.getByRole('button', { name: 'Speichern' });
  const address = 'An der alten Genossenschaftsmühle 123';
  await street.fill(address);
  await postal.fill('12345678901');
  await country.pressSequentially('Schweiz');
  await save.click();
  await expect(street).toHaveValue(address);
  await expect(street).toHaveAccessibleDescription(/höchstens 36 Zeichen/);
  await expect(postal).toHaveValue('12345678901');
  await expect(postal).toHaveAccessibleDescription(/höchstens 10 Ziffern/);
  await expect(country).toHaveValue('Schweiz');
  await expect(country).toHaveAccessibleDescription(/gültiges Länderkürzel/);
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toHaveLength(0);
  await captureNumberReview(page, info, 'country', country);
  await street.fill('Mühleweg 1');
  await postal.fill('8001');
  await country.fill('CH');
  await save.click();
  await expectHeldWrite(page, 'number');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    details: { street: 'Mühleweg 1', postal_code: '8001', country_code: 'CH' },
  });
  await answerHeldWrite(page, null);
});

test('DATEV counts characters and keeps an overlong company name when switching to a surname', async ({
  page,
}, info) => {
  const dialog = await openNumberDetails(page);
  const name = dialog.getByLabel('Name', { exact: true });
  const value = 'A'.repeat(41);
  await name.fill(value);
  await expect(name).toHaveAccessibleDescription('Noch 9 Zeichen');
  await dialog.getByRole('radio', { name: 'Nachname und Vorname' }).check();
  const surname = dialog.getByRole('textbox', { name: 'Nachname', exact: true });
  await expect(surname).toHaveValue(value);
  await expect(surname).toHaveAccessibleDescription(/höchstens 30 Zeichen/);
  await captureNumberReview(page, info, 'surname');
  await dialog.getByRole('radio', { name: 'Name in einem Feld' }).check();
  await expect(name).toHaveValue(value);
  await expect(name).toHaveAccessibleDescription('Noch 9 Zeichen');
});

test('DATEV blur only marks the field just left and submit still focuses the first error', async ({
  page,
}, info) => {
  const dialog = await openNumberDetails(page);
  await dialog.getByRole('radio', { name: 'Nachname und Vorname' }).check();
  const postal = dialog.getByLabel('PLZ');
  const surname = dialog.getByRole('textbox', { name: 'Nachname', exact: true });
  await postal.fill('12B');
  await postal.press('Tab');
  await expect(postal).toHaveAccessibleDescription(/höchstens 10 Ziffern/);
  await expect(dialog.getByText(/Nachnamen an|gültiges Länderkürzel/)).toHaveCount(0);
  await captureNumberReview(page, info, 'datev-blur');
  await postal.fill('12345');
  await postal.press('Tab');
  await expect(postal).toHaveAccessibleDescription('');
  await surname.focus();
  await surname.press('Tab');
  await expect(surname).toHaveAccessibleDescription(/Nachnamen an/);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(surname).toBeFocused();
  await expect(dialog.getByLabel('Länderkürzel', { exact: true })).toHaveAccessibleDescription(
    /gültiges Länderkürzel/,
  );
});

for (const width of [375, 1280]) {
  test(`a month opens the folded account and focuses the visible input at ${width}`, async ({ page }) => {
    await open(page, 'saved', width, 'buero', '?konto=5');
    await expect(page.getByRole('button', { name: /3 Fälle/ })).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe((width === 375 ? 'card' : 'row') + '-number-5');
  });

  test(`a new month link reopens the folded account without losing edits at ${width}`, async ({ page }) => {
    await open(page, 'saved', width);
    const client = page.getByLabel('Mandantennummer');
    await client.fill('54321');
    const fold = page.getByRole('button', { name: /3 Fälle/ });
    for (const index of [5, 7]) {
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
      await page.evaluate((i) => window.listNavigationContract.commit(`?konto=${i}`), index);
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.id))
        .toBe((width === 375 ? 'card' : 'row') + '-number-' + index);
      await expect(client).toHaveValue('54321');
      await fold.click();
    }
  });
}
