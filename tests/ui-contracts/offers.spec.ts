import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { uuidSchema } from '@/lib/validation/uuid';
import { saveOfferContentSchema } from '@/lib/offers/action-schemas';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture, openHydrationFixture } from './open-fixture';
import { expectRow } from './form-row';
import { expectDockedActions } from './dialog-actions';
import { switchScheme } from '../../lib/testing/scheme';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// „Angebot anlegen“ (docs/features/commercial-and-finance.md): the submit
// stays enabled; a press without title or customer marks the missing fields,
// focuses the first of them and sends nothing.
test('a create without title or customer marks both fields, focuses the first and sends nothing', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Neues Angebot', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Angebot anlegen' });
  const title = dialog.getByRole('textbox', { name: 'Titel' });
  const create = dialog.getByRole('button', { name: 'Angebot anlegen', exact: true });

  await expect(create).toBeEnabled();
  await create.click();
  await expect(dialog.getByText('Gib dem Angebot einen Titel.')).toBeVisible();
  await expect(dialog.getByText('Wähle den Kunden.')).toBeVisible();
  await expect(title).toBeFocused();

  await title.fill('Austausch Gastherme');
  await create.click();
  await expect(dialog.getByText('Gib dem Angebot einen Titel.')).toHaveCount(0);
  await expect(dialog.getByRole('combobox', { name: 'Kunde' })).toBeFocused();
  expect(await page.evaluate(() => window.uiContractOfferCreates)).toBe(0);
});

/** Commits the list's latest navigation, as the router does once the server page has arrived. */
async function commitOfferList(page: Page): Promise<string> {
  return page.evaluate(() => {
    const request = window.listNavigationContract.requests.pop();
    if (!request) throw new Error('expected a list navigation');
    window.listNavigationContract.commit(request);
    return request;
  });
}

const openOfferList = (page: Page) =>
  openContractFixture(page, 'offer-list', { stylesheet: true, heading: 'Angebote' });

test('the offer list filters by status and customer, and a chip clears one of them', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openOfferList(page);
  const links = page.getByRole('table').getByRole('link');
  await expect(links).toHaveText(['Austausch Gastherme', 'Steigleitungen erneuern']);

  await page.getByRole('button', { name: 'Status: Alle' }).click();
  await page.getByRole('radio', { name: 'Entwurf' }).click();
  // The choice shows before the server page arrives.
  await expect(page.getByRole('button', { name: 'Status: Entwurf entfernen' })).toBeVisible();
  await expect(links).toHaveCount(2);
  expect(await commitOfferList(page)).toBe('/ui-contracts?status=entwurf&page=1');
  await expect(links).toHaveText(['Steigleitungen erneuern']);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Kunde: Alle' }).click();
  await page.getByRole('combobox', { name: 'Kunde' }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [
      { value: '94000000-0000-4000-8000-000000000001', label: 'Familie Berger' },
      { value: '94000000-0000-4000-8000-000000000002', label: 'Hausverwaltung Lindenhof GmbH' },
    ]),
  );
  await page.getByRole('option', { name: 'Familie Berger' }).click();
  await expect(page.getByRole('button', { name: 'Kunde: Familie Berger entfernen' })).toBeVisible();
  await commitOfferList(page);
  // The customer has no draft: the filters explain it, and the reset clears them together.
  await expect(visibleText(page, 'Keine Angebote gefunden')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kunde: Familie Berger entfernen' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Status: Entwurf entfernen' }).click();
  expect(await commitOfferList(page)).toBe('/ui-contracts?page=1&kunde=94000000-0000-4000-8000-000000000001');
  await expect(links).toHaveText(['Austausch Gastherme']);
  await page.getByRole('button', { name: 'Kunde: Familie Berger entfernen' }).click();
  expect(await commitOfferList(page)).toBe('/ui-contracts?page=1');
  await expect(links).toHaveCount(2);
});

test('a wide list previews one offer, reads only that offer and keeps the direct link', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openOfferList(page);
  const pane = page.getByRole('complementary');
  const reads = () => page.evaluate(() => window.offerPreviewContract.requests);
  await expect(pane.getByRole('heading', { name: 'Austausch Gastherme' })).toBeVisible();
  expect(await reads()).toEqual(['offer-therme']);

  const second = page.getByRole('row', { name: /Steigleitungen erneuern/ });
  const opener = second.getByRole('button', { name: 'Vorschau: ANG-2026-0041 Steigleitungen erneuern' });
  await second.getByText('30.11.2099').click();
  await expect(opener).toHaveAttribute('aria-pressed', 'true');
  await expect(second.getByRole('link')).toHaveAttribute('href', '/angebote/offer-steigleitung');
  await expect(pane.getByRole('link', { name: 'Öffnen' })).toHaveAttribute(
    'href',
    '/angebote/offer-steigleitung',
  );
  await expect(pane.getByText('WEG Lindenstraße 5')).toBeVisible();
  expect(await reads()).toEqual(['offer-therme', 'offer-steigleitung']);
  // The first offer's late answer belongs to a row that is no longer open.
  await page.evaluate(() =>
    window.offerPreviewContract.answer(0, {
      success: true,
      preview: { site: { name: 'Haus Berger', address: 'Gartenstraße 14' }, ownerName: 'Karla Berg' },
    }),
  );
  await expect(pane.getByText('Haus Berger')).toHaveCount(0);
  await page.evaluate(() =>
    window.offerPreviewContract.answer(1, {
      success: true,
      preview: { site: null, ownerName: 'Konrad Vogt' },
    }),
  );
  await expect(pane.getByText('Konrad Vogt')).toBeVisible();
  await expect(pane.getByRole('definition').filter({ hasText: /^—$/ })).toHaveCount(1);

  // A newer offer joins the list above without taking the preview over.
  await page.evaluate(() => window.listNavigationContract.commit('?neu=1'));
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(3);

  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Vorschau:/, pressed: true })).toHaveCount(0);
  await expect(opener).toBeFocused();
});

const PREVIEW_TABLES = ['offers', 'client_sites', 'profile_signals'] as const;
const previewReads = (page: Page) => page.evaluate(() => window.offerPreviewContract.requests);
const answerPreview = (page: Page, index: number, ownerName: string) =>
  page.evaluate(
    ([read, name]) =>
      window.offerPreviewContract.answer(read, { success: true, preview: { site: null, ownerName: name } }),
    [index, ownerName] as const,
  );
/** Another session's change, with the shared debounce passed. */
async function changeElsewhere(page: Page, table: (typeof PREVIEW_TABLES)[number]): Promise<void> {
  await page.evaluate((changed) => window.calendarContract.emit(changed), table);
  await page.clock.runFor(1_100);
}

test('an open preview keeps its offer and reads its facts again after a change elsewhere', async ({
  page,
}) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openOfferList(page);
  const pane = page.getByRole('complementary');
  await answerPreview(page, 0, 'Konrad Vogt');
  await expect(pane.getByText('Konrad Vogt')).toBeVisible();
  // The same filters, read again with a newer offer on top.
  await page.evaluate(() => window.listNavigationContract.commit('?neu=1'));
  await expect(page.getByRole('table').getByRole('link')).toHaveText([
    'Bad im Dachgeschoss',
    'Austausch Gastherme',
    'Steigleitungen erneuern',
  ]);
  await expect(pane.getByRole('heading', { name: 'Austausch Gastherme' })).toBeVisible();
  let shown = 'Konrad Vogt';
  for (const [index, table] of PREVIEW_TABLES.entries()) {
    await changeElsewhere(page, table);
    expect(await previewReads(page)).toHaveLength(index + 2);
    // The known facts stay while the next read runs.
    await expect(pane.getByText(shown)).toBeVisible();
    shown = `Stand ${table}`;
    await answerPreview(page, index + 1, shown);
    await expect(pane.getByText(shown)).toBeVisible();
  }
  expect(new Set(await previewReads(page))).toEqual(new Set(['offer-therme']));

  // A later read that fails marks the facts as possibly outdated.
  await changeElsewhere(page, 'client_sites');
  await page.evaluate(() => window.offerPreviewContract.answer(4, { success: false, error: 'load_failed' }));
  await expect(pane.getByRole('status')).toContainText('konnten nicht aktualisiert werden');
  await expect(pane.getByText(shown)).toBeVisible();
});

test('a closed preview and a narrow list neither read nor listen', async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openOfferList(page);
  const pane = page.getByRole('complementary');
  await answerPreview(page, 0, 'Konrad Vogt');
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  for (const width of [1920, 1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('button', { name: /^Vorschau:/ })).toHaveCount(width === 1920 ? 2 : 0);
    for (const table of PREVIEW_TABLES) await changeElsewhere(page, table);
    expect(await previewReads(page)).toEqual(['offer-therme']);
  }
});

test('a closed offer preview stays closed when the window narrows and widens', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openOfferList(page);
  const pane = page.getByRole('complementary');
  const openers = page.getByRole('button', { name: /^Vorschau:/ });
  await page.getByRole('button', { name: /^Vorschau: ANG-2026-0041/ }).click();
  await expect(pane.getByRole('heading', { name: 'Steigleitungen erneuern' })).toBeVisible();
  // The chosen offer survives the narrow window.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(openers).toHaveCount(0);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(pane.getByRole('heading', { name: 'Steigleitungen erneuern' })).toBeVisible();

  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(openers).toHaveCount(0);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(openers).toHaveCount(2);
  await expect(pane).toHaveCount(0);
});

test('a failed offer list read keeps the chosen offer for the next good one', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openOfferList(page);
  const pane = page.getByRole('complementary');
  await page.getByRole('button', { name: /^Vorschau: ANG-2026-0041/ }).click();
  await expect(pane.getByRole('heading', { name: 'Steigleitungen erneuern' })).toBeVisible();
  await page.evaluate(() => window.listNavigationContract.commit('?fehler=1'));
  await expect(page.getByRole('alert')).toContainText('Angebote konnten nicht geladen werden');
  await expect(pane).toHaveCount(0);
  await page.evaluate(() => window.listNavigationContract.commit('?neu=1'));
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(3);
  await expect(pane.getByRole('heading', { name: 'Steigleitungen erneuern' })).toBeVisible();
});

test('the customer filter names its customer as the list does and never shows an id', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openOfferList(page);
  const customer = '94000000-0000-4000-8000-000000000001';
  const chip = (name: string) => page.getByRole('button', { name: `Kunde: ${name} entfernen` });
  // No row names the customer, and the lookup is pending.
  await page.evaluate((id) => window.listNavigationContract.commit(`?status=entwurf&kunde=${id}`), customer);
  await expect(chip('1 Kunde')).toBeVisible();
  await page.getByRole('button', { name: 'Kunde: 1 Kunde', exact: true }).click();
  const field = page.getByRole('combobox', { name: 'Kunde' });
  await expect(field).toHaveText('1 Kunde');
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() => window.optionContract.fail(0));
  await field.click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(2);
  await expect(field).toHaveText('1 Kunde');
  await page.evaluate((id) => {
    const berger = { value: id, label: 'Familie Berger' };
    window.optionContract.resolve(1, [berger], [berger]);
  }, customer);
  await expect(field).toHaveText('Familie Berger');
  await expect(chip('Familie Berger')).toBeVisible();

  // A rename reaches the list first; the picker still holds the old name.
  await page.evaluate((id) => window.listNavigationContract.commit(`?umbenannt=1&kunde=${id}`), customer);
  await expect(page.getByRole('table').getByRole('link')).toHaveText(['Austausch Gastherme']);
  await expect(chip('Familie Berger-Lang')).toBeVisible();
  await expect(field).toHaveText('Familie Berger-Lang');
});

test('a failed first preview read keeps the row facts and repeats alone', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openOfferList(page);
  const pane = page.getByRole('complementary');
  await page.evaluate(() => window.offerPreviewContract.answer(0, { success: false, error: 'load_failed' }));
  await expect(pane.getByRole('alert')).toContainText(
    'Einsatzort und verantwortliche Person konnten nicht geladen werden',
  );
  await expect(pane.getByText('Familie Berger')).toBeVisible();
  await pane.getByRole('button', { name: 'Erneut versuchen' }).click();
  await page.evaluate(() =>
    window.offerPreviewContract.answer(1, {
      success: true,
      preview: { site: { name: 'Haus Berger', address: 'Gartenstraße 14, 34117 Kassel' }, ownerName: null },
    }),
  );
  await expect(pane.getByText('Gartenstraße 14, 34117 Kassel')).toBeVisible();
  await expect(pane.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([]);
});

test('a failed offer list keeps its tools and hides the create button until it loads', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openOfferList(page);
  const create = page.getByRole('button', { name: 'Angebot anlegen' });
  await expect(create).toBeVisible();
  await page.evaluate(() => window.listNavigationContract.commit('?fehler=1'));
  await expect(page.getByRole('alert')).toContainText('Angebote konnten nicht geladen werden');
  await expect(create).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Angebote durchsuchen' })).toBeEnabled();
  await page.evaluate(() => window.listNavigationContract.commit('?page=1'));
  await expect(create).toBeVisible();
});

test('„Angebot anlegen“ is busy while the offers load and opens nothing over a failed list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openOfferList(page);
  await page.evaluate(() => window.listNavigationContract.commit('?laden=1'));
  const create = page.getByRole('button', { name: 'Angebot anlegen' });
  await expect(create).toHaveAttribute('aria-busy', 'true');
  await create.dispatchEvent('click');
  await page.evaluate(() => window.listNavigationContract.commit('?fehler=1'));
  await expect(page.getByRole('alert')).toContainText('Angebote konnten nicht geladen werden');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => window.listNavigationContract.commit('?page=1'));
  await expect(create).not.toHaveAttribute('aria-busy');
  await create.click();
  await expect(page.getByRole('dialog', { name: 'Angebot anlegen' })).toBeVisible();
});

