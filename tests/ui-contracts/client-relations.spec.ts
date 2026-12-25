import { expect, test, type Locator, type Page } from '@playwright/test';
import { textInDom } from '../golden/support/steps/shared';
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

test('the work rows filter by state, take their order from the filter and keep the menu beside the link', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const work = page.getByRole('region', { name: 'Aufträge & Projekte' });
  const unfinished = work.getByRole('link');
  // What comes next stands first. Pumpe tauschen is planned first, but its visit comes last.
  await expect(unfinished).toHaveText([/Ventil dichten/, /Badsanierung/, /Pumpe tauschen/]);
  await expect(unfinished.filter({ hasText: 'Pumpe tauschen' })).toContainText(
    'Nächster Einsatz Do., 10.12.',
  );

  // The step inside the link would open the job; beside it, it opens the row's own menu.
  await expect(unfinished.getByRole('button')).toHaveCount(0);
  await work.getByRole('listitem').filter({ hasText: 'Pumpe tauschen' }).getByRole('button').click();
  await expect(page.getByRole('menuitem', { name: 'Bearbeiten' })).toBeVisible();
  await page.keyboard.press('Escape');

  await work.getByRole('button', { name: 'Filter', exact: true }).click();
  const order = work.getByRole('region', { name: 'Filter' });
  // The page is one customer's: its filter does not ask for the customer again.
  await expect(order.getByRole('combobox', { name: 'Kunde' })).toHaveCount(0);
  await order.getByRole('combobox', { name: 'Reihenfolge' }).click();
  await page.getByRole('option', { name: 'Absteigend' }).click();
  await expect(unfinished).toHaveText([/Pumpe tauschen/, /Badsanierung/, /Ventil dichten/]);
  await order.getByRole('combobox', { name: 'Sortieren nach' }).click();
  // The page leaves the customer out of its rows, so it is no order either.
  await expect(page.getByRole('option', { name: 'Kunde', exact: true })).toHaveCount(0);
  await page.getByRole('option', { name: 'Titel / Beschreibung' }).click();
  await expect(unfinished).toHaveText([/Ventil dichten/, /Pumpe tauschen/, /Badsanierung/]);

  await work.getByRole('button', { name: '1 Auftrag im Projekt, 0 erledigt' }).click();
  await expect(work.getByRole('link', { name: /Wanne setzen/ })).toBeVisible();

  await work.getByRole('tab', { name: 'In Ausführung 1' }).click();
  await expect(unfinished).toHaveText([/Ventil dichten/]);
  await work.getByRole('tab', { name: 'Unterbrochen 0' }).click();
  await expect(unfinished).toHaveCount(0);
  await work.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(unfinished).toHaveCount(3);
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

for (const width of [375, 1280]) {
  test(`contact and site fields pair on desktop and stack on phones at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const main = page.getByRole('main');
    const dialog = page.getByRole('dialog');
    for (const [action, first, second] of [
      ['Ansprechpartner bearbeiten', 'Telefon', 'E-Mail'],
      ['Einsatzort bearbeiten', 'PLZ', 'Ort'],
    ] as const) {
      await main.getByRole('button', { name: action, exact: true }).click();
      const left = dialog.getByLabel(first, { exact: true });
      const right = dialog.getByLabel(second, { exact: true });
      await expect(left).toBeVisible();
      const a = await left.evaluate(formPosition);
      const b = await right.evaluate(formPosition);
      expect(a.left).toBe(0);
      expect(b.right).toBe(0);
      if (width === 375) {
        expect(b.left).toBe(0);
        expect(b.top).toBeGreaterThan(a.top);
      } else {
        expect(a.top).toBe(b.top);
        expect(b.left - a.width).toBe(24);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });
}

function formPosition(control: Element) {
  const form = control.closest('form');
  if (!form) throw new Error('Missing customer form');
  const bounds = form.getBoundingClientRect();
  const field = control.getBoundingClientRect();
  return {
    left: field.left - bounds.left,
    right: bounds.right - field.right,
    top: field.top - bounds.top,
    width: field.width,
  };
}

for (const entity of ['Ansprechpartner', 'Einsatzort']) {
  test(`closing the ${entity} dialog restores focus to its opener`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const dialog = page.getByRole('dialog');
    for (const action of ['hinzufügen', 'bearbeiten']) {
      const opener = page.getByRole('main').getByRole('button', { name: `${entity} ${action}`, exact: true });
      for (const dismissal of ['Schließen', 'Escape', 'Abbrechen']) {
        await opener.click();
        await expect(dialog).toBeVisible();
        if (dismissal === 'Escape') await page.keyboard.press('Escape');
        else await dialog.getByRole('button', { name: dismissal, exact: true }).click();
        await expect(dialog).toHaveCount(0);
        await expect(opener).toBeFocused();
      }
    }
  });
}

for (const choice of ['Keiner', 'Hinterhaus']) {
  test(`changing a missing contact site to ${choice} clears its refusal`, async ({ page }) => {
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
    const site = dialog.getByRole('combobox', { name: 'Einsatzort', exact: true });
    const error = dialog.getByText('Der Einsatzort wurde nicht gefunden.');
    await site.click();
    await page.getByRole('option', { name: /Heizungskeller/ }).click();
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expectHeldWrite(page, 'update-client-contact');
    await answerHeldWrite(page, 'site_not_found');
    await expect(error).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Petra Müller');
    await expect(error).toBeVisible();
    await site.click();
    await page.getByRole('option', { name: choice }).click();
    await expect(error).toHaveCount(0);
    await expect(dialog.getByText('Rolle am Einsatzort', { exact: true })).toHaveCount(
      choice === 'Keiner' ? 0 : 1,
    );
  });
}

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
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('the role list closes with an outlined action and has no form to submit', async ({ page }) => {
  const dialog = await openRoles(page);
  await expect(dialog.locator('form')).toHaveCount(0);
  const close = dialog.locator('[data-slot="dialog-footer"]').getByRole('button', { name: 'Schließen' });
  await expect(close).toHaveCSS(
    'background-color',
    await dialog.evaluate((el) => getComputedStyle(el).backgroundColor),
  );
  await expect(close).toHaveCSS('border-top-width', '1px');
  await close.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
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
  await expect(cancel).toHaveCSS('border-top-width', '0px');
  await cancel.click();
  await expect(change).toBeFocused();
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
