import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { showAppFonts } from '../audit/support/app-fonts';
import { appFonts } from './app-fonts';
import { confirmed, textInDom, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// Archiving a contact or a work site from its dialog moves the row in the
// first frame and marks only that row. A refusal restores it with the reason; an acceptance
// keeps it archived once the refreshed route props arrive.
test.beforeEach(async ({ page }) => {
  // Runs in real time; the refresh-timeout contract moves it forward.
  await page.clock.install();
  await openContractFixture(page, 'client-relations', { stylesheet: true });
});

async function openRoles(page: Page): Promise<Locator> {
  await page.getByRole('main').getByRole('button', { name: 'Rollen verwalten', exact: true }).click();
  return page.getByRole('dialog', { name: 'Rollen am Einsatzort' });
}

/** Archives the one active row from its edit dialog. The row leaves and only its own controls wait. */
async function archive(page: Page, entity: 'Ansprechpartner' | 'Einsatzort'): Promise<void> {
  const edit = page.getByRole('main').getByRole('button', { name: `${entity} bearbeiten`, exact: true });
  await edit.click();
  const dialog = page.getByRole('dialog', { name: `${entity} bearbeiten` });
  await dialog.getByRole('button', { name: 'Archivieren', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(edit).toHaveCount(0);
}

test('a refused contact archive returns the contact with the reason', async ({ page }) => {
  const main = page.getByRole('main');
  const archived = main.getByRole('button', { name: 'Archiviert (1)', exact: true });
  await archive(page, 'Ansprechpartner');
  // The closed line says that the archive is still being saved.
  await expect(main.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(1);
  await archived.click();
  await expect(
    main.getByRole('button', { name: 'Ansprechpartner wiederherstellen', exact: true }),
  ).toBeDisabled();
  await expectHeldWrite(page, 'update-client-contact');
  await expect(main.getByRole('button', { name: 'Einsatzort bearbeiten', exact: true })).toBeEnabled();
  await expect(main.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, 'not_authorized');
  await expect(main.getByRole('button', { name: 'Ansprechpartner bearbeiten', exact: true })).toBeEnabled();
  await expect(archived).toHaveCount(0);
  // The reason stands with the contacts, not with the sites.
  await expect(main.getByRole('region', { name: 'Ansprechpartner' }).getByRole('alert')).toHaveText(
    'Du hast keine Berechtigung für diese Aktion.',
  );
  await expect(main.getByRole('alert')).toHaveCount(1);
  expect(await page.evaluate(() => window.uiContractClientRelations.contacts[0]?.isActive)).toBe(true);
});

test('the work of a customer filters by its state, and no filter asks for the customer again', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const work = page
    .getByRole('group', { name: 'Geladene Arbeit' })
    .getByRole('region', { name: 'Aufträge & Projekte' });
  const unfinished = work.getByRole('link');
  await expect(unfinished).toHaveText([/Pumpe tauschen/, /Badsanierung/, /Ventil dichten/]);
  const pump = unfinished.filter({ hasText: 'Pumpe tauschen' });
  await expect(pump).toContainText('Nächster Einsatz');
  await expect(pump).toContainText('Do., 10.12.');
  await expect(pump).toContainText('07:30–15:15');
  await expect(pump).not.toContainText('01.12.2026');
  await expect(unfinished.getByRole('button')).toHaveCount(0);
  await work.getByRole('listitem').filter({ hasText: 'Pumpe tauschen' }).getByRole('button').click();
  await expect(page.getByRole('menuitem', { name: 'Bearbeiten' })).toBeVisible();
  await page.keyboard.press('Escape');

  await work.getByRole('button', { name: /Sortieren: Datum/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Kunde', exact: true })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Datum' }).click();
  await expect(unfinished).toHaveText([/Ventil dichten/, /Badsanierung/, /Pumpe tauschen/]);
  await work.getByRole('button', { name: /Sortieren: Datum/ }).click();
  await page.getByRole('menuitem', { name: 'Titel / Beschreibung' }).click();
  await expect(unfinished).toHaveText([/Badsanierung/, /Pumpe tauschen/, /Ventil dichten/]);
  await work.getByRole('button', { name: /1 Auftrag im Projekt/ }).click();
  await expect(work.getByRole('link', { name: /Wanne setzen/ })).toContainText('—');

  await work.getByRole('tab', { name: 'In Ausführung 1' }).click();
  await expect(unfinished).toHaveText([/Ventil dichten/]);
  await work.getByRole('tab', { name: 'Unterbrochen 0' }).click();
  await expect(unfinished).toHaveCount(0);
  await work.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(work.getByRole('tab', { name: 'Alle 3' })).toHaveAttribute('aria-selected', 'true');
  await expect(unfinished).toHaveCount(3);

  await work.getByRole('button', { name: 'Filter', exact: true }).click();
  const filter = work.getByRole('region', { name: 'Filter' });
  await expect(filter.getByRole('combobox', { name: 'Mitarbeiter' })).toBeVisible();
  await expect(filter.getByRole('combobox', { name: 'Kunde' })).toHaveCount(0);

  await work.getByRole('button', { name: 'Erstellen', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test("the customer's work keeps its heading, tabs, tools and first row in place", async ({ page }) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true, extraCss: appFonts() });
  await showAppFonts(page);
  const regions = page.getByRole('region', { name: 'Aufträge & Projekte' });
  await expect(regions).toHaveCount(2);
  const conditions = page
    .getByRole('group', { name: 'Kunde lädt' })
    .getByRole('region', { name: 'Konditionen', exact: true });
  await expect(conditions.locator('[data-pattern-region="heading"]')).toContainText('Ändern');
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const [loading, ready] = await regions.evaluateAll((all) =>
      all.map((region) => {
        const record = region.closest('[data-page-body]');
        if (!record) throw new Error('Missing customer record');
        const start = record.getBoundingClientRect().top - record.scrollTop;
        return [
          '[data-pattern-region="heading"]',
          '[data-pattern-region="strip"]',
          '[data-slot="input"], [data-pattern="page-tabs"] + div [data-slot="skeleton"]',
          '[data-slot="list-row"]',
        ].map((selector) => {
          const part = region.querySelector(selector);
          if (!part) throw new Error(selector);
          return part.getBoundingClientRect().top - start;
        });
      }),
    );
    if (!loading || !ready) throw new Error('Missing customer work section');
    for (const [index, top] of ready.entries())
      expect(Math.abs(top - (loading[index] ?? NaN)), `${width} px`).toBeLessThanOrEqual(8);
  }
});

test('a failed customer work refresh keeps the list, the filter and an open creation dialog', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const work = page
    .getByRole('group', { name: 'Geladene Arbeit' })
    .getByRole('region', { name: 'Aufträge & Projekte' });
  await work.getByRole('tab', { name: 'In Ausführung 1' }).click();
  const toggle = page.getByRole('button', { name: 'Arbeitsdaten umschalten' });
  await toggle.click();
  const stale = page.getByRole('main', { includeHidden: true }).locator('[data-slot="stale-content"]');
  await expect(stale).toHaveAttribute('inert', '');
  await expect(stale).toContainText('Ventil dichten');
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
  await toggle.click();
  await expect(work.getByRole('link')).toHaveText([/Ventil dichten/]);
  await work.getByRole('button', { name: 'Erstellen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page
    .getByRole('button', { name: 'Arbeitsdaten umschalten', includeHidden: true })
    .dispatchEvent('click');
  await expect(stale).toHaveAttribute('inert', '');
  await expect(dialog).toBeVisible();
});

test('an accepted site archive stays archived after the route refresh', async ({ page }) => {
  const main = page.getByRole('main');
  const restore = main.getByRole('button', { name: 'Einsatzort wiederherstellen', exact: true });
  await archive(page, 'Einsatzort');
  await main.getByRole('button', { name: 'Archiviert (1)', exact: true }).click();
  await expect(restore).toBeDisabled();
  await expectHeldWrite(page, 'update-client-site');
  await expect(main.getByRole('button', { name: 'Ansprechpartner bearbeiten', exact: true })).toBeEnabled();

  await answerHeldWrite(page, null);
  await expect(restore).toBeEnabled();
  await expect(main.getByRole('button', { name: 'Einsatzort bearbeiten', exact: true })).toHaveCount(0);
  await expect(main.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
});

for (const [entity, write] of [
  ['Ansprechpartner', 'update-client-contact'],
  ['Einsatzort', 'update-client-site'],
] as const) {
  test(`an open ${entity} that leaves the list saves itself and never a second one`, async ({ page }) => {
    await page
      .getByRole('main')
      .getByRole('button', { name: `${entity} bearbeiten`, exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: `${entity} bearbeiten` });
    if (entity === 'Ansprechpartner') await dialog.getByLabel('E-Mail', { exact: true }).fill('');
    else await dialog.getByLabel('Notizen', { exact: true }).fill('Hund im Hof');
    await page.evaluate(() => {
      window.uiContractClientRelations = { contacts: [], sites: [] };
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expectHeldWrite(page, write);
    // The server no longer knows it: the entered values return with the reason.
    await answerHeldWrite(page, entity === 'Ansprechpartner' ? 'contact_not_found' : 'site_not_found');
    await expect(dialog.getByRole('alert')).toBeVisible();
  });
}

const CHANGED_MEANWHILE =
  'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu und trag deine Änderung noch einmal ein.';

test('an Einsatzort edit sends its own change with the opened values and keeps a new door code', async ({
  page,
}) => {
  // An open dialog hides the page from a role query.
  const main = page.getByRole('main', { includeHidden: true });
  await main.getByRole('button', { name: 'Einsatzort bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Einsatzort bearbeiten' });
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  const city = dialog.getByLabel('Ort', { exact: true });
  await city.fill('Potsdam');
  await page.evaluate(() => {
    const { sites } = window.uiContractClientRelations;
    window.uiContractClientRelations.sites = sites.map((site) => ({
      ...site,
      city: 'Bernau',
      accessNotes: 'Türcode 2222',
    }));
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(main.getByText('Türcode 2222', { exact: false })).toHaveCount(1);
  const sent = {
    siteId: 'contract-site',
    input: {
      street: 'Lindenstraße 4',
      postalCode: '10115',
      city: 'Potsdam',
      expected: { street: 'Lindenstraße 4', postalCode: '10115', city: 'Berlin' },
    },
  };
  await save.click();
  await expectHeldWrite(page, 'update-client-site');
  await expect(main.getByText('Türcode 2222', { exact: false })).toHaveCount(1);
  await answerHeldWrite(page, 'site_changed');
  await expect(dialog.getByRole('alert')).toHaveText(CHANGED_MEANWHILE);
  await expect(city).toHaveValue('Potsdam');

  // Pressing again compares with the same opened values, never with the colleague's.
  await save.click();
  await expectHeldWrite(page, 'update-client-site', 'update-client-site');
  expect(await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input))).toEqual([
    sent,
    sent,
  ]);
});

test('an Ansprechpartner edit sends only its own change and leaves the main contact alone', async ({
  page,
}) => {
  await page.evaluate(() => {
    const { contacts } = window.uiContractClientRelations;
    window.uiContractClientRelations.contacts = contacts.map((contact) => ({
      ...contact,
      email: null,
      phone: '030/123456',
    }));
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  const edit = page
    .getByRole('main')
    .getByRole('button', { name: 'Ansprechpartner bearbeiten', exact: true });
  await edit.click();
  const dialog = page.getByRole('dialog', { name: 'Ansprechpartner bearbeiten' });
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  const phone = dialog.getByLabel('Telefon', { exact: true });
  const notes = dialog.getByLabel('Notizen', { exact: true });

  // Leaving the phone field only rewrites its spacing. Nothing changed: the form closes and sends nothing.
  await phone.focus();
  await notes.focus();
  await expect(phone).toHaveValue('030 123456');
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await edit.click();
  await notes.fill('Klingel defekt');
  await page.evaluate(() => {
    const [contact] = window.uiContractClientRelations.contacts;
    if (!contact) throw new Error('Missing contract contact');
    window.uiContractClientRelations.contacts = [
      { ...contact, isPrimary: false },
      { ...contact, id: 'other-contact', name: 'Jan Vogt', isPrimary: true },
    ];
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await save.click();
  await expectHeldWrite(page, 'update-client-contact');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    contactId: 'contract-contact',
    input: { notes: 'Klingel defekt', expected: { notes: null } },
  });
  await answerHeldWrite(page, 'contact_changed');
  await expect(dialog.getByRole('alert')).toHaveText(CHANGED_MEANWHILE);
  await expect(notes).toHaveValue('Klingel defekt');
});

/** The next route read of the contacts and sites fails, or succeeds again. */
async function refreshRelations(page: Page, fails: boolean): Promise<void> {
  await page.evaluate((readFails) => {
    window.uiContractClientRelationsReadFails = readFails;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, fails);
}

const STALE_RELATIONS =
  'Ansprechpartner und Einsatzorte konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell.';

for (const [entity, title, write, code, reason] of [
  [
    'Ansprechpartner',
    'Ansprechpartner',
    'update-client-contact',
    'contact_not_found',
    'Der Ansprechpartner wurde nicht gefunden.',
  ],
  [
    'Einsatzort',
    'Einsatzorte',
    'update-client-site',
    'site_not_found',
    'Der Einsatzort wurde nicht gefunden.',
  ],
] as const) {
  for (const failsFirst of [true, false]) {
    const order = failsFirst ? 'pressed after' : 'pressed before';
    test(`a refused ${entity} archive ${order} a failed refresh shows its reason`, async ({ page }) => {
      const main = page.getByRole('main');
      const section = main.getByRole('region', { name: title, exact: true });
      const notice = main.getByText(STALE_RELATIONS, { exact: true });
      const edit = section.locator(`button[aria-label="${entity} bearbeiten"]`);
      await edit.click();
      const dialog = page.getByRole('dialog', { name: `${entity} bearbeiten` });
      if (failsFirst) await refreshRelations(page, true);
      await dialog.getByRole('button', { name: 'Archivieren', exact: true }).click();
      await expectHeldWrite(page, write);
      if (!failsFirst) await refreshRelations(page, true);
      // One read, one notice for both groups, and the archived row is still on its way.
      await expect(notice).toHaveCount(1);
      await expect(edit).toHaveCount(0);

      await answerHeldWrite(page, code);
      // The row is back in place, and the reason stands beside the inert rows, where it is announced.
      await expect(edit).toBeVisible();
      const refusal = section.getByRole('alert');
      await expect(refusal).toHaveText(reason);
      expect(await refusal.evaluate((element) => element.closest('[inert]'))).toBeNull();

      await page.evaluate(() => {
        window.uiContractClientRelationsReadFails = false;
      });
      await main.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
      await expect(notice).toHaveCount(0);
      await expect(edit).toBeEnabled();
      await expect(refusal).toHaveText(reason);
    });
  }

  test(`an open ${entity} editor keeps the typed text through a failed refresh and the next read`, async ({
    page,
  }) => {
    // An open dialog hides the page from a role query.
    const main = page.getByRole('main', { includeHidden: true });
    await main.getByRole('button', { name: `${entity} bearbeiten`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: `${entity} bearbeiten` });
    const notes = dialog.getByLabel('Notizen', { exact: true });
    if (entity === 'Ansprechpartner') await dialog.getByLabel('E-Mail', { exact: true }).fill('');
    await notes.fill('Klingel defekt, bitte anrufen');
    await refreshRelations(page, true);
    await expect(main.getByText(STALE_RELATIONS, { exact: true })).toHaveCount(1);
    await expect(notes).toHaveValue('Klingel defekt, bitte anrufen');
    await expect(
      main.getByRole('button', { name: `${entity} hinzufügen`, exact: true, includeHidden: true }),
    ).toBeDisabled();

    // The open dialog covers the retry, so the next read arrives as a colleague's change does.
    await refreshRelations(page, false);
    await expect(main.getByText(STALE_RELATIONS, { exact: true })).toHaveCount(0);
    await expect(notes).toHaveValue('Klingel defekt, bitte anrufen');
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expectHeldWrite(page, write);
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      input: { notes: 'Klingel defekt, bitte anrufen' },
    });
  });
}

test('a contact email that is not one address marks the field, focuses it and sends nothing', async ({
  page,
}) => {
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Ansprechpartner bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const email = dialog.getByLabel('E-Mail', { exact: true });
  const fieldError = dialog.getByText('Bitte gib eine gültige E-Mail-Adresse ein oder lass das Feld leer.');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await expect(email).toHaveValue('petra.pohl(at)example.de');

  await save.click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(fieldError).toBeVisible();
  await expect(save).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  // A blank email is allowed: clearing the field clears the error and saves.
  await email.fill('');
  await expect(fieldError).toHaveCount(0);
  await save.click();
  await expectHeldWrite(page, 'update-client-contact');
});

test('a contact without a site can take one that is not the main site', async ({ page }) => {
  await page.evaluate(() => {
    const { sites } = window.uiContractClientRelations;
    const original = sites[0];
    if (!original) throw new Error('Missing contract site');
    sites.push({ ...original, id: 'other-site', name: 'Hinterhaus', isPrimary: false });
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await page.getByRole('main').getByRole('button', { name: 'Ansprechpartner bearbeiten' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('E-Mail', { exact: true }).fill('');
  await dialog.getByRole('combobox', { name: 'Einsatzort', exact: true }).click();
  await page.getByRole('option', { name: /Hinterhaus/ }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'update-client-contact');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    input: { siteId: 'other-site', siteRole: 'mieter' },
  });

  await answerHeldWrite(page, 'site_not_found');
  const error = dialog.getByText('Der Einsatzort wurde nicht gefunden.');
  await expect(error).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Petra Müller');
  await expect(error).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Einsatzort', exact: true }).click();
  await page.getByRole('option', { name: /Heizungskeller/ }).click();
  await expect(error).toHaveCount(0);
});

test('a contact whose site is gone can be saved without one', async ({ page }) => {
  await page.evaluate(() => {
    const relations = window.uiContractClientRelations;
    relations.contacts = relations.contacts.map((contact) => ({
      ...contact,
      siteId: 'contract-site',
      siteRole: 'mieter',
    }));
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await page.getByRole('main').getByRole('button', { name: 'Ansprechpartner bearbeiten' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('E-Mail', { exact: true }).fill('');
  const site = dialog.getByRole('combobox', { name: 'Einsatzort', exact: true });
  const role = dialog.getByText('Rolle am Einsatzort', { exact: true });
  const error = dialog.getByText('Der Einsatzort wurde nicht gefunden.');
  await expect(role).toBeVisible();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'update-client-contact');
  await answerHeldWrite(page, 'site_not_found');
  await expect(error).toBeVisible();
  await site.click();
  await page.getByRole('option', { name: 'Keiner' }).click();
  await expect(error).toHaveCount(0);
  await expect(role).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'update-client-contact', 'update-client-contact');
  expect(await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input)).toMatchObject({
    input: { siteId: null, siteRole: null },
  });
});

test('a taken site number stays marked until the number changes', async ({ page }) => {
  const opener = page.getByRole('main').getByRole('button', { name: 'Einsatzort bearbeiten' });
  await opener.click();
  const dialog = page.getByRole('dialog');
  const number = dialog.getByLabel('Objektnummer im Altsystem');
  await number.fill('HV-12');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'update-client-site');
  await answerHeldWrite(page, 'source_number_taken');
  await expect(number).toBeFocused();
  await expect(number).toHaveAccessibleDescription(/Diese Objektnummer hat schon ein anderer Einsatzort/);
  await dialog.getByLabel('Bezeichnung').fill('Hinterhaus');
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  await number.fill('HV-13');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await discardDialogEdits(page);
  await expect(opener).toBeFocused();
});

test('the role editor focuses its first field and returns to the chosen role on cancel', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const dialog = await openRoles(page);
  const change = dialog
    .getByRole('region', { name: 'Hausverwaltung' })
    .getByRole('button', { name: 'Wechseln' });
  await change.click();
  const holder = dialog.getByRole('combobox', { name: 'Kunde', exact: true });
  await expect(holder).toBeFocused();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(holder).toBeFocused();
  await expect(holder).toHaveAttribute('aria-invalid', 'true');
  const footer = dialog.locator('[data-slot="dialog-footer"]');
  const cancel = footer.getByRole('button', { name: 'Abbrechen' });
  await expect(footer.getByRole('button', { name: 'Speichern' })).toBeVisible();
  await cancel.click();
  await expect(change).toBeFocused();
  await footer.getByRole('button', { name: 'Schließen' }).click();
  await expect(dialog).toHaveCount(0);
});

test('a refused holder still gets focus when the required change date is cleared', async ({ page }) => {
  const dialog = await openRoles(page);
  await dialog
    .getByRole('region', { name: 'Hausverwaltung' })
    .getByRole('button', { name: 'Wechseln' })
    .click();
  const holder = dialog.getByRole('combobox', { name: 'Kunde', exact: true });
  await holder.click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [{ value: 'contract-manager', label: 'Hausverwaltung Lindenhof GmbH' }]),
  );
  await page.getByRole('option', { name: 'Hausverwaltung Lindenhof GmbH' }).click();
  const save = dialog.getByRole('button', { name: 'Speichern' });
  await save.click();
  await expectHeldWrite(page, 'assign-client-site-role');
  await answerHeldWrite(page, 'holder_unchanged');
  const refusal = dialog.getByText('Dieser Kunde hat die Rolle bereits.');
  await expect(refusal).toBeVisible();
  await dialog.getByRole('button', { name: 'Kalender öffnen' }).click();
  await page.getByRole('gridcell', { selected: true }).getByRole('button').click();
  await save.click();
  await expect(dialog.getByText('Bitte gib ein Datum an.')).toBeVisible();
  await expect(refusal).toBeVisible();
  await expect(holder).toBeFocused();
});

test('the role dialog stays open while a role ends and shows the refusal in place', async ({ page }) => {
  const dialog = await openRoles(page);
  const closeButton = dialog.getByRole('button', { name: 'Schließen', exact: true });
  await dialog
    .getByRole('region', { name: 'Hausverwaltung' })
    .getByRole('button', { name: 'Beenden', exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'end-client-site-role');

  // Neither Escape nor „Schließen“ drops the running save.
  await expect(dialog).toHaveAttribute('data-pending', 'true');
  await expect(closeButton).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();

  await answerHeldWrite(page, 'role_ends_before_start');
  await expect(dialog).not.toHaveAttribute('data-pending');
  await expect(dialog.getByText('Das Ende darf nicht vor dem Beginn liegen.')).toBeVisible();
  await expect(closeButton).toBeEnabled();
  const date = dialog.getByRole('group', { name: 'Letzter Tag' });
  await expect(date).toBeFocused();
  await date.press('ArrowUp');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('after a scheduled owner handover each action changes the role it sits on', async ({ page }) => {
  const dialog = await openRoles(page);
  const owners = dialog.getByRole('region', { name: 'Eigentümer' });
  const current = owners.getByRole('listitem').filter({ hasText: 'Erika Musterfrau' });
  const coming = owners.getByRole('listitem').filter({ hasText: 'Max Mustermann' });
  // The current owner already ends; only the coming owner, who has no end, can change or end.
  await expect(current.getByRole('button')).toHaveCount(0);
  await expect(owners.getByRole('button', { name: 'Eintragen', exact: true })).toHaveCount(0);
  await coming.getByRole('button', { name: 'Beenden', exact: true }).click();
  await expect(dialog.getByText('Eigentümer Max Mustermann beenden', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'end-client-site-role');
  // A role that has not begun ends no earlier than its first day.
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    roleId: 'contract-owner-next',
    endsOn: '2099-01-01',
  });
  await answerHeldWrite(page, 'not_authorized');
});

test('a work site shows a role that only begins later with its first day', async ({ page }) => {
  const summary = page.getByRole('main').getByText('Rechnungsempfänger:', { exact: false });
  await expect(summary).toHaveText('Rechnungsempfänger: Hausverwaltung Lindenhof GmbH ab 01.01.2099');
});

test('a confirmed role end returns focus to the next action and announces the save', async ({ page }) => {
  const dialog = await openRoles(page);
  const managers = dialog.getByRole('region', { name: 'Hausverwaltung' });
  await managers.getByRole('button', { name: 'Beenden' }).click();
  await expect(dialog.getByRole('group', { name: 'Letzter Tag' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'end-client-site-role');
  const saved = textInDom(page, 'Rolle gespeichert.');
  await expect(saved).toHaveCount(0);
  await page.evaluate(() => {
    window.uiContractClientSiteRoles = (window.uiContractClientSiteRoles ?? []).map((role) =>
      role.role === 'hausverwaltung' ? { ...role, endsOn: '2021-01-01' } : role,
    );
  });
  await answerHeldWrite(page, null);
  await expect(managers.getByRole('button', { name: 'Eintragen' })).toBeFocused();
  await expect(saved).toHaveCount(1);
});

test('a saved role whose refresh does not arrive keeps the warning and the open edit', async ({ page }) => {
  const dialog = await openRoles(page);
  await dialog
    .getByRole('region', { name: 'Hausverwaltung' })
    .getByRole('button', { name: 'Beenden', exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'end-client-site-role');
  // Accepted, but the next read returns the same roles: the list never changes.
  await answerHeldWrite(page, null);
  await page.clock.runFor(15_001);
  await expect(
    textInDom(
      page,
      'Die Änderung wurde gespeichert, die Ansicht aber noch nicht aktualisiert. Bitte aktualisiere die Seite.',
    ),
  ).toHaveCount(1);
  await expect(textInDom(page, 'Rolle gespeichert.')).toHaveCount(0);
  await expect(
    dialog.getByText('Hausverwaltung Hausverwaltung Lindenhof GmbH beenden', { exact: true }),
  ).toBeVisible();
});

test('roles that could not be read show the failure with a retry and offer no entry', async ({ page }) => {
  const dialog = await openRoles(page);
  await dialog
    .getByRole('region', { name: 'Hausverwaltung' })
    .getByRole('button', { name: 'Beenden', exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'end-client-site-role');
  await page.evaluate(() => {
    window.uiContractClientSiteRoles = null;
  });
  await answerHeldWrite(page, null);
  await expect(dialog.getByText('Die Rollen konnten nicht geladen werden')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Erneut versuchen' })).toBeFocused();
  for (const name of ['Eintragen', 'Wechseln', 'Beenden', 'Speichern'])
    await expect(dialog.getByRole('button', { name, exact: true })).toHaveCount(0);

  // The retry reads the route again; a read that answers brings the roles back.
  await page.evaluate(() => {
    window.uiContractClientSiteRoles = [
      {
        id: 'contract-role',
        siteId: 'contract-site',
        siteName: 'Heizungskeller Nordflügel',
        siteAddress: 'Lindenstraße 4, 10115 Berlin',
        siteSourceNumber: null,
        siteIsActive: true,
        siteClientId: 'contract-client',
        siteClientName: 'WEG Lindenstraße 4',
        holderClientId: 'contract-manager',
        holderName: 'Hausverwaltung Lindenhof GmbH',
        holderArchived: false,
        role: 'hausverwaltung',
        startsOn: '2020-01-01',
        endsOn: null,
      },
    ];
  });
  await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(dialog.getByText('Die Rollen konnten nicht geladen werden')).toHaveCount(0);
  await expect(dialog.getByRole('region', { name: 'Hausverwaltung' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Beenden' })).toBeFocused();
});

async function lastAttempt(page: Page): Promise<string> {
  const input = await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input);
  if (!input || typeof input !== 'object' || !('attemptKey' in input) || typeof input.attemptKey !== 'string')
    throw new Error('The create did not send its attempt key');
  return input.attemptKey;
}

for (const [entity, field, write] of [
  ['Ansprechpartner', 'Name', 'create-client-contact'],
  ['Einsatzort', 'Bezeichnung', 'create-client-site'],
] as const) {
  async function createRow(page: Page) {
    const main = page.getByRole('main', { includeHidden: true });
    const row = main.getByRole('listitem', { includeHidden: true }).filter({ hasText: 'Delta' });
    const edit = row.getByRole('button', { name: `${entity} bearbeiten` });
    await main.getByRole('button', { name: `${entity} hinzufügen` }).click();
    const dialog = page.getByRole('dialog');
    const name = dialog.getByRole('textbox', { name: field, exact: true });
    const save = dialog.getByRole('button', { name: 'Speichern' });
    await name.fill('Delta');
    await save.click();
    await expectHeldWrite(page, write);
    await expect(edit).toBeDisabled();
    return { row, edit, name, save, dialog };
  }

  test(`a lost ${entity} answer and an unchanged retry leave one saved row`, async ({ page }) => {
    const { row, edit, name, save } = await createRow(page);
    await answerHeldWrite(page, 'transport');
    await expect(name).toHaveValue('Delta');
    await save.click();
    await expectHeldWrite(page, write, write);
    await answerHeldWrite(page, null);
    await expect(confirmed(row)).toHaveCount(1);
    await expect(edit).toBeEnabled();
    const key = await lastAttempt(page);
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      attemptKey: key,
    });
  });

  test(`a listed ${entity} closes the unchanged draft without another request`, async ({ page }) => {
    const { row, edit, save, dialog } = await createRow(page);
    await answerHeldWrite(page, 'transport');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
    await expect(row).toHaveCount(1);
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toHaveCount(1);
    await expect(edit).toBeEnabled();
    expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ kind }) => kind))).toEqual([write]);
  });

  test(`a changed ${entity} draft gets another key`, async ({ page }) => {
    const { name, save } = await createRow(page);
    const key = await lastAttempt(page);
    await answerHeldWrite(page, 'transport');
    await name.fill('Echo');
    await save.click();
    await expectHeldWrite(page, write, write);
    expect(await lastAttempt(page)).not.toBe(key);
    await answerHeldWrite(page, null);
  });

  test(`a late ${entity} failure waits behind a newer draft and keeps its own retry`, async ({ page }) => {
    const { name, save, dialog } = await createRow(page);
    const key = await lastAttempt(page);
    const main = page.getByRole('main', { includeHidden: true });
    await main.getByRole('button', { name: `${entity} hinzufügen` }).click();
    await name.fill('Echo');
    await answerHeldWrite(page, 'transport');
    await expect(main.getByText('Delta', { exact: true })).toHaveCount(0);
    await expect(name).toHaveValue('Echo');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(name).toHaveValue('Delta');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await save.click();
    await expectHeldWrite(page, write, write);
    expect(await lastAttempt(page)).toBe(key);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
  });

  test(`two ${entity} creates that lose their answers each keep their own retry`, async ({ page }) => {
    const { name, save, dialog } = await createRow(page);
    const key = await lastAttempt(page);
    const delta = await page.evaluateHandle(() => window.uiContractWrites.answer);
    const main = page.getByRole('main', { includeHidden: true });
    await main.getByRole('button', { name: `${entity} hinzufügen` }).click();
    await name.fill('Echo');
    await save.click();
    await expectHeldWrite(page, write, write);
    const echo = await page.evaluateHandle(() => window.uiContractWrites.answer);
    await delta.evaluate((answer) => answer?.('transport'));
    await expect(name).toHaveValue('Delta');
    await echo.evaluate((answer) => answer?.('transport'));
    await expect(main.getByText('Echo', { exact: true })).toHaveCount(0);
    await expect(name).toHaveValue('Delta');
    await save.click();
    await expectHeldWrite(page, write, write, write);
    expect(await lastAttempt(page)).toBe(key);
    await expect(name).toHaveValue('Echo');
    await expect(dialog.getByRole('alert')).toBeVisible();
    // The next read lists the row that Echo saved. Its kept key recognizes it, so no second one is sent.
    await answerHeldWrite(page, null);
    await expect(main.getByText('Echo', { exact: true })).toHaveCount(1);
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(main.getByText('Echo', { exact: true })).toHaveCount(1);
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(3);
  });

  test(`a listed ${entity} stays open for its edit when the answer to its retry is lost`, async ({
    page,
  }) => {
    const { row, edit, name, save, dialog } = await createRow(page);
    await answerHeldWrite(page, 'transport');
    await save.click();
    await expectHeldWrite(page, write, write);
    await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
    await expect(edit).toBeEnabled();
    await expect(row).toHaveCount(1);
    await edit.click();
    await name.fill('Echo');
    await answerHeldWrite(page, 'transport');
    await expect(visibleText(page, `${entity} gespeichert.`)).toBeVisible();
    await expect(name).toHaveValue('Echo');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await save.click();
    await expectHeldWrite(page, write, write, write.replace('create', 'update'));
    await answerHeldWrite(page, null);
    await expect(confirmed(page.getByRole('main').getByText('Echo', { exact: true }))).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  test(`a saved ${entity} accepts an edit before the next list read`, async ({ page }) => {
    const { row, edit, name, save } = await createRow(page);
    await page.evaluate(() =>
      window.addEventListener('ui-contract:route-refresh', (event) => event.stopImmediatePropagation(), {
        capture: true,
        once: true,
      }),
    );
    await answerHeldWrite(page, null);
    await edit.click();
    await name.fill('Echo');
    await save.click();
    await expectHeldWrite(page, write, write.replace('create', 'update'));
    await expect(row).toHaveCount(0);
    const edited = page.getByRole('listitem').filter({ hasText: 'Echo' });
    await expect(edited).toHaveCount(1);
    await expect(edited.getByRole('button', { name: `${entity} bearbeiten` })).toBeDisabled();
    await answerHeldWrite(page, null);
    await expect(confirmed(edited)).toHaveCount(1);
    await expect(edited.getByRole('button', { name: `${entity} bearbeiten` })).toBeEnabled();
  });
}

test('the job form keeps the site attempt across a lost reply and reopening the dialog', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 950 });
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
    window.officeListContract = true;
    window.workerListContract = true;
    window.projectListContract = true;
  });
  await openContractFixture(page, 'job-list-filters', {
    stylesheet: true,
    heading: 'Aktuelle Aufträge und Projekte',
  });
  await page
    .getByRole('row')
    .filter({ hasText: 'Heizkörper entlüften' })
    .getByRole('button', { name: 'Aktionen öffnen' })
    .click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const open = page
    .getByRole('dialog', { name: 'Auftrag bearbeiten' })
    .getByRole('button', { name: 'Einsatzort anlegen' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Einsatzort anlegen' });
  const city = dialog.getByRole('textbox', { name: 'Ort', exact: true });
  const save = dialog.getByRole('button', { name: 'Einsatzort anlegen' });
  await city.fill('Berlin');
  await save.click();
  await expectHeldWrite(page, 'create-client-site');
  const key = await lastAttempt(page);
  await answerHeldWrite(page, 'transport');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await open.click();
  await expect(city).toHaveValue('Berlin');
  await save.click();
  await expectHeldWrite(page, 'create-client-site', 'create-client-site');
  expect(await lastAttempt(page)).toBe(key);
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});