for (const width of [1280, 1920])
  test(`the server draws the offer table as wide as the live one at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openHydrationFixture(page, 'offer-list-hydration');
    const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
    if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
    await page.addStyleTag({ path: css });
    const heading = page.getByRole('columnheader', { name: 'Angebot' });
    const columnWidth = () => heading.evaluate((cell) => cell.getBoundingClientRect().width);
    const served = await columnWidth();
    await page.evaluate(() => window.hydrationContract.change());
    await expect(page).toHaveTitle('Angebote sind bedienbar');
    // Only the wide list has a preview, and only there does opening the page read one.
    await expect(page.getByRole('button', { name: /^Vorschau:/ })).toHaveCount(width === 1920 ? 2 : 0);
    expect(await page.evaluate(() => window.offerPreviewContract.requests)).toEqual(
      width === 1920 ? ['offer-therme'] : [],
    );
    expect(await columnWidth()).toBe(served);
  });

test('a phone lists each offer as one link with its customer, recipient, number and date', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openOfferList(page);
  const link = page.getByRole('link', { name: 'Angebot öffnen: ANG-2026-0041 Steigleitungen erneuern' });
  await expect(link).toHaveAttribute('href', '/angebote/offer-steigleitung');
  await expect(link).toContainText('Hausverwaltung Lindenhof GmbH');
  await expect(link).toContainText('Rechnung an WEG Lindenstraße 5');
  await expect(link).toContainText('ANG-2026-0041 · gültig bis 30.11.2099');
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('dialog', { name: 'Filter' }).getByText('Entwurf').click();
  expect(await commitOfferList(page)).toBe('/ui-contracts?status=entwurf&page=1');
  expect(await page.evaluate(() => window.offerPreviewContract.requests)).toEqual([]);
});

test('the area links keep keyboard focus and scroll between the list and a catalog', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openOfferList(page);
  const nav = page.getByRole('navigation', { name: 'Angebotsbereiche' });
  const offset = () => nav.locator('[data-scroll-region]').evaluate((strip) => strip.scrollLeft);
  await expect(nav.getByRole('link')).toHaveText([
    'Angebote',
    'Leistungen',
    'Leistungspakete',
    'Textbausteine',
  ]);
  const first = nav.getByRole('link', { name: 'Angebote', exact: true });
  await first.focus();
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Tab');
  const last = nav.getByRole('link', { name: 'Textbausteine' });
  await expect(last).toBeFocused();
  await page.evaluate(() => window.listNavigationContract.commit('/angebote/textbausteine?katalog=1'));
  await expect(visibleText(page, 'Katalog')).toBeVisible();
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-current', 'page');
  await expect(last).toBeInViewport({ ratio: 0.99 });
  expect(await offset()).toBeGreaterThan(0);
  // Back by keyboard: the list's strip starts where the catalog's stood.
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Shift+Tab');
  await expect(first).toBeFocused();
  const scrolled = await offset();
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts'));
  await expect(textInDom(page, 'Katalog')).toHaveCount(0);
  await expect(first).toBeFocused();
  expect(await offset()).toBe(scrolled);
});

// „Angebotskopf bearbeiten“: the submit stays enabled; a press without title
// marks it, focuses it and sends nothing; a save shows pending in its first
// frame, names the version the dialog opened with, and a save another session
// made meanwhile keeps the dialog open with its input and says so.
test('a header save without title sends nothing, and a refused save keeps the input', async ({ page }) => {
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Angebotskopf bearbeiten' });
  const title = dialog.getByRole('textbox', { name: 'Titel' });
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });

  await title.fill('');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog.getByText('Gib dem Angebot einen Titel.')).toBeVisible();
  await expect(title).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await title.fill('Austausch Gas-Brennwerttherme');
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expectHeldWrite(page, 'update-offer');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    expectedVersion: 1,
    title: 'Austausch Gas-Brennwerttherme',
    recipientClientId: null,
    ownerUserId: '93000000-0000-4000-8000-000000000001',
  });
  await answerHeldWrite(page, 'offer_changed');
  await expect(dialog.getByText(/Jemand hat das Angebot gerade geändert/)).toBeVisible();
  await expect(title).toHaveValue('Austausch Gas-Brennwerttherme');
  await expect(save).toBeEnabled();
});

for (const width of [375, 1280]) {
  test(`at ${width} px the offer header pairs related fields and keeps the remaining tier after a lost save`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.addInitScript(() => {
      window.uiContractSavedRelations = true;
    });
    await openContractFixture(page, 'offers', { stylesheet: true });
    await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Angebotskopf bearbeiten' });
    const layout = width === 375 ? 'stacked' : 'side by side';
    await expect(dialog.getByRole('textbox', { name: 'Titel' })).toBeFocused();
    await expectDockedActions(dialog.locator('[data-pattern-region="actions"]'));
    await expectRow(
      [
        dialog.getByRole('combobox', { name: 'Einsatzort' }),
        dialog.getByRole('combobox', { name: 'Ansprechperson' }),
      ],
      layout,
    );
    await expectRow(
      [
        dialog.getByRole('group', { name: 'Gültig bis' }),
        dialog.getByRole('combobox', { name: 'Verantwortlich' }),
      ],
      layout,
    );
    const pickers = dialog.getByRole('combobox', { name: /^Textbaustein in/ });
    await expect(pickers).toHaveCount(2);
    if (width === 375)
      for (const picker of await pickers.all())
        expect((await picker.boundingBox())?.height, 'a thumb reaches the picker').toBeGreaterThanOrEqual(44);
    // A responsible person who lost access stays named, but only members with access are offered.
    const owner = dialog.getByRole('combobox', { name: 'Verantwortlich' });
    await expect(owner).toHaveText('Max Ehemalig');
    await owner.click();
    await expect(page.getByRole('option')).toHaveText(['Erika Musterfrau']);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('option')).toHaveCount(0);
    const add = dialog.getByRole('button', { name: 'Stufe hinzufügen' });
    await add.click();
    await add.click();
    await dialog.getByRole('button', { name: 'Stufe 1 entfernen' }).click();
    const share = dialog.getByRole('textbox', { name: 'Anzahlung in %' });
    const rate = dialog.getByRole('textbox', { name: 'Skonto in %' });
    await expectRow([share, rate], layout);
    const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
    await save.click();
    await expect(share).toBeFocused();
    await share.fill('20');
    await rate.fill('2,5');
    await save.click();
    await expectHeldWrite(page, 'update-offer');
    await page.keyboard.press('Escape');
    await expect(add).toBeDisabled();
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      skontoTiers: [{ prepaymentShareBasisPoints: 2000, skontoBasisPoints: 250 }],
    });
    await answerHeldWrite(page, 'answer_lost');
    await expect(dialog.getByRole('alert')).toBeInViewport();
    await expect(share).toHaveValue('20');
    await expect(rate).toHaveValue('2,5');
    await expect(save).toBeEnabled();
  });

  test(`at ${width} px the offer keeps the customer and the submit action on a failed save`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'offers', { stylesheet: true });
    await page.getByRole('button', { name: 'Neues Angebot' }).click();
    const dialog = page.getByRole('dialog', { name: 'Angebot anlegen' });
    const title = dialog.getByRole('textbox', { name: 'Titel' });
    await expect(title).toBeFocused();
    await title.fill('Wartung');
    const customer = dialog.getByRole('combobox', { name: 'Kunde' });
    await customer.click();
    await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBeGreaterThan(0);
    await page.evaluate(() => {
      window.uiContractSavedRelations = true;
      window.optionContract.resolve(0, [{ value: 'customer', label: 'Hausverwaltung' }]);
    });
    await page.getByRole('option', { name: 'Hausverwaltung' }).click();
    const site = dialog.getByRole('combobox', { name: 'Einsatzort' });
    const contact = dialog.getByRole('combobox', { name: 'Ansprechperson' });
    await expect(site).toBeEnabled();
    await expect(contact).toBeEnabled();
    await expectDockedActions(dialog.locator('[data-pattern-region="actions"]'));
    const top = (control: Locator) =>
      control.evaluate(
        (node) => node.getBoundingClientRect().top - (node.closest('form')?.getBoundingClientRect().top ?? 0),
      );
    if (width === 375) expect(await top(contact)).toBeGreaterThan(await top(site));
    else expect(await top(contact)).toBe(await top(site));
    const create = dialog.getByRole('button', { name: 'Angebot anlegen' });
    await create.click();
    await expect(dialog.getByRole('alert')).toContainText('Das Angebot konnte nicht gespeichert werden.');
    await expect(title).toHaveValue('Wartung');
    await expect(customer).toContainText('Hausverwaltung');
    await expect(create).toBeInViewport({ ratio: 1 });
  });
}

// A save whose answer was lost: the page renders that save, and the repeated
// press of the unchanged form answers the same version. The page already
// shows it, so the dialog closes with its success at once instead of waiting
// for a further change and reporting a refresh that never comes.
test('a retried header save the page already shows confirms at once', async ({ page }) => {
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Angebotskopf bearbeiten' });
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });

  await dialog.getByRole('textbox', { name: 'Titel' }).fill('Austausch Gas-Brennwerttherme');
  await save.click();
  await expectHeldWrite(page, 'update-offer');
  await answerHeldWrite(page, 'answer_lost');
  await expect(
    dialog.getByText('Das Angebot konnte nicht gespeichert werden. Bitte versuche es erneut.'),
  ).toBeVisible();
  await page.evaluate(() => window.uiContractOfferServerRender?.(2));

  await save.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  const [first, retry] = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(retry).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(visibleText(page, 'Angebot gespeichert.', true)).toBeVisible();
  await expect(textInDom(page, 'noch nicht aktualisiert')).toHaveCount(0);
});

// A draft whose recorded default recipient is its Einsatzort's Hausverwaltung
// shows it, and a save that leaves it untouched sends no recipient, so the
// server keeps that default instead of the form turning it into a choice
// (werk-flow/werkflow-planning#675). „Der Kunde selbst“ names the customer.
test('an untouched recorded default recipient saves as none, and „Der Kunde selbst“ names the customer', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferLegacyRecipient = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Angebotskopf bearbeiten' });
  const recipient = dialog.getByRole('combobox', { name: 'Rechnungsempfänger', exact: true });
  await expect(recipient).toContainText('Hausverwaltung Lindenhof GmbH');

  await dialog.getByRole('textbox', { name: 'Titel' }).fill('Austausch Gas-Brennwerttherme');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-offer');
  const [untouched] = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(untouched).toMatchObject({ recipientClientId: null });
  await answerHeldWrite(page, 'offer_changed');

  await recipient.click();
  await page.getByRole('option', { name: 'Der Kunde selbst', exact: true }).click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls.length)).toBe(2);
  const [, customer] = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(customer).toMatchObject({ recipientClientId: '94000000-0000-4000-8000-000000000001' });
});

test('a slow offer editor accepts edits only once it can save the visible description', async ({ page }) => {
  await openHydrationFixture(page, 'offer-editor-hydration');
  const description = page.getByLabel('Beschreibung', { exact: true });
  await expect(description).toHaveValue('Alt');
  // Bypass Playwright's readiness wait and try to replace the server text before React takes over.
  await description.click({ force: true });
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Neu');
  await expect(description).toHaveValue('Alt');
  await page.evaluate(() => window.uiContractHydrateEditor?.());
  await description.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Neu');
  await expect(description).toHaveValue('Neu');
  await page.evaluate(() => window.todayRefreshProfile.release());
  await expect.poll(() => page.evaluate(() => window.uiContractOfferProfileId)).toBeTruthy();
  await expect(description).toHaveValue('Neu');

  const save = page.getByRole('button', { name: 'Speichern', exact: true });
  const sections = [
    { title: 'Montage', positions: [{ kind: 'text' as const, name: 'Hinweis', description: 'Neu' }] },
  ];
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  const first = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
  expect(first).toMatchObject({ expectedContentVersion: 1, sections });
  await answerHeldWrite(page, 'save_failed');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(description).toHaveValue('Neu');
  await save.press('Enter');
  await expectHeldWrite(page, 'save-offer-content', 'save-offer-content');
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toEqual(first);
  await answerHeldWrite(page, null);
  await page.evaluate((content) => window.uiContractOfferContentRender?.(2, content), sections);
  await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
  await expect(description).toHaveValue('Neu');
});

test('the steps of a slow sent offer wait for their handlers', async ({ page }) => {
  await openHydrationFixture(page, 'offer-editor-hydration');
  const steps = ['Bearbeiten', 'Weitere Aktionen', 'Versenden', 'Versand ansehen'].map((name) =>
    page.getByRole('button', { name, exact: true }),
  );
  for (const step of steps) await expect(step).toBeDisabled();
  await page.evaluate(() => window.uiContractHydrateEditor?.());
  for (const step of steps) await expect(step).toBeEnabled();
});

test('„Mit KI erstellen“ on an empty draft opens the panel and saves nothing', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfferKi = true;
  });
  await openContractFixture(page, 'offers');
  await page
    .getByRole('form', { name: 'Titel und Positionen' })
    .getByRole('button', { name: 'Mit KI erstellen', exact: true })
    .click();
  await expect(page.getByRole('dialog', { name: 'WerkFlow KI', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

/** The inert region around a control. A role query still finds a control that nobody can reach in one. */
function inertAround(control: Locator) {
  return control.locator('xpath=ancestor::*[@inert]');
}

test('a refresh that fails keeps the draft’s typed positions and its way back, and the retry brings the editor back', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferDraftPage = true;
  });
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  const title = editor.getByRole('textbox', { name: 'Titel 1' });
  await title.fill('Wartung');
  await page.evaluate(() => window.uiContractOfferFailedRender?.(true));
  const retry = page.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeVisible();
  await expect(textInDom(page, 'Kein Angebot')).toHaveCount(0);
  await expect(title).toHaveValue('Wartung');
  // Typed values stay readable, and nothing saves on top of data that may be out of date.
  const locked = inertAround(title);
  await expect(locked).toHaveCount(1);
  await expect(inertAround(page.getByRole('button', { name: 'Vorschau', exact: true }))).toHaveCount(1);
  const back = page.getByRole('link', { name: 'Angebote', exact: true });
  await expect(back).toBeVisible();
  await expect(inertAround(back)).toHaveCount(0);
  await page.evaluate(() =>
    window.addEventListener('ui-contract:route-refresh', () => window.uiContractOfferFailedRender?.(false)),
  );
  await retry.click();
  await expect(title).toHaveValue('Wartung');
  await expect(retry).toHaveCount(0);
  await expect(locked).toHaveCount(0);
  await expect(editor.getByRole('button', { name: 'Speichern', exact: true })).toBeEnabled();
});

test('a refresh that fails locks the steps of a sent offer until the retry lands', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
  });
  await openContractFixture(page, 'offers');
  const accept = page.getByRole('button', { name: 'Annahme erfassen', exact: true });
  await expect(accept).toBeVisible();
  await expect(inertAround(accept)).toHaveCount(0);
  await page.evaluate(() => {
    window.uiContractOfferFailedRender?.(true);
    window.addEventListener('ui-contract:route-refresh', () => window.uiContractOfferFailedRender?.(false));
  });
  await expect(inertAround(accept)).toHaveCount(1);
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(inertAround(accept)).toHaveCount(0);
});

test('a refresh that fails only for the office’s members keeps the open header, and its own retry frees the save', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  const edit = page.getByRole('button', { name: 'Bearbeiten', exact: true });
  await edit.click();
  const dialog = page.getByRole('dialog', { name: 'Angebotskopf bearbeiten' });
  const title = dialog.getByRole('textbox', { name: 'Titel', exact: true });
  await title.fill('Austausch Gastherme und Speicher');
  await page.evaluate(() => window.uiContractOfferOwnersFailedRender?.(true));
  await expect(textInDom(page, 'Die Personen des Büros konnten nicht geladen werden.')).toHaveCount(1);
  await expect(title).toHaveValue('Austausch Gastherme und Speicher');
  await page.evaluate(() =>
    window.addEventListener('ui-contract:route-refresh', () =>
      window.uiContractOfferOwnersFailedRender?.(false),
    ),
  );
  await recoverInDialog(page, dialog, 'Speichern');
  await expect(title).toHaveValue('Austausch Gastherme und Speicher');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-offer');
});

/** The page's next read of the offer fails, and a retry of it succeeds. */
async function failRefreshUntilRetry(page: Page) {
  await page.evaluate(() => {
    window.uiContractOfferFailedRender?.(true);
    window.addEventListener('ui-contract:route-refresh', () => window.uiContractOfferFailedRender?.(false));
  });
}

/** Behind the dialog nothing can be pressed: its save waits and leads to the retry it shows itself. */
async function recoverInDialog(page: Page, dialog: Locator, submit: string) {
  const retry = dialog
    .getByRole('alert')
    .filter({ hasText: 'Die Angaben konnten nicht aktualisiert werden' })
    .getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeVisible();
  await dialog.getByRole('button', { name: submit, exact: true }).click();
  await expect(retry).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  await retry.press('Enter');
  await expect(retry).toHaveCount(0);
}

for (const { state, open, title, field, submit, writes } of [
  {
    state: 'entwurf',
    open: ['Bearbeiten'],
    title: 'Angebotskopf bearbeiten',
    field: 'Titel',
    submit: 'Speichern',
    writes: 'update-offer',
  },
  {
    state: 'gesendet',
    open: ['Weitere Aktionen', 'Ablehnung erfassen'],
    title: 'Ablehnung erfassen',
    field: 'Grund',
    submit: 'Ablehnung erfassen',
    writes: 'close-offer',
  },
  {
    state: 'gesendet',
    open: ['Annahme erfassen'],
    title: 'Annahme von Revision 1 erfassen',
    field: 'Angenommen von',
    submit: 'Annahme erfassen',
    writes: null,
  },
  {
    state: 'angenommen',
    open: ['In Arbeit übernehmen'],
    title: 'In Arbeit übernehmen',
    field: 'Titel',
    submit: 'Übernehmen',
    writes: 'convert-offer',
  },
] as const) {
  test(`„${title}“ keeps its values through a failed refresh of the offer and recovers in place`, async ({
    page,
  }) => {
    await page.addInitScript((shown) => {
      window.uiContractOfferSent = shown === 'gesendet';
      window.uiContractOfferAccepted = shown === 'angenommen';
    }, state);
    await openContractFixture(page, 'offers');
    const [control, item] = open;
    await page.getByRole('button', { name: control, exact: true }).click();
    if (item) await page.getByRole('menuitem', { name: item, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title });
    const typed = dialog.getByRole('textbox', { name: field, exact: true });
    await typed.fill('Austausch besprochen');
    await failRefreshUntilRetry(page);
    await recoverInDialog(page, dialog, submit);
    await expect(typed).toHaveValue('Austausch besprochen');
    await dialog.getByRole('button', { name: submit, exact: true }).click();
    // The Annahme still needs its channel, so the recovered press validates again.
    if (writes) await expectHeldWrite(page, writes);
    else await expect(dialog.getByRole('combobox', { name: 'Angenommen per' })).toBeFocused();
  });
}

// „Titel und Positionen“: the submit stays enabled; a press with an unnamed
// Titel marks it, focuses it and sends nothing; the amounts follow the typed
// position; a save shows pending in its first frame and names the content
// version it was filled from; a save another session made meanwhile keeps the
// input and says so.
test('a content save marks a Titel without a name, then sends the whole content against its version', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  const title = editor.getByRole('textbox', { name: 'Titel 1' });

  await expect(save).toBeEnabled();
  await save.click();
  await expect(editor.getByText('Gib dem Titel einen Namen.')).toBeVisible();
  await expect(title).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await title.fill('Wartung');
  await editor.getByRole('button', { name: 'Position', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Bezeichnung' }).fill('Wartung Gastherme');
  const description = editor.getByRole('textbox', { name: 'Beschreibung', exact: true });
  await description.fill('Dichtung prüfen');
  await editor.getByRole('textbox', { name: 'Menge' }).fill('1,5');
  await editor.getByRole('textbox', { name: 'Einzelpreis netto' }).fill('72,50');
  await expect(editor.getByText('Summe Titel 1: 108,75 €')).toBeVisible();
  await expect(editor.getByText('129,41 €')).toBeVisible();

  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expectHeldWrite(page, 'save-offer-content');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    expectedContentVersion: 1,
    sections: [
      {
        title: 'Wartung',
        positions: [{ kind: 'free', description: 'Dichtung prüfen', quantity: '1.5', unitPriceCents: 7250 }],
      },
    ],
  });
  await answerHeldWrite(page, 'offer_changed');
  await expect(editor.getByText(/Jemand hat die Positionen gerade geändert/)).toBeVisible();
  await expect(title).toHaveValue('Wartung');
  await expect(description).toHaveValue('Dichtung prüfen');
  await expect(save).toBeEnabled();
  // The refusal renders the newer content, as its revalidated answer does: „Neu laden“ takes it.
  await page.evaluate(() => window.uiContractOfferContentRender?.(2, [{ title: 'Heizung', positions: [] }]));
  await editor.getByRole('button', { name: 'Neu laden', exact: true }).click();
  await expect(title).toHaveValue('Heizung');
});

test('Enter in a field of a Position saves the content once and stays on the page', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Wartung');
  await editor.getByRole('button', { name: 'Position', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Menge' }).fill('1');
  await editor.getByRole('textbox', { name: 'Einzelpreis netto' }).fill('72,50');
  const name = editor.getByRole('textbox', { name: 'Bezeichnung' });
  await name.fill('Wartung Gastherme');
  const address = page.url();
  await name.press('Enter');
  await expectHeldWrite(page, 'save-offer-content');
  await expect(name).toHaveValue('Wartung Gastherme');
  expect(page.url()).toBe(address);
});

// A save confirms only once the page renders the saved content, whether that
// render lands before or after the answer; the editor then shows the content
// as stored and names its version on the next save.
test('a content save confirms with the rendered content, before or after its answer', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  const title = editor.getByRole('textbox', { name: 'Titel 1' });

  await title.fill('Wartung');
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  await page.evaluate(() => window.uiContractOfferContentRender?.(2, [{ title: 'Wartung', positions: [] }]));
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
  await expect(editor.getByText(/inzwischen geändert/)).toHaveCount(0);

  await title.fill('Wartung Heizung');
  await save.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
    expectedContentVersion: 2,
  });
  await answerHeldWrite(page, null);
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(3, [{ title: 'Wartung Heizung', positions: [] }]),
  );
  await expect(save).not.toHaveAttribute('aria-busy', 'true');
  await expect(title).toHaveValue('Wartung Heizung');
  await expect(editor.getByText(/inzwischen geändert/)).toHaveCount(0);
});

// A save is accepted but its answer is lost; another session then saves, and
// the page shows that later version. The retry sends the same attempt, which
// answers the first save's version: the page has passed it, so the save
// confirms at once instead of waiting for a further change.
test('a retried content save whose version the page has passed confirms at once', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Wartung');

  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  await answerHeldWrite(page, 'answer_lost');
  await expect(
    editor.getByText('Die Positionen konnten nicht gespeichert werden. Versuche es erneut.'),
  ).toBeVisible();
  await page.evaluate(() => window.uiContractOfferContentRender?.(3, [{ title: 'Heizung', positions: [] }]));

  await save.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  const [first, retry] = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(retry).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
  await expect(save).not.toHaveAttribute('aria-busy', 'true');
});

// Untouched text takes another session's newer content by itself, so a
// refused save of it says so instead of pointing to „Neu laden“.
test('a refused save of untouched content names the newer content it now shows', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-offer-content');
  await answerHeldWrite(page, 'offer_changed');
  const sentence = editor.getByText('Du siehst jetzt die aktuelle Fassung.', { exact: false });
  await expect(sentence).toBeVisible();
  await expect(editor.getByText(/Neu laden/)).toHaveCount(0);
  // A change of the content ends the sentence about the earlier one.
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await expect(sentence).toHaveCount(0);
});

// An article whose stored unit is outside the list becomes a Position without
// a unit: the editor says so at the field, and a save marks the unit, focuses
// it and sends nothing until the office picks one. The save names the article.
test('a Position from an article with an unknown unit asks for a unit before it saves', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Material');

  await editor.getByRole('combobox', { name: 'Artikel zu Titel 1 hinzufügen' }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [{ value: 'contract-article', label: 'KB-15 · Kupferbogen 15 mm' }]),
  );
  await page.getByRole('option', { name: 'KB-15 · Kupferbogen 15 mm' }).click();
  await expect(editor.getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('Kupferbogen 15 mm');
  await expect(editor.getByRole('textbox', { name: 'Einzelpreis netto' })).toHaveValue('4,95');
  await expect(editor.getByText('Aus Artikel KB-15 · Kupferbogen 15 mm')).toBeVisible();
  await expect(editor.getByText('Preis: Listenpreis')).toBeVisible();
  await expect(editor.getByText('Die Einheit des Artikels ist unbekannt. Wähle eine.')).toBeVisible();

  await save.click();
  await expect(editor.getByText('Wähle eine Einheit.')).toBeVisible();
  const unit = editor.getByRole('combobox', { name: 'Einheit' });
  await expect(unit).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await unit.click();
  await page.getByRole('option', { name: 'Stück', exact: true }).click();
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    sections: [
      {
        title: 'Material',
        positions: [
          {
            kind: 'free',
            unit: 'piece',
            unitPriceCents: 495,
            source: { kind: 'article', id: 'contract-article' },
            // The office chose the unit the price is for: the price is its own.
            priceSource: { kind: 'manuell' },
          },
        ],
      },
    ],
  });
});

// A Leistung becomes a Position with its cost rate at the customer's own
// price; a markup on the cost sets the price, a typed price clears the
// markup, either makes the price „manuell“, and the office's calculation
// follows. The save sends the Position's own cost and price source beside its price.
test('a Leistung brings its cost, a markup sets the price, and the calculation shows the margin', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Montage');

  await editor.getByRole('combobox', { name: 'Leistung zu Titel 1 hinzufügen' }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [{ value: 'contract-leistung', label: 'L-7 · Monteurstunde' }]),
  );
  await page.getByRole('option', { name: 'L-7 · Monteurstunde' }).click();
  const price = editor.getByRole('textbox', { name: 'Einzelpreis netto' });
  const markup = editor.getByRole('textbox', { name: 'Aufschlag %' });
  await expect(price).toHaveValue('72,50');
  await expect(editor.getByRole('textbox', { name: 'Kosten netto' })).toHaveValue('41,80');
  await expect(editor.getByText('Aus Leistung L-7 · Monteurstunde')).toBeVisible();
  await expect(editor.getByText('Preis: Kundenkondition 2 ab 01.01.2026')).toBeVisible();
  await expect(editor.getByText('Kosten 41,80 € · Marge 30,70 € (42,3 %)')).toBeVisible();

  await markup.fill('12,5');
  await expect(price).toHaveValue('47,03');
  await expect(editor.getByText('Preis: manuell')).toBeVisible();
  const panel = editor.getByRole('region', { name: 'Kalkulation' });
  await expect(editor.getByText('Kosten 41,80 € · Marge 5,23 € (11,1 %)')).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Titel 1 · Montage' })).toContainText('Marge %11,1 %');
  await expect(panel.getByRole('group', { name: 'Angebot gesamt' })).toContainText('Kosten41,80 €');
  await price.fill('50,00');
  await expect(markup).toHaveValue('');

  // A markup that does not read says so at once and leaves the price; it is never saved.
  await markup.fill('abc');
  await expect(
    editor.getByText('Gib den Aufschlag in Prozent von 0 bis 999,9 an, zum Beispiel 25 oder 12,5.'),
  ).toBeVisible();
  await expect(price).toHaveValue('50,00');
  const cost = editor.getByRole('textbox', { name: 'Kosten netto' });
  await cost.fill('41,8x');
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(
    editor.getByText('Gib die Kosten netto an, zum Beispiel 48,20, oder lass das Feld leer.'),
  ).toBeVisible();
  await expect(cost).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await cost.fill('41,80');
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-offer-content');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    sections: [
      {
        title: 'Montage',
        positions: [
          {
            unit: 'hour',
            unitPriceCents: 5000,
            source: { kind: 'leistung', id: 'contract-leistung' },
            cost: { amountCents: 4180, priceQuantity: 1 },
            priceSource: { kind: 'manuell' },
          },
        ],
      },
    ],
  });
});

// An article's price can arrive while a save of the earlier content runs,
// before or after its answer: the save confirms, no other session's change is
// claimed, and the added Position stays to save on the saved version.
for (const order of ['article first', 'answer first'] as const) {
  test(`a Position whose article arrives during a save stays after the save (${order})`, async ({ page }) => {
    await openContractFixture(page, 'offers');
    const editor = page.getByRole('form', { name: 'Titel und Positionen' });
    const save = editor.getByRole('button', { name: 'Speichern', exact: true });
    await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
    await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Material');

    await page.evaluate(() => {
      window.uiContractHoldArticleRead = true;
    });
    await editor.getByRole('combobox', { name: 'Artikel zu Titel 1 hinzufügen' }).click();
    await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
    await page.evaluate(() =>
      window.optionContract.resolve(0, [{ value: 'contract-article', label: 'KB-15 · Kupferbogen 15 mm' }]),
    );
    await page.getByRole('option', { name: 'KB-15 · Kupferbogen 15 mm' }).click();
    await expect.poll(() => page.evaluate(() => window.uiContractArticleRead !== null)).toBe(true);

    await save.click();
    await expectHeldWrite(page, 'save-offer-content');
    const name = editor.getByRole('textbox', { name: 'Bezeichnung' });
    if (order === 'article first') {
      await page.evaluate(() => window.uiContractArticleRead?.());
      await expect(name).toHaveValue('Kupferbogen 15 mm');
      await answerHeldWrite(page, null);
    } else {
      await answerHeldWrite(page, null);
      await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer)).toBeNull();
      await page.evaluate(() => window.uiContractArticleRead?.());
      await expect(name).toHaveValue('Kupferbogen 15 mm');
    }
    await page.evaluate(() =>
      window.uiContractOfferContentRender?.(2, [{ title: 'Material', positions: [] }]),
    );
    await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
    await expect(name).toHaveValue('Kupferbogen 15 mm');
    await expect(editor.getByText(/inzwischen geändert/)).toHaveCount(0);

    await editor.getByRole('combobox', { name: 'Einheit' }).click();
    await page.getByRole('option', { name: 'Stück', exact: true }).click();
    await save.click();
    await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
    expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
      expectedContentVersion: 2,
      sections: [{ title: 'Material', positions: [{ source: { kind: 'article', id: 'contract-article' } }] }],
    });
  });
}

// Another session reorders the Titel while an article's price is read: the
// pick counts as an own change, so the editor offers „Neu laden“ instead of
// taking the new order, and the article lands under the Titel it was picked for.
test('an article lands under its Titel when another session reorders them during the read', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(2, [
      { title: 'Heizung', positions: [] },
      { title: 'Material', positions: [] },
    ]),
  );
  await expect(editor.getByRole('textbox', { name: 'Titel 2' })).toHaveValue('Material');

  await page.evaluate(() => {
    window.uiContractHoldArticleRead = true;
  });
  await editor.getByRole('combobox', { name: 'Artikel zu Titel 2 hinzufügen' }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [{ value: 'contract-article', label: 'KB-15 · Kupferbogen 15 mm' }]),
  );
  await page.getByRole('option', { name: 'KB-15 · Kupferbogen 15 mm' }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractArticleRead !== null)).toBe(true);
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(3, [
      { title: 'Material', positions: [] },
      { title: 'Heizung', positions: [] },
    ]),
  );
  await page.evaluate(() => window.uiContractArticleRead?.());

  await expect(editor.getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('Kupferbogen 15 mm');
  await expect(editor.getByRole('textbox', { name: 'Titel 2' })).toHaveValue('Material');
  const material = editor
    .getByRole('listitem')
    .filter({ has: page.getByRole('textbox', { name: 'Titel 2' }) });
  await expect(material.getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('Kupferbogen 15 mm');
  // A live region, so a screen reader hears of the newer version while the typing goes on.
  await expect(editor.getByRole('status').filter({ hasText: /inzwischen geändert/ })).toBeVisible();
});

// „Neu laden“ discards own changes, a pending article pick too: its price,
// arriving later, adds no Position to the Titel that now holds its place.
test('an article read that ends after „Neu laden“ adds no Position', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(2, [
      { title: 'Heizung', positions: [] },
      { title: 'Material', positions: [] },
    ]),
  );
  await page.evaluate(() => {
    window.uiContractHoldArticleRead = true;
  });
  await editor.getByRole('combobox', { name: 'Artikel zu Titel 2 hinzufügen' }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [{ value: 'contract-article', label: 'KB-15 · Kupferbogen 15 mm' }]),
  );
  await page.getByRole('option', { name: 'KB-15 · Kupferbogen 15 mm' }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractArticleRead !== null)).toBe(true);
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(3, [
      { title: 'Material', positions: [] },
      { title: 'Heizung', positions: [] },
    ]),
  );
  await editor.getByRole('button', { name: 'Neu laden', exact: true }).click();
  await expect(editor.getByRole('textbox', { name: 'Titel 2' })).toHaveValue('Heizung');
  await page.evaluate(() => window.uiContractArticleRead?.());

  await expect(editor.getByText('Summe Titel 2: 0,00 €')).toBeVisible();
  await expect(editor.getByRole('textbox', { name: 'Bezeichnung' })).toHaveCount(0);
});

// A Bedarfs- or Alternativposition counts in no sum; an Alternativposition is
// preset to the Normalposition above it, and a save stops at „Alternative zu“
// while it names none.
test('an Alternativposition names its Position and difference, stays out of the sums and needs a Normalposition', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Wärmeerzeuger');
  const row = (number: string) => editor.getByRole('listitem', { name: `Position ${number}` });
  for (const [number, name, price] of [
    ['1.1', 'Wandgerät 24 kW', '100,00'],
    ['1.2', 'Wandgerät 18 kW', '80,00'],
  ] as const) {
    await editor.getByRole('button', { name: 'Position', exact: true }).click();
    await row(number).getByRole('textbox', { name: 'Bezeichnung' }).fill(name);
    await row(number).getByRole('textbox', { name: 'Einzelpreis netto' }).fill(price);
  }
  await row('1.2').getByRole('combobox', { name: 'Positionsart' }).click();
  await page.getByRole('option', { name: 'Alternativposition', exact: true }).click();
  await expect(row('1.2').getByRole('combobox', { name: 'Alternative zu' })).toContainText(
    '1.1 · Wandgerät 24 kW',
  );
  await expect(
    editor.getByText('Alternativposition zu 1.1, Minderpreis 20,00 €. Nicht in der Summe.'),
  ).toBeVisible();
  await expect(editor.getByText('(80,00 €)')).toBeVisible();
  await expect(editor.getByText('Summe Titel 1: 100,00 €')).toBeVisible();
  await expect(editor.getByText('1 Bedarfs- oder Alternativposition zählt nicht mit.')).toBeVisible();

  await row('1.1').getByRole('combobox', { name: 'Positionsart' }).click();
  await page.getByRole('option', { name: 'Bedarfsposition', exact: true }).click();
  await save.click();
  await expect(
    editor.getByText('Wähle die Position, statt der diese Alternative angeboten wird.'),
  ).toBeVisible();
  await expect(row('1.2').getByRole('combobox', { name: 'Alternative zu' })).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  // 1.1 normal again: the Alternativposition still holds it.
  await row('1.1').getByRole('combobox', { name: 'Positionsart' }).click();
  await page.getByRole('option', { name: 'Normalposition', exact: true }).click();
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    sections: [
      {
        positions: [
          { name: 'Wandgerät 24 kW', positionType: { kind: 'normal' } },
          { name: 'Wandgerät 18 kW', positionType: { kind: 'alternative', alternativeTo: 1 } },
        ],
      },
    ],
  });
});

// A Nachlass is a percentage of the Titel's normal Positionen, counts in the
// Titel's sum and „Kalkulation“, and a save stops at its percentage while it
// does not read.
test('a Nachlass of a Titel lowers its sum and the margin, and a save stops at an unreadable percentage', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const row = (number: string) => editor.getByRole('listitem', { name: `Position ${number}` });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Wärmeerzeuger');
  await editor.getByRole('button', { name: 'Position', exact: true }).click();
  await row('1.1').getByRole('textbox', { name: 'Bezeichnung' }).fill('Wandgerät 24 kW');
  await row('1.1').getByRole('textbox', { name: 'Einzelpreis netto' }).fill('100,00');
  await editor.getByRole('button', { name: 'Nachlass oder Zuschlag', exact: true }).click();
  await expect(row('1.2').getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('Nachlass');

  await row('1.2').getByRole('textbox', { name: 'Prozent' }).fill('drei');
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(
    editor.getByText('Gib den Prozentsatz von 0,01 bis 100 an, zum Beispiel 3 oder 2,5.'),
  ).toBeVisible();
  await expect(row('1.2').getByRole('textbox', { name: 'Prozent' })).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await row('1.2').getByRole('textbox', { name: 'Prozent' }).fill('2,5');
  await expect(row('1.2').getByText('-2,50 €')).toBeVisible();
  await expect(editor.getByText('Summe Titel 1: 97,50 €')).toBeVisible();
  const total = page.getByRole('group', { name: 'Angebot gesamt' });
  await expect(total.getByText('Nachlass/Zuschlag')).toBeVisible();
  // Verkauf and Marge both drop by the Nachlass; the Position has no cost.
  await expect(total.getByText('97,50 €')).toHaveCount(2);
  await expect(total.getByText('-2,50 €')).toBeVisible();

  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-offer-content');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    sections: [
      {
        positions: [
          { name: 'Wandgerät 24 kW' },
          {
            kind: 'adjustment',
            name: 'Nachlass',
            adjustment: { direction: 'rabatt', scope: 'titel', percentHundredths: 250 },
          },
        ],
      },
    ],
  });
});

// An article without a sale price today adds nothing, so it leaves nothing to
// save: the untouched text takes another session's content again at once and
// offers no „Neu laden“, and the preview asks for no save (werk-flow/werkflow-planning#582, S14).
test('an article pick that finds no price leaves the editor unchanged', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await page.evaluate(() => window.uiContractOfferContentRender?.(2, [{ title: 'Material', positions: [] }]));
  await page.evaluate(() => {
    window.uiContractHoldArticleRead = true;
    window.uiContractArticleUnpriced = true;
  });
  await editor.getByRole('combobox', { name: 'Artikel zu Titel 1 hinzufügen' }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [{ value: 'contract-article', label: 'KB-15 · Kupferbogen 15 mm' }]),
  );
  await page.getByRole('option', { name: 'KB-15 · Kupferbogen 15 mm' }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractArticleRead !== null)).toBe(true);
  // While the price is read, the pick holds the text.
  await page.evaluate(() => window.uiContractOfferContentRender?.(3, [{ title: 'Heizung', positions: [] }]));
  await expect(editor.getByText(/inzwischen geändert/)).toBeVisible();

  await page.evaluate(() => window.uiContractArticleRead?.());
  await expect(editor.getByText(/Für diesen Artikel gilt heute kein Verkaufspreis/)).toBeVisible();
  await expect(editor.getByRole('textbox', { name: 'Titel 1' })).toHaveValue('Heizung');
  await expect(editor.getByText(/inzwischen geändert/)).toHaveCount(0);
  await page.evaluate(() => window.uiContractOfferContentRender?.(4, [{ title: 'Wartung', positions: [] }]));
  await expect(editor.getByRole('textbox', { name: 'Titel 1' })).toHaveValue('Wartung');
  await expect(editor.getByText(/inzwischen geändert/)).toHaveCount(0);
});

type PdfUrls = { created: string[]; revoked: string[]; held: Array<() => void>; digested: number };

declare global {
  interface Window {
    uiContractPdfUrls: PdfUrls;
  }
}

/**
 * Before the bundle loads: counts every blob: URL created and revoked, holds
 * each SHA-256 digest until the spec releases it, and counts the digests that
 * ended. The reader's steps after a digest are microtasks, so they have run
 * when the next evaluation reads the count.
 */
async function watchPdfUrls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const urls: PdfUrls = { created: [], revoked: [], held: [], digested: 0 };
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (object) => {
      const url = create(object);
      urls.created.push(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.revoked.push(url);
      revoke(url);
    };
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    Object.defineProperty(crypto.subtle, 'digest', {
      value: (algorithm: AlgorithmIdentifier, data: BufferSource) =>
        new Promise<ArrayBuffer>((resolve, reject) => {
          urls.held.push(() =>
            digest(algorithm, data).then((bytes) => {
              urls.digested += 1;
              resolve(bytes);
            }, reject),
          );
        }),
    });
    window.uiContractPdfUrls = urls;
  });
  await page.route('http://localhost/api/angebote/vorschau**', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
  );
}

const pdfUrls = (page: Page) =>
  page.evaluate(() => {
    const { created, revoked, held, digested } = window.uiContractPdfUrls;
    return { created: [...created], revoked: [...revoked], held: held.length, digested };
  });
const releaseDigests = (page: Page) =>
  page.evaluate(() => {
    for (const release of window.uiContractPdfUrls.held.splice(0)) release();
  });

test('a blocked phone preview scrolls by keyboard and offers only the saved PDF after a retry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let failed = true;
  await page.route('http://localhost/api/angebote/vorschau**', (route) =>
    route.fulfill(failed ? { status: 500 } : { contentType: 'application/pdf', body: '%PDF-1.4\n' }),
  );
  await openContractFixture(page, 'offers', { stylesheet: true });
  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' });
  const region = dialog.getByRole('region', { name: 'Vorschau ANG-2026-001' });
  const link = dialog.getByRole('link', { name: 'In neuem Tab öffnen' });
  await expect(region.getByRole('alert')).toBeVisible();
  await expect(link).toHaveCount(0);
  failed = false;
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(link).toHaveAttribute('href', /^blob:/);
  await expectDockedActions(dialog.locator('[data-pattern-region="actions"]'));
  await region.focus();
  await page.keyboard.press('End');
  await expect.poll(() => region.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Als gesendet festhalten' })).toHaveCount(0);
});

test('the preview of an outdated Nachtragsangebot names the new Nachweis and offers no send', async ({
  page,
}) => {
  await page.route('http://localhost/api/angebote/vorschau**', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
  );
  await page.addInitScript(() => {
    window.uiContractOfferExtraBlock = 'outdated';
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' });
  await expect(dialog.getByText(/^Der Nachweis zu diesem Nachtrag hat inzwischen/)).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'In neuem Tab öffnen' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Als gesendet festhalten' })).toHaveCount(0);
});

test('a failed read of the Nachtrag blocks the send until the retry in the preview lands', async ({
  page,
}) => {
  // Before the draft's „Gültig bis“.
  await page.clock.setFixedTime(new Date('2026-11-30T09:00:00Z'));
  await page.route('http://localhost/api/angebote/vorschau**', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
  );
  await openContractFixture(page, 'offers');
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(2, [
      { title: 'Wartung', positions: [{ kind: 'text', name: 'Jährliche Wartung', description: '' }] },
    ]),
  );
  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' });
  const channel = dialog.getByRole('combobox', { name: 'Gesendet per' });
  const send = dialog.getByRole('button', { name: 'Als gesendet festhalten', exact: true });
  await channel.click();
  await page.getByRole('option', { name: 'Heruntergeladen', exact: true }).click();
  await expect(send).toBeVisible();
  await page.evaluate(() => {
    window.uiContractOfferExtraRender?.('unknown');
    window.addEventListener('ui-contract:route-refresh', () => window.uiContractOfferExtraRender?.(null));
  });
  const alert = dialog.getByRole('alert').filter({ hasText: 'Der Nachtrag ist gerade nicht erreichbar' });
  await expect(alert).toBeVisible();
  await expect(send).toHaveCount(0);
  await alert.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(alert).toHaveCount(0);
  await expect(send).toBeVisible();
  await expect(channel).toHaveText('Heruntergeladen');
});

// Someone else sent the offer while its preview is open: the server would refuse this send, so the
// dialog offers it no more and says why. The PDF stays readable.
test('an offer sent elsewhere takes the send out of its open preview and keeps the PDF', async ({ page }) => {
  // Before the draft's „Gültig bis“.
  await page.clock.setFixedTime(new Date('2026-11-30T09:00:00Z'));
  await page.route('http://localhost/api/angebote/vorschau**', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
  );
  await openContractFixture(page, 'offers');
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(2, [
      { title: 'Wartung', positions: [{ kind: 'text', name: 'Jährliche Wartung', description: '' }] },
    ]),
  );
  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' });
  const send = dialog.getByRole('button', { name: 'Als gesendet festhalten', exact: true });
  await dialog.getByRole('combobox', { name: 'Gesendet per' }).click();
  await page.getByRole('option', { name: 'Heruntergeladen', exact: true }).click();
  await expect(send).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'In neuem Tab öffnen' })).toBeVisible();
  await page.evaluate(() => window.uiContractOfferMovedOnRender?.(2));
  await expect(dialog.getByText('Das Angebot ist kein Entwurf mehr.', { exact: true })).toBeVisible();
  await expect(send).toHaveCount(0);
  await expect(dialog.getByRole('combobox', { name: 'Gesendet per' })).toHaveCount(0);
  await expect(dialog.getByTitle('Vorschau ANG-2026-001')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'In neuem Tab öffnen' })).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('the preview keeps its channel through a failed refresh of the offer and sends after the retry', async ({
  page,
}) => {
  // Before the draft's „Gültig bis“.
  await page.clock.setFixedTime(new Date('2026-11-30T09:00:00Z'));
  await page.route('http://localhost/api/angebote/vorschau**', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
  );
  await openContractFixture(page, 'offers');
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(2, [
      { title: 'Wartung', positions: [{ kind: 'text', name: 'Jährliche Wartung', description: '' }] },
    ]),
  );
  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' });
  const channel = dialog.getByRole('combobox', { name: 'Gesendet per' });
  await channel.click();
  await page.getByRole('option', { name: 'Heruntergeladen', exact: true }).click();
  await expect(dialog.getByRole('link', { name: 'In neuem Tab öffnen' })).toBeVisible();
  await failRefreshUntilRetry(page);
  await recoverInDialog(page, dialog, 'Als gesendet festhalten');
  await expect(channel).toHaveText('Heruntergeladen');
  await dialog.getByRole('button', { name: 'Als gesendet festhalten', exact: true }).click();
  await expectHeldWrite(page, 'send-offer');
});

test('an open Annahme waits while the Nachtrag cannot be read and keeps its values through the retry', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
  const name = dialog.getByRole('textbox', { name: 'Angenommen von', exact: true });
  await name.fill('Erika Musterfrau');
  await page.evaluate(() => {
    window.uiContractOfferExtraRender?.('unknown');
    window.addEventListener('ui-contract:route-refresh', () => window.uiContractOfferExtraRender?.(null));
  });
  await recoverInDialog(page, dialog, 'Annahme erfassen');
  await expect(name).toHaveValue('Erika Musterfrau');
});

test('an open Annahme sends nothing once the retry reports a newer Nachweis, and says why', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
  const name = dialog.getByRole('textbox', { name: 'Angenommen von', exact: true });
  await name.fill('Erika Musterfrau');
  await page.evaluate(() => {
    window.uiContractOfferExtraRender?.('unknown');
    window.addEventListener('ui-contract:route-refresh', () =>
      window.uiContractOfferExtraRender?.('outdated'),
    );
  });
  await recoverInDialog(page, dialog, 'Annahme erfassen');
  await expect(
    dialog.getByRole('button', { name: 'Annahme erfassen', exact: true }),
  ).toHaveAccessibleDescription(/^Der Nachweis hat inzwischen eine neue Fassung/);
  await expect(name).toHaveValue('Erika Musterfrau');
  await dialog.getByRole('combobox', { name: 'Angenommen per' }).click();
  await page.getByRole('option', { name: 'Telefon', exact: true }).click();
  await name.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Annahme erfassen', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

// The preview reads the PDF as bytes and shows it through a blob: URL. Closed
// while the bytes' digest is still computed, it allocates no URL that stays;
// closed after the PDF showed, it revokes the one it made.
test('a preview closed during its digest or after it showed leaves no blob URL behind', async ({ page }) => {
  await watchPdfUrls(page);
  await openContractFixture(page, 'offers');
  const preview = page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' });

  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  await expect.poll(async () => (await pdfUrls(page)).held).toBe(1);
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await releaseDigests(page);
  // The read ends after the close: whatever it allocated is revoked again.
  await expect.poll(async () => (await pdfUrls(page)).digested).toBe(1);
  const closedEarly = await pdfUrls(page);
  expect(closedEarly.revoked).toEqual(expect.arrayContaining(closedEarly.created));

  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  await expect.poll(async () => (await pdfUrls(page)).held).toBe(1);
  await releaseDigests(page);
  await expect(preview.locator('iframe')).toHaveAttribute('src', /^blob:/);
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect
    .poll(async () => {
      const { created, revoked } = await pdfUrls(page);
      return created.length > 0 && created.every((url) => revoked.includes(url));
    })
    .toBe(true);
});

// „Bearbeiten“ of a sent offer asks first, shows pending in its first frame,
// names the version the page showed, and keeps the dialog with the reason when
// another session changed the offer meanwhile.
test('starting revision 2 of a sent offer confirms first and keeps the dialog on a refusal', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Revision 2 bearbeiten?' });
  await expect(dialog.getByText(/Revision 1 bleibt so, wie du sie gesendet hast/)).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  const confirm = dialog.getByRole('button', { name: 'Revision 2 bearbeiten', exact: true });
  await confirm.click();
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  await expectHeldWrite(page, 'start-offer-revision');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    offerId: '95000000-0000-4000-8000-000000000001',
    expectedVersion: 1,
  });
  await answerHeldWrite(page, 'offer_changed');
  await expect(dialog.getByText('Jemand hat das Angebot gerade geändert. Lade die Seite neu.')).toBeVisible();
  await expect(confirm).toBeEnabled();
});

test('the start of a revision waits for a failed refresh of the offer and gives the focus back on cancel', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
  });
  await openContractFixture(page, 'offers');
  const edit = page.getByRole('button', { name: 'Bearbeiten', exact: true });
  const dialog = page.getByRole('alertdialog', { name: 'Revision 2 bearbeiten?' });
  await edit.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();

  await edit.press('Enter');
  await failRefreshUntilRetry(page);
  const confirm = dialog.getByRole('button', { name: 'Revision 2 bearbeiten', exact: true });
  const retry = dialog.getByRole('alert').getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeVisible();
  await expect(confirm).toBeDisabled();
  await retry.click();
  await expect(retry).toHaveCount(0);
  await confirm.click();
  await expectHeldWrite(page, 'start-offer-revision');
});

for (const width of [375, 1280]) {
  test(`at ${width} px the acceptance of a previous revision keeps the draft warning and the proof reachable`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.addInitScript(() => {
      window.uiContractOfferSent = true;
      window.uiContractOfferRevised = true;
      window.uiContractOfferSkontoTiers = true;
    });
    await openContractFixture(page, 'offers', { stylesheet: true });
    await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
    await expect(dialog.getByText(/Revision 2 ist noch ein Entwurf/)).toBeInViewport();
    await expectRow(
      [
        dialog.getByRole('group', { name: 'Angenommen am' }),
        dialog.getByRole('combobox', { name: 'Angenommen per' }),
      ],
      width === 375 ? 'stacked' : 'side by side',
    );
    const option = dialog.getByRole('checkbox', { name: /Neutralisationsbox/ });
    const nextOption = dialog.getByRole('checkbox', { name: /Magnetfilter/ });
    // A 44 px tap area must not reach into the next option: it would change the accepted amount.
    await expect
      .poll(async () => ((await nextOption.boundingBox())?.y ?? 0) - ((await option.boundingBox())?.y ?? 0))
      .toBeGreaterThanOrEqual(44);
    await option.check();
    await expect(dialog.getByText(/6.039,25/)).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Notiz' }).fill('Telefonisch bestätigt');
    await expect(dialog.getByText('Datei auswählen')).toBeInViewport();
    await expectDockedActions(dialog.locator('[data-pattern-region="actions"]'));
    await dialog.getByRole('button', { name: 'Annahme erfassen' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Angenommen von' })).toBeFocused();
    await expect(dialog.getByRole('textbox', { name: 'Notiz' })).toHaveValue('Telefonisch bestätigt');
  });
}

// „Annahme erfassen“: it records against the version it opened on, its fields wait while it is sent
// and keep their values after a failure. A
// press repeated after a failure keeps its retry key, so an Annahme recorded
// before a lost answer answers again; corrected values take a new key, which a recorded Annahme
// refuses instead of answering with the first values.
test('an Annahme keeps the version it opened on and locks its fields; a retry keeps its key, corrected values take a new one', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
  // The page renders a newer version while the dialog is open: the Annahme stays on what it opened on.
  await page.evaluate(() => window.uiContractOfferServerRender?.(5));
  await dialog.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
  await dialog.getByRole('combobox', { name: 'Angenommen per' }).click();
  await page.getByRole('option', { name: 'Telefon', exact: true }).click();
  await dialog.getByRole('checkbox', { name: /^1\.2 Neutralisationsbox/ }).check();
  const record = dialog.getByRole('button', { name: 'Annahme erfassen', exact: true });
  await record.click();
  await expectHeldWrite(page, 'accept-offer');
  // While the Annahme is sent, the fields hold what the server records.
  const name = dialog.getByRole('textbox', { name: 'Angenommen von' });
  await expect(name).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    expectedVersion: 1,
    revision: 1,
    acceptedByName: 'Erika Musterfrau',
    channel: 'telefon',
    chosenOptions: ['1.2'],
    skontoTier: null,
    skontoNoneTicked: false,
  });
  await answerHeldWrite(page, 'save_failed');
  await expect(dialog.getByText('Das konnte nicht festgehalten werden. Versuche es erneut.')).toBeVisible();
  await expect(name).toBeEnabled();
  await expect(name).toHaveValue('Erika Musterfrau');

  const keys = () =>
    page.evaluate(() =>
      window.uiContractWrites.calls.map((call) =>
        typeof call.input === 'object' && call.input !== null && 'attemptKey' in call.input
          ? call.input.attemptKey
          : null,
      ),
    );
  await record.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  await answerHeldWrite(page, 'save_failed');
  await expect(record).toBeEnabled();
  await name.fill('Max Mustermann');
  await record.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  const [first, unchanged, corrected] = await keys();
  expect(unchanged).toBe(first);
  expect(corrected).not.toBe(first);
});

// „Annahme erfassen“ of a revision with „Skonto für Anzahlung“: the tier the customer ticked is
// required, so a press without it marks and focuses the field and sends nothing; the Annahme then
// sends the picked tier.
test('an Annahme of a revision with Skonto tiers needs the ticked tier and sends it', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
    window.uiContractOfferSkontoTiers = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
  await dialog.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
  await dialog.getByRole('combobox', { name: 'Angenommen per' }).click();
  await page.getByRole('option', { name: 'Unterschriebenes Angebot', exact: true }).click();
  const record = dialog.getByRole('button', { name: 'Annahme erfassen', exact: true });
  await record.click();
  await expect(dialog.getByText('Wähle die Stufe, die der Kunde angekreuzt hat.')).toBeVisible();
  const tier = dialog.getByRole('combobox', { name: 'Skonto für Anzahlung' });
  await expect(tier).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

  await tier.click();
  await page.getByRole('option', { name: '5 % Skonto bei 50 % Anzahlung', exact: true }).click();
  await record.click();
  await expectHeldWrite(page, 'accept-offer');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    acceptedByName: 'Erika Musterfrau',
    channel: 'unterschrift',
    skontoTier: { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
    skontoNoneTicked: false,
  });
});

// A customer who signed without ticking a tier: „Keine Stufe angekreuzt“ answers the required field,
// and the Annahme sends no tier and says that none was ticked.
test('an Annahme of a revision with Skonto tiers can record that no tier was ticked', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
    window.uiContractOfferSkontoTiers = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
  await dialog.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
  await dialog.getByRole('combobox', { name: 'Angenommen per' }).click();
  await page.getByRole('option', { name: 'Unterschriebenes Angebot', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Skonto für Anzahlung' }).click();
  await page.getByRole('option', { name: 'Keine Stufe angekreuzt', exact: true }).click();
  await dialog.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  await expectHeldWrite(page, 'accept-offer');
  await expect(dialog.getByText('Wähle die Stufe, die der Kunde angekreuzt hat.')).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    acceptedByName: 'Erika Musterfrau',
    skontoTier: null,
    skontoNoneTicked: true,
  });
});

async function chooseSignedCopy(page: Page) {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
  await dialog.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
  await dialog.getByRole('combobox', { name: 'Angenommen per' }).click();
  await page.getByRole('option', { name: 'Unterschriebenes Angebot', exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'Annahme Lindenhof.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 signed'),
  });
  await expect(dialog.getByText('Annahme Lindenhof.pdf', { exact: true })).toBeVisible();
  return dialog;
}

test('a switch of organization refuses the signed copy before recording the Annahme', async ({ page }) => {
  const dialog = await chooseSignedCopy(page);
  await page.evaluate(() => {
    window.uiContractOfferOrganization = 'other-organization';
  });
  await dialog.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  await expect(dialog).toContainText('Die Organisation hat gewechselt.');
  expect(await page.evaluate(() => window.uiContractStagedUploads)).toEqual([]);
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

// „Annahme erfassen“ with the signed copy: the file is stored before the Annahme is sent, which
// names its upload. A retry after a lost answer sends the same upload under the same key, so the
// first Annahme answers; after a refusal, which discards the upload on the server, the next press
// stores the file again under a new key.
test('an Annahme with a signed copy sends its upload, keeps it for a lost answer and stores it again after a refusal', async ({
  page,
}) => {
  const dialog = await chooseSignedCopy(page);
  const record = dialog.getByRole('button', { name: 'Annahme erfassen', exact: true });
  const sent = (index: number) =>
    page.evaluate((at) => {
      const input = window.uiContractWrites.calls[at]?.input;
      return typeof input === 'object' && input !== null && 'document' in input && 'attemptKey' in input
        ? { document: input.document, attemptKey: input.attemptKey }
        : null;
    }, index);
  const staged = () => page.evaluate(() => window.uiContractStagedUploads.slice());

  await record.click();
  await expectHeldWrite(page, 'accept-offer');
  const first = await sent(0);
  expect(first?.document).toEqual({
    documentId: '97000000-0000-4000-8000-000000000001',
    fileName: 'Annahme Lindenhof.pdf',
  });
  await answerHeldWrite(page, 'answer_lost');
  await expect(record).toBeEnabled();

  await record.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  expect(await sent(1)).toEqual(first);
  expect(await staged()).toEqual(['Annahme Lindenhof.pdf']);
  await answerHeldWrite(page, 'save_outcome_unknown');
  await expect(
    dialog.getByText('Die Annahme konnte nicht bestätigt werden. Versuche es erneut.'),
  ).toBeVisible();
  await record.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  expect(await sent(2)).toEqual(first);
  expect(await staged()).toEqual(['Annahme Lindenhof.pdf']);
  await answerHeldWrite(page, 'offer_changed');
  await expect(dialog.getByText('Jemand hat das Angebot gerade geändert. Lade die Seite neu.')).toBeVisible();

  await record.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  const third = await sent(3);
  expect(third?.document).toEqual({
    documentId: '97000000-0000-4000-8000-000000000002',
    fileName: 'Annahme Lindenhof.pdf',
  });
  expect(third?.attemptKey).not.toBe(first?.attemptKey);
  expect(await staged()).toHaveLength(2);
});

// Copy failures after an unknown write outcome preserve the upload and attempt,
// so an unchanged retry confirms the original Annahme without uploading again.
test('an Annahme reuses one upload and attempt through an unknown outcome and a copy failure until confirmation', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferSent = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
  await dialog.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
  await dialog.getByRole('combobox', { name: 'Angenommen per' }).click();
  await page.getByRole('option', { name: 'Unterschriebenes Angebot', exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'Annahme Lindenhof.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 signed'),
  });
  await expect(dialog.getByText('Annahme Lindenhof.pdf', { exact: true })).toBeVisible();
  const record = dialog.getByRole('button', { name: 'Annahme erfassen', exact: true });
  const sent = (index: number) =>
    page.evaluate((at) => {
      const input = window.uiContractWrites.calls[at]?.input;
      return typeof input === 'object' && input !== null && 'document' in input && 'attemptKey' in input
        ? { document: input.document, attemptKey: input.attemptKey }
        : null;
    }, index);
  const staged = () => page.evaluate(() => window.uiContractStagedUploads.slice());

  await record.click();
  await expectHeldWrite(page, 'accept-offer');
  const first = await sent(0);
  expect(first?.document).toEqual({
    documentId: '97000000-0000-4000-8000-000000000001',
    fileName: 'Annahme Lindenhof.pdf',
  });
  await answerHeldWrite(page, 'save_outcome_unknown');
  await expect(record).toBeEnabled();
  await record.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  expect(await sent(1)).toEqual(first);
  await answerHeldWrite(page, 'upload_failed');
  await expect(record).toBeEnabled();
  await record.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  expect(await sent(2)).toEqual(first);
  expect(await staged()).toEqual(['Annahme Lindenhof.pdf']);
  await page.evaluate(() => window.uiContractOfferMovedOnRender?.(3));
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(visibleText(page, 'Die Annahme von ANG-2026-001 ist erfasst.', true)).toBeVisible();
});

// „In Arbeit übernehmen“: a new job without a title marks the field, focuses it and sends nothing.
// The conversion is sent against the version the dialog opened on. When the page then shows the
// work, the trigger goes, but the dialog stays until the conversion has settled, and its banner
// names the article Position it planned as no material.
for (const [trigger, title, outcome] of [
  ['Ablehnung erfassen', 'Ablehnung erfassen', 'abgelehnt'],
  ['Zurückziehen', 'Angebot zurückziehen', 'zurueckgezogen'],
  ['Annahme zurücknehmen', 'Annahme zurücknehmen', null],
] as const) {
  test(`${title} keeps its reason through a lost answer and a refusal`, async ({ page }) => {
    await page.addInitScript((accepted) => {
      window.uiContractOfferSent = !accepted;
      window.uiContractOfferRevised = !accepted;
      window.uiContractOfferAccepted = accepted;
    }, outcome === null);
    await openContractFixture(page, 'offers', { stylesheet: true });
    await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
    await page.getByRole('menuitem', { name: trigger, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title });
    const reason = dialog.getByRole('textbox', { name: 'Grund' });
    const submit = dialog.getByRole('button', { name: title, exact: true });
    if (outcome) await expect(dialog.getByText(/Der Entwurf der nächsten Revision/)).toBeVisible();
    else await expect(dialog.getByText(/Sie bleibt im Verlauf/)).toBeVisible();
    await submit.click();
    await expect(reason).toBeFocused();
    await reason.fill('Leistungsumfang geändert');
    const kind = outcome ? 'close-offer' : 'withdraw-acceptance';
    await submit.click();
    await expectHeldWrite(page, kind);
    await page.keyboard.press('Escape');
    await expect(reason).toBeDisabled();
    await answerHeldWrite(page, 'answer_lost');
    await expect(reason).toHaveValue('Leistungsumfang geändert');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await submit.click();
    await expectHeldWrite(page, kind, kind);
    const [first, retry] = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
    expect(first).toMatchObject({
      expectedVersion: 1,
      reason: 'Leistungsumfang geändert',
      ...(outcome && { outcome }),
    });
    expect(retry).toEqual(first);
    await answerHeldWrite(page, 'offer_changed');
    await expect(dialog.getByRole('alert')).toContainText('Jemand hat das Angebot gerade geändert.');
    await expect(reason).toHaveValue('Leistungsumfang geändert');
  });
}

for (const work of ['job', 'project'] as const) {
  test(`an offer for an existing ${work} asks for a title only for new work and retains it on refusal`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript((kind) => {
      window.uiContractOfferAccepted = true;
      window.uiContractOfferWork = kind;
    }, work);
    await openContractFixture(page, 'offers', { stylesheet: true });
    await page.getByRole('button', { name: 'In Arbeit übernehmen' }).click();
    const dialog = page.getByRole('dialog', { name: 'In Arbeit übernehmen' });
    const target = dialog.getByRole('combobox', { name: 'Übernehmen als' });
    const title = dialog.getByRole('textbox', { name: 'Titel' });
    await expect(target).toHaveText(work === 'job' ? 'Auftrag Heizung Hofweg' : 'Projekt Heizung Hofweg');
    await expect(title).toHaveCount(0);
    await target.click();
    await page.getByRole('option', { name: 'Neues Projekt' }).click();
    await title.fill('Sanierung Hofweg');
    await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
    await expectHeldWrite(page, 'convert-offer');
    await expect(target).toBeDisabled();
    await answerHeldWrite(page, 'offer_changed');
    await expect(dialog.getByRole('alert')).toBeInViewport();
    await expect(target).toHaveText('Neues Projekt');
    await expect(title).toHaveValue('Sanierung Hofweg');
  });
}

test('a conversion keeps its dialog until the page shows the work, then names the material it did not plan', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfferAccepted = true;
  });
  await openContractFixture(page, 'offers');
  const trigger = page.getByRole('button', { name: 'In Arbeit übernehmen', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'In Arbeit übernehmen' });
  const title = dialog.getByRole('textbox', { name: 'Titel' });
  await title.fill('');
  const submit = dialog.getByRole('button', { name: 'Übernehmen', exact: true });
  await submit.click();
  await expect(title).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

  await title.fill('Heizung Hofweg 1');
  await submit.click();
  await expectHeldWrite(page, 'convert-offer');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    expectedVersion: 1,
    target: 'job',
    title: 'Heizung Hofweg 1',
  });
  // The revalidated page arrives with the work before the answer: the trigger goes, the dialog stays.
  await page.evaluate(() => window.uiContractOfferConvertedRender?.(2));
  await expect(trigger).toBeHidden();
  await expect(dialog).toBeVisible();
  await answerHeldWrite(page, null);
  await expect(
    visibleText(page, 'ANG-2026-001 ist jetzt in Arbeit. Nicht als Material geplant: 1.3.', true),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
});

declare global {
  interface Window {
    uiContractShownBanners: string[];
  }
}

/** One of the three changes, driven up to its held write: its trigger, dialog and success banner. */
type OfferChange = {
  sent: boolean;
  trigger: string;
  dialog: (page: Page) => Locator;
  hold: (page: Page) => Promise<void>;
  success: string;
};

const OFFER_CHANGES: Record<string, OfferChange> = {
  '„Als gesendet festhalten“': {
    sent: false,
    trigger: 'Vorschau',
    dialog: (page) => page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' }),
    hold: async (page) => {
      await page.evaluate(() =>
        window.uiContractOfferContentRender?.(2, [
          { title: 'Wartung', positions: [{ kind: 'text', name: 'Jährliche Wartung', description: '' }] },
        ]),
      );
      await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' });
      await expect(dialog.locator('iframe')).toHaveAttribute('src', /^blob:/);
      await dialog.getByRole('combobox', { name: 'Gesendet per' }).click();
      await page.getByRole('option', { name: 'Heruntergeladen', exact: true }).click();
      await dialog.getByRole('button', { name: 'Als gesendet festhalten', exact: true }).click();
      await expectHeldWrite(page, 'send-offer');
    },
    success: 'ist als gesendet festgehalten',
  },
  '„Bearbeiten“ of a sent offer': {
    sent: true,
    trigger: 'Bearbeiten',
    dialog: (page) => page.getByRole('alertdialog', { name: 'Revision 2 bearbeiten?' }),
    hold: async (page) => {
      await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
      await page
        .getByRole('alertdialog', { name: 'Revision 2 bearbeiten?' })
        .getByRole('button', { name: 'Revision 2 bearbeiten', exact: true })
        .click();
      await expectHeldWrite(page, 'start-offer-revision');
    },
    success: 'ist als Entwurf angelegt',
  },
  '„Annahme erfassen“': {
    sent: true,
    trigger: 'Annahme erfassen',
    dialog: (page) => page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' }),
    hold: async (page) => {
      await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
      await dialog.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
      await dialog.getByRole('combobox', { name: 'Angenommen per' }).click();
      await page.getByRole('option', { name: 'Telefon', exact: true }).click();
      await dialog.getByRole('button', { name: 'Annahme erfassen', exact: true }).click();
      await expectHeldWrite(page, 'accept-offer');
    },
    success: 'ist erfasst',
  },
};

// A recorded send, start of a revision or Annahme confirms only once the page shows it. The page
// that shows it offers the action no more: the trigger goes, but the dialog stays until the change
// has settled, then closes with its success banner. When the revalidated page never arrives, the
// shared banner says the view is stale, and no success banner claims the change is on screen, not
// even one the stale banner replaced.
test.describe('an offer change confirms only on its page', () => {
  const STALE =
    'Die Änderung wurde gespeichert, die Ansicht aber noch nicht aktualisiert. Bitte aktualisiere die Seite.';

  test('a refused preview keeps its channel and shows the reason above the actions', async ({ page }) => {
    const change = OFFER_CHANGES['„Als gesendet festhalten“'];
    if (!change) throw new Error('Missing send step');
    await openContractFixture(page, 'offers', { stylesheet: true });
    await change.hold(page);
    const dialog = change.dialog(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await answerHeldWrite(page, 'preview_outdated');
    await expect(dialog.getByRole('alert')).toBeInViewport();
    await expect(dialog.getByRole('combobox', { name: 'Gesendet per' })).toHaveText('Heruntergeladen');
    await expect(dialog.getByRole('link', { name: 'In neuem Tab öffnen' })).toBeVisible();
  });

  test.beforeEach(async ({ page }) => {
    // Before the draft's „Gültig bis“; the settle wait runs on this clock.
    await page.clock.install({ time: new Date('2026-11-30T09:00:00Z') });
    await page.route('http://localhost/api/angebote/vorschau**', (route) =>
      route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
    );
    // Every banner text that renders, also one replaced at once.
    await page.addInitScript(() => {
      const shown: string[] = [];
      window.uiContractShownBanners = shown;
      document.addEventListener('DOMContentLoaded', () =>
        new MutationObserver(() => {
          for (const alert of document.querySelectorAll('[data-banner-id]')) {
            const text = alert.textContent ?? '';
            if (!shown.includes(text)) shown.push(text);
          }
        }).observe(document.body, { childList: true, subtree: true, characterData: true }),
      );
    });
  });

  // The first send is saved and its answer lost; another channel cannot replace the recorded one.
  test('a send repeated through another channel keeps it, says why, and shows the sent offer once closed', async ({
    page,
  }) => {
    const change = OFFER_CHANGES['„Als gesendet festhalten“'];
    if (!change) throw new Error('Missing send step');
    await openContractFixture(page, 'offers');
    // The refreshed page shows the offer as the first press sent it.
    await page.evaluate((refresh) => {
      window.addEventListener(refresh, () => window.uiContractOfferMovedOnRender?.(2));
    }, ROUTE_REFRESH_EVENT);
    await change.hold(page);
    const dialog = change.dialog(page);
    await answerHeldWrite(page, 'answer_lost');
    await expect(dialog.getByRole('alert')).toBeVisible();

    const channel = dialog.getByRole('combobox', { name: 'Gesendet per' });
    await channel.click();
    await page.getByRole('option', { name: 'Post', exact: true }).click();
    await dialog.getByRole('button', { name: 'Als gesendet festhalten', exact: true }).click();
    await expectHeldWrite(page, 'send-offer', 'send-offer');
    const [first, second] = await page.evaluate(() =>
      window.uiContractWrites.calls.map((call) => call.input),
    );
    expect(first).toMatchObject({ channel: 'download', attemptKey: expect.any(String) });
    expect(second).toEqual({ ...Object(first), channel: 'post' });
    await answerHeldWrite(page, 'attempt_changed');
    await expect(dialog.getByRole('alert')).toContainText(
      'Ein früherer Versuch hat andere Werte gespeichert.',
    );
    await expect(channel).toHaveText('Post');

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole('main').getByRole('button', { name: change.trigger, exact: true }),
    ).toHaveCount(0);
  });

  async function open(page: Page, change: OfferChange): Promise<void> {
    if (change.sent) {
      await page.addInitScript(() => {
        window.uiContractOfferSent = true;
      });
    }
    await openContractFixture(page, 'offers');
    await change.hold(page);
  }

  for (const [name, change] of Object.entries(OFFER_CHANGES)) {
    test(`${name}: the page that hides its trigger confirms it`, async ({ page }) => {
      let previews = 0;
      await page.route('http://localhost/api/angebote/vorschau**', (route) => {
        previews += 1;
        return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' });
      });
      await open(page, change);
      // The open dialog hides the page from the accessibility tree: the trigger is found behind it.
      const trigger = page
        .getByRole('main', { includeHidden: true })
        .getByRole('button', { name: change.trigger, exact: true, includeHidden: true });
      await expect(trigger).toHaveCount(1);
      const previewsBefore = previews;
      // The revalidated page arrives with the answer, without the trigger: the dialog stays until it settled.
      await page.evaluate(() => window.uiContractOfferMovedOnRender?.(2));
      await expect(trigger).toHaveCount(0);
      await expect(change.dialog(page)).toBeVisible();
      await answerHeldWrite(page, null);
      await expect(visibleText(page, change.success)).toBeVisible();
      await expect(change.dialog(page)).toHaveCount(0);
      // A preview open over the sent offer keeps the draft's PDF instead of asking for another one.
      expect(previews).toBe(previewsBefore);
    });

    test(`${name}: a page that never arrives shows no success`, async ({ page }) => {
      await open(page, change);
      await answerHeldWrite(page, null);
      await page.clock.runFor(15_001);
      await expect(textInDom(page, STALE)).toHaveCount(1);
      const shown = await page.evaluate(() => window.uiContractShownBanners.slice());
      expect(shown.filter((text) => text.includes(change.success))).toEqual([]);
    });
  }
});

const PICKS = [
  { kind: 'article', label: 'Artikel', option: 'Kupferbogen', names: ['Kupferbogen 15 mm'] },
  { kind: 'leistung', label: 'Leistung', option: 'Monteurstunde', names: ['Monteurstunde'] },
  {
    kind: 'package',
    label: 'Leistungspaket',
    option: 'Wartungspaket',
    names: ['Dichtungssatz', 'Brenner reinigen'],
  },
] as const;

async function startPick(page: Page, pick: (typeof PICKS)[number], title = 2) {
  await page.evaluate((kind) => {
    window.uiContractPickReads[kind].hold = true;
  }, pick.kind);
  const label =
    pick.kind === 'package'
      ? `Leistungspaket in Titel ${title} einfügen`
      : `${pick.label} zu Titel ${title} hinzufügen`;
  const request = await page.evaluate(() => window.optionContract.requests.length);
  await page.getByRole('combobox', { name: label }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(request + 1);
  await page.evaluate(
    ({ index, option }) => window.optionContract.resolve(index, [{ value: 'contract-pick', label: option }]),
    { index: request, option: pick.option },
  );
  await page.getByRole('option', { name: pick.option, exact: true }).click();
  await expect
    .poll(() => page.evaluate((kind) => window.uiContractPickReads[kind].release !== null, pick.kind))
    .toBe(true);
}

for (const pick of PICKS) {
  for (const origin of ['new Titel', 'moved stored Titel']) {
    for (const order of ['render first', 'answer first']) {
      test(`a pending ${pick.kind} stays under its ${origin} across an own save (${order})`, async ({
        page,
      }) => {
        await openContractFixture(page, 'offers');
        const editor = page.getByRole('form', { name: 'Titel und Positionen' });
        const save = editor.getByRole('button', { name: 'Speichern', exact: true });
        if (origin === 'new Titel') {
          for (const [index, title] of ['Heizung', 'Material'].entries()) {
            await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
            await editor.getByRole('textbox', { name: `Titel ${index + 1}` }).fill(title);
          }
        } else {
          await page.evaluate(() =>
            window.uiContractOfferContentRender?.(2, [
              { title: 'Heizung', positions: [] },
              { title: 'Material', positions: [] },
            ]),
          );
        }
        await startPick(page, pick);
        await editor.getByRole('button', { name: 'Titel 2 nach oben', exact: true }).click();
        await save.click();
        await expectHeldWrite(page, 'save-offer-content');
        const version = origin === 'new Titel' ? 2 : 3;
        if (order === 'answer first') {
          await answerHeldWrite(page, null);
          await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer)).toBeNull();
        }
        await page.evaluate(
          (contentVersion) =>
            window.uiContractOfferContentRender?.(contentVersion, [
              { title: 'Material', positions: [] },
              { title: 'Heizung', positions: [] },
            ]),
          version,
        );
        if (order === 'render first') await answerHeldWrite(page, null);
        await expect(save).not.toHaveAttribute('aria-busy', 'true');
        await page.evaluate((kind) => window.uiContractPickReads[kind].release?.(), pick.kind);
        const material = editor
          .getByRole('listitem')
          .filter({ has: page.getByRole('textbox', { name: 'Titel 1', exact: true }) });
        const heizung = editor
          .getByRole('listitem')
          .filter({ has: page.getByRole('textbox', { name: 'Titel 2', exact: true }) });
        await expect
          .poll(() =>
            material
              .getByRole('textbox', { name: 'Bezeichnung', exact: true })
              .evaluateAll((inputs) =>
                inputs.map((input) => (input instanceof HTMLInputElement ? input.value : null)),
              ),
          )
          .toEqual(pick.names);
        await expect(heizung.getByRole('textbox', { name: 'Bezeichnung', exact: true })).toHaveCount(0);
        await expect(editor.getByText(/inzwischen geändert/)).toHaveCount(0);
        if (pick.kind === 'article') {
          await material.getByRole('combobox', { name: 'Einheit', exact: true }).click();
          await page.getByRole('option', { name: 'Stück', exact: true }).click();
        }
        await save.click();
        await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
        expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
          expectedContentVersion: version,
          sections: [
            { title: 'Material', positions: pick.names.map((name) => ({ name })) },
            { title: 'Heizung', positions: [] },
          ],
        });
      });
    }
  }

  test(`a newer load after an own save cannot reuse a pending ${pick.kind}'s Titel`, async ({ page }) => {
    await openContractFixture(page, 'offers');
    const editor = page.getByRole('form', { name: 'Titel und Positionen' });
    const save = editor.getByRole('button', { name: 'Speichern', exact: true });
    const sections = [
      { title: 'Heizung', positions: [] },
      { title: 'Material', positions: [] },
    ];
    await page.evaluate((content) => window.uiContractOfferContentRender?.(2, content), sections);
    await startPick(page, pick);
    await save.click();
    await expectHeldWrite(page, 'save-offer-content');
    await answerHeldWrite(page, null);
    await page.evaluate((content) => window.uiContractOfferContentRender?.(3, content), sections);
    await expect(save).not.toHaveAttribute('aria-busy', 'true');
    await page.evaluate(
      (content) => window.uiContractOfferContentRender?.(4, content),
      [...sections].reverse(),
    );
    await expect(editor.getByRole('textbox', { name: 'Titel 2', exact: true })).toHaveValue('Heizung');
    await page.evaluate((kind) => window.uiContractPickReads[kind].release?.(), pick.kind);
    await expect(editor.getByText(/nicht eingefügt/)).toBeVisible();
    for (const name of pick.names) await expect(editor.getByText(/nicht eingefügt/)).toContainText(name);
    await expect(editor.getByRole('textbox', { name: 'Bezeichnung', exact: true })).toHaveCount(0);
  });

  test(`a discarded Titel names its pending ${pick.kind} as not inserted`, async ({ page }, testInfo) => {
    await openContractFixture(page, 'offers', { stylesheet: pick.kind === 'package' });
    const editor = page.getByRole('form', { name: 'Titel und Positionen' });
    await page.evaluate(() =>
      window.uiContractOfferContentRender?.(2, [
        { title: 'Heizung', positions: [] },
        { title: 'Material', positions: [] },
      ]),
    );
    await startPick(page, pick);
    await page.evaluate(() =>
      window.uiContractOfferContentRender?.(3, [
        { title: 'Material', positions: [] },
        { title: 'Heizung', positions: [] },
      ]),
    );
    await editor.getByRole('button', { name: 'Neu laden', exact: true }).click();
    if (pick.kind === 'package') await captureNotice(page, testInfo, 'before');
    await page.evaluate((kind) => window.uiContractPickReads[kind].release?.(), pick.kind);
    await expect(editor.getByText(/nicht eingefügt/)).toBeVisible();
    for (const name of pick.names) await expect(editor.getByText(/nicht eingefügt/)).toContainText(name);
    await expect(editor.getByRole('textbox', { name: 'Bezeichnung', exact: true })).toHaveCount(0);
    if (pick.kind === 'package') await captureNotice(page, testInfo, 'after');
  });
}

/** The plain notice in the isolated editor, using the same viewports before and after the late result. */
async function captureNotice(page: Page, testInfo: TestInfo, phase: string) {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await switchScheme(page, theme === 'dark' ? 'dark' : 'light');
      const path = testInfo.outputPath(`${phase}-${width}-${theme}.png`);
      await page
        .getByRole('form', { name: 'Titel und Positionen' })
        .screenshot({ path, animations: 'disabled' });
      await testInfo.attach(`${phase}-${width}-${theme}`, { path, contentType: 'image/png' });
    }
  }
}

for (const pick of PICKS) {
  for (const replacement of ['removed Titel', 'reused picker']) {
    test(`a failed pending ${pick.kind} is named after its ${replacement} saves`, async ({ page }) => {
      await openContractFixture(page, 'offers');
      const editor = page.getByRole('form', { name: 'Titel und Positionen' });
      const save = editor.getByRole('button', { name: 'Speichern', exact: true });
      await page.evaluate(() => {
        window.uiContractFailPickReads = true;
        window.uiContractOfferContentRender?.(2, [
          { title: 'Heizung', positions: [] },
          { title: 'Material', positions: [] },
        ]);
      });
      await startPick(page, pick);
      await editor
        .getByRole('button', {
          name: replacement === 'removed Titel' ? 'Titel 2 entfernen' : 'Titel 2 nach oben',
          exact: true,
        })
        .click();
      await save.click();
      await expectHeldWrite(page, 'save-offer-content');
      await answerHeldWrite(page, null);
      const sections =
        replacement === 'removed Titel'
          ? [{ title: 'Heizung', positions: [] }]
          : [
              { title: 'Material', positions: [] },
              { title: 'Heizung', positions: [] },
            ];
      await page.evaluate((content) => window.uiContractOfferContentRender?.(3, content), sections);
      await expect(save).not.toHaveAttribute('aria-busy', 'true');
      if (replacement === 'reused picker')
        await page.evaluate((content) => window.uiContractOfferContentRender?.(4, content), sections);
      await page.evaluate((kind) => window.uiContractPickReads[kind].release?.(), pick.kind);
      const failure = editor.getByRole('alert');
      await expect(failure).toContainText(pick.option);
      await expect(failure).toContainText('Material');
      await expect(failure).toContainText('nicht eingefügt');
      const heizung = editor.getByRole('listitem').filter({
        has: page.getByRole('textbox', {
          name: replacement === 'removed Titel' ? 'Titel 1' : 'Titel 2',
          exact: true,
        }),
      });
      await expect(heizung.getByRole('alert')).toHaveCount(0);
      await expect(heizung.getByRole('button', { name: 'Erneut versuchen', exact: true })).toHaveCount(0);
      await expect(editor.getByRole('textbox', { name: 'Bezeichnung', exact: true })).toHaveCount(0);
    });
  }
}

test('a successful pending pick clears the earlier save error', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(2, [
      { title: 'Heizung', positions: [] },
      { title: 'Material', positions: [] },
    ]),
  );
  await startPick(page, PICKS[0]);
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-offer-content');
  await answerHeldWrite(page, 'invalid_input');
  const stale = editor.getByText('Eine Angabe passt nicht. Prüfe Mengen und Preise und speichere erneut.', {
    exact: true,
  });
  await expect(stale).toBeVisible();
  await page.evaluate(() => window.uiContractPickReads.article.release?.());
  await expect(editor.getByRole('textbox', { name: 'Bezeichnung', exact: true })).toHaveValue(
    'Kupferbogen 15 mm',
  );
  await expect(stale).toHaveCount(0);
  await expect(editor.getByText('Wähle eine Einheit.', { exact: true })).toBeVisible();
});

for (const pick of PICKS) {
  test(`a failed ${pick.kind} read can still retry under its current Titel`, async ({ page }) => {
    await openContractFixture(page, 'offers');
    const editor = page.getByRole('form', { name: 'Titel und Positionen' });
    await page.evaluate(() => {
      window.uiContractFailPickReads = true;
      window.uiContractOfferContentRender?.(2, [
        { title: 'Heizung', positions: [] },
        { title: 'Material', positions: [] },
      ]);
    });
    await startPick(page, pick);
    await page.evaluate((kind) => window.uiContractPickReads[kind].release?.(), pick.kind);
    await expect(editor.getByRole('alert')).toContainText(pick.option);
    await page.evaluate((kind) => {
      window.uiContractFailPickReads = false;
      window.uiContractPickReads[kind].release = null;
    }, pick.kind);
    await editor.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await expect
      .poll(() => page.evaluate((kind) => window.uiContractPickReads[kind].release !== null, pick.kind))
      .toBe(true);
    await expect(editor.getByRole('alert')).toHaveCount(0);
    await page.evaluate((kind) => window.uiContractPickReads[kind].release?.(), pick.kind);
    const material = editor
      .getByRole('listitem')
      .filter({ has: page.getByRole('textbox', { name: 'Titel 2', exact: true }) });
    await expect
      .poll(() =>
        material
          .getByRole('textbox', { name: 'Bezeichnung', exact: true })
          .evaluateAll((inputs) =>
            inputs.map((input) => (input instanceof HTMLInputElement ? input.value : null)),
          ),
      )
      .toEqual(pick.names);
  });
}

for (const title of [1, 2]) {
  test(`starting another picker in Titel ${title} preserves the earlier failed-pick notice`, async ({
    page,
  }) => {
    await openContractFixture(page, 'offers');
    const editor = page.getByRole('form', { name: 'Titel und Positionen' });
    await page.evaluate(() => {
      window.uiContractFailPickReads = true;
      window.uiContractOfferContentRender?.(2, [
        { title: 'Heizung', positions: [] },
        { title: 'Material', positions: [] },
      ]);
    });
    await startPick(page, PICKS[0]);
    await page.evaluate(() => window.uiContractPickReads.article.release?.());
    await expect(editor.getByRole('alert')).toContainText('Kupferbogen');
    await startPick(page, PICKS[1], title);
    await expect(editor.getByRole('alert')).toContainText('Kupferbogen');
    await expect(editor.getByRole('alert')).toContainText('Material');
    await expect(editor.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
  });
}

test('a discarded result preserves the failed save error when it inserts nothing', async ({ page }) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await page.evaluate(() =>
    window.uiContractOfferContentRender?.(2, [
      { title: 'Heizung', positions: [] },
      { title: 'Material', positions: [] },
    ]),
  );
  await startPick(page, PICKS[0]);
  await editor.getByRole('button', { name: 'Titel 2 entfernen', exact: true }).click();
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-offer-content');
  await answerHeldWrite(page, 'save_failed');
  const failure = editor.getByText('Die Positionen konnten nicht gespeichert werden. Versuche es erneut.', {
    exact: true,
  });
  await expect(failure).toBeVisible();
  await page.evaluate(() => window.uiContractPickReads.article.release?.());
  await expect(editor.getByText(/nicht eingefügt/)).toContainText('Kupferbogen');
  await expect(failure).toBeVisible();
  await expect(editor.getByRole('textbox', { name: 'Bezeichnung', exact: true })).toHaveCount(0);
});

const attemptStorageKey =
  'werkflow:offer-content-attempt:95000000-0000-4000-8000-000000000001:93000000-0000-4000-8000-000000000001';
const metadataSchema = saveOfferContentSchema
  .pick({ offerId: true, attemptKey: true, expectedContentVersion: true })
  .extend({ userId: uuidSchema })
  .strict();

test('a content save still works without a profile or browser storage', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfferNoProfile = true;
    Storage.prototype.setItem = () => {
      throw new Error('Storage is unavailable.');
    };
  });
  await openContractFixture(page, 'offers');
  await expect.poll(() => page.evaluate(() => window.todayRefreshProfile.reads)).toBe(1);
  const save = page
    .getByRole('form', { name: 'Titel und Positionen' })
    .getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  await answerHeldWrite(page, null);
  await page.evaluate(() => window.uiContractOfferContentRender?.(2, []));
  await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
});

test('a late profile preserves typed offer content', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfferNoProfile = true;
  });
  await openContractFixture(page, 'offers');
  await expect.poll(() => page.evaluate(() => window.todayRefreshProfile.reads)).toBe(1);
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Wartung');
  await page.evaluate(() => window.todayRefreshProfile.release());
  await expect.poll(() => page.evaluate(() => window.uiContractOfferProfileId)).not.toBeNull();
  await expect(editor.getByRole('textbox', { name: 'Titel 1' })).toHaveValue('Wartung');
});

test('a late profile keeps an unanswered in-memory save key', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfferNoProfile = true;
  });
  await openContractFixture(page, 'offers');
  const save = page
    .getByRole('form', { name: 'Titel und Positionen' })
    .getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  const first = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
  await answerHeldWrite(page, 'answer_lost');
  await expect(save).toBeEnabled();
  await page.evaluate(() => window.todayRefreshProfile.release());
  await expect.poll(() => page.evaluate(() => window.uiContractOfferProfileId)).not.toBeNull();
  await save.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toEqual(first);
  await answerHeldWrite(page, null);
  await page.evaluate(() => window.uiContractOfferContentRender?.(2, []));
  await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
});

test('another office user cannot consume an unanswered content save in the same tab', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfferUserId =
      sessionStorage.getItem('contract-content-user') ?? '93000000-0000-4000-8000-000000000001';
  });
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await page.evaluate(() => {
    window.uiContractContentStore = { version: 1, attempts: {} };
  });
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  const first = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
  await answerHeldWrite(page, 'answer_lost');
  await expect(save).toBeEnabled();
  const store = await page.evaluate(() => window.uiContractContentStore ?? { version: 0, attempts: {} });
  expect(store.version).toBe(2);

  // B opens the same offer. Its save is refused after the replay lookup.
  await page.evaluate(() =>
    sessionStorage.setItem('contract-content-user', '93000000-0000-4000-8000-000000000002'),
  );
  await openContractFixture(page, 'offers');
  await page.evaluate((ledger) => {
    window.uiContractContentStore = ledger;
    window.uiContractOfferContentRender?.(ledger.version, []);
  }, store);
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  await answerHeldWrite(page, 'offer_changed');
  await expect(save).toBeEnabled();

  // A returns in the same tab and confirms the first write instead of storing another version.
  await page.evaluate(() => sessionStorage.removeItem('contract-content-user'));
  await openContractFixture(page, 'offers');
  await page.evaluate((ledger) => {
    window.uiContractContentStore = ledger;
    window.uiContractOfferContentRender?.(ledger.version, []);
  }, store);
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  await answerHeldWrite(page, null);
  expect(await page.evaluate(() => window.uiContractContentStore)).toEqual(store);
  await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual(first);
});

test('a reloaded content form cannot claim an in-flight save before its original commits', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Wartung');
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  const first = saveOfferContentSchema.parse(
    await page.evaluate(() => window.uiContractWrites.calls[0]?.input),
  );

  // The server still holds the original request; the reload reads its old base version.
  await openContractFixture(page, 'offers');
  await save.click();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  await expect(
    editor.getByText('Die Positionen konnten nicht gespeichert werden. Versuche es erneut.'),
  ).toBeVisible();
  await expect(save).toBeEnabled();

  // The original request commits its Titel, then the page learns that newer version.
  expect(first.sections).toEqual([{ title: 'Wartung', positions: [] }]);
  await page.evaluate((key) => {
    window.uiContractContentStore = { version: 2, attempts: { [key]: 2 } };
    window.uiContractOfferContentRender?.(2, [{ title: 'Wartung', positions: [] }]);
  }, first.attemptKey);
  await expect(editor.getByRole('textbox', { name: 'Titel 1' })).toHaveValue('Wartung');
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
  expect(await page.evaluate(() => window.uiContractContentStore)).toEqual({
    version: 2,
    attempts: { [first.attemptKey]: 2 },
  });
});

async function startRestoredContentPick(page: Page, versions: { base: number; page: number }) {
  const attempt = metadataSchema.parse({
    userId: '93000000-0000-4000-8000-000000000001',
    offerId: '95000000-0000-4000-8000-000000000001',
    attemptKey: '95000000-0000-4000-8000-000000000002',
    expectedContentVersion: versions.base,
  });
  await page.addInitScript(({ key, value }) => sessionStorage.setItem(key, JSON.stringify(value)), {
    key: attemptStorageKey,
    value: attempt,
  });
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await page.evaluate(
    (version) =>
      window.uiContractOfferContentRender?.(version, [
        { title: 'Heizung', positions: [] },
        { title: 'Material', positions: [] },
      ]),
    versions.page,
  );
  await startPick(page, PICKS[1], 1);
  return { attempt, editor, save };
}

test('a replayed content save keeps a pending pick under its original Titel', async ({ page }) => {
  const { attempt, editor, save } = await startRestoredContentPick(page, { base: 2, page: 2 });
  // The unanswered original request reordered the Titel, unlike this reconstructed form.
  await page.evaluate((key) => {
    window.uiContractContentStore = { version: 3, attempts: { [key]: 3 } };
    window.uiContractOfferContentRender?.(3, [
      { title: 'Material', positions: [] },
      { title: 'Heizung', positions: [] },
    ]);
  }, attempt.attemptKey);
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  await answerHeldWrite(page, null);
  await expect(save).not.toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => window.uiContractPickReads.leistung.release?.());
  await expect(editor.getByRole('textbox', { name: 'Bezeichnung', exact: true })).toHaveValue(
    'Monteurstunde',
  );
  await expect(editor.getByRole('textbox', { name: 'Titel 1', exact: true })).toHaveValue('Heizung');
});

for (const failedRead of [false, true]) {
  test(`a replay retires its key while a pending pick ${failedRead ? 'fails' : 'arrives'} after another Save`, async ({
    page,
  }) => {
    const { attempt, editor, save } = await startRestoredContentPick(page, { base: 1, page: 3 });
    await page.evaluate((key) => {
      window.uiContractContentStore = { version: 3, attempts: { [key]: 2 } };
    }, attempt.attemptKey);
    await save.click();
    await expectHeldWrite(page, 'save-offer-content');
    await answerHeldWrite(page, null);
    await save.click();
    await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
    // Another save wins version 4 before this request acquires the offer lock.
    await page.evaluate((fail) => {
      window.uiContractFailPickReads = fail;
      if (window.uiContractContentStore) window.uiContractContentStore.version = 4;
      window.uiContractOfferContentRender?.(4, [
        { title: 'Material', positions: [] },
        { title: 'Heizung', positions: [] },
      ]);
    }, failedRead);
    await answerHeldWrite(page, null);
    await expect(save).not.toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => window.uiContractPickReads.leistung.release?.());
    if (failedRead) {
      await expect(editor.getByText(/„Monteurstunde“ unter Titel/)).toBeVisible();
      await expect(editor.getByRole('textbox', { name: 'Titel 1', exact: true })).toHaveValue('Material');
    } else {
      await expect(editor.getByRole('textbox', { name: 'Bezeichnung', exact: true })).toHaveValue(
        'Monteurstunde',
      );
      await expect(editor.getByRole('textbox', { name: 'Titel 1', exact: true })).toHaveValue('Heizung');
    }
    const second = saveOfferContentSchema.parse(
      await page.evaluate(() => window.uiContractWrites.calls[1]?.input),
    );
    expect(second.expectedContentVersion).toBe(3);
    expect(second.attemptKey).not.toBe(attempt.attemptKey);
  });
}

for (const refusal of [
  null,
  'not_authenticated',
  'no_active_org',
  'not_authorized',
  'offer_not_found',
  'invalid_input',
]) {
  test(`a content save with a lost answer keeps one version across a page reload${refusal ? ` after ${refusal}` : ''}`, async ({
    page,
  }) => {
    await openContractFixture(page, 'offers');
    await page.evaluate(() => {
      window.uiContractContentStore = { version: 1, attempts: {} };
    });
    const editor = page.getByRole('form', { name: 'Titel und Positionen' });
    const save = editor.getByRole('button', { name: 'Speichern', exact: true });
    await save.click();
    await expectHeldWrite(page, 'save-offer-content');
    const first = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
    const metadata = await page.evaluate((key) => sessionStorage.getItem(key), attemptStorageKey);
    expect(metadata).not.toBeNull();
    const attempt = metadataSchema.parse(JSON.parse(metadata ?? 'null'));
    const { userId, ...savedInput } = attempt;
    expect(userId).toBe('93000000-0000-4000-8000-000000000001');
    expect(first).toMatchObject(savedInput);
    expect(first).not.toHaveProperty('userId');
    await answerHeldWrite(page, 'answer_lost');
    await expect(
      editor.getByText('Die Positionen konnten nicht gespeichert werden. Versuche es erneut.'),
    ).toBeVisible();
    if (refusal) {
      await save.click();
      await expectHeldWrite(page, 'save-offer-content', 'save-offer-content');
      await answerHeldWrite(page, refusal);
      await expect(save).toBeEnabled();
    }
    const stored = await page.evaluate(() => window.uiContractContentStore);
    expect(stored?.version).toBe(2);
    if (!stored) throw new Error('The saved content ledger is missing.');

    // Keep the fake server's ledger outside the document being reloaded.
    await page.addInitScript((store) => {
      window.uiContractContentStore = store;
    }, stored);
    await openContractFixture(page, 'offers');
    await save.click();
    await expectHeldWrite(page, 'save-offer-content');
    await answerHeldWrite(page, null);
    await expect.poll(() => page.evaluate(() => window.uiContractContentStore)).toEqual(stored);
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual(first);
    await expect(visibleText(page, 'Positionen gespeichert.', true)).toBeVisible();
    expect(await page.evaluate((key) => sessionStorage.getItem(key), attemptStorageKey)).toBeNull();
  });
}

test('a known content refusal clears its metadata, and editing after a reload starts a new attempt', async ({
  page,
}) => {
  await openContractFixture(page, 'offers');
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  const first = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
  await answerHeldWrite(page, 'answer_lost');
  await expect(save).toBeEnabled();
  await openContractFixture(page, 'offers');
  await editor.getByRole('button', { name: 'Titel hinzufügen', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Titel 1' }).fill('Wartung');
  await save.click();
  await expectHeldWrite(page, 'save-offer-content');
  const changed = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
  expect(changed).not.toMatchObject({ attemptKey: saveOfferContentSchema.parse(first).attemptKey });
  expect(changed).toMatchObject({ sections: [{ title: 'Wartung', positions: [] }] });
  await answerHeldWrite(page, 'offer_changed');
  await expect(editor.getByText(/Jemand hat die Positionen gerade geändert/)).toBeVisible();
  expect(await page.evaluate((key) => sessionStorage.getItem(key), attemptStorageKey)).toBeNull();
});

test('an unavailable attempt store prevents a content write and leaves retry enabled', async ({ page }) => {
  await openContractFixture(page, 'offers');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('Storage unavailable');
    };
  });
  const editor = page.getByRole('form', { name: 'Titel und Positionen' });
  const save = editor.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(
    editor.getByText('Die Positionen konnten nicht gespeichert werden. Versuche es erneut.'),
  ).toBeVisible();
  await expect(save).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});
