import { expect, test, type Page } from '@playwright/test';
import { SHARED_COPY, visibleText } from '../golden/support/steps/shared';
import { expectRow } from './form-row';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A saved reference missing from the customer's active relations stays visible
// as deactivated and can be cleared through each form's real submit path.
for (const fixture of ['edit-job', 'offers'] as const) {
  test(`${fixture} clears saved deactivated site and contact with no active alternatives`, async ({
    page,
  }) => {
    const dialog = await openSavedRelations(page, fixture);
    const site = dialog.getByRole('combobox', { name: 'Einsatzort', exact: true });
    const contact = dialog.getByRole('combobox', {
      name: fixture === 'offers' ? 'Ansprechperson' : 'Ansprechpartner',
      exact: true,
    });
    await expect(site).toHaveText('Gespeicherter Einsatzort (deaktiviert)');
    await expect(contact).toHaveText('Gespeicherter Ansprechpartner (deaktiviert)');

    // Opening by keyboard and clearing return focus to the field.
    await site.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Einsatzort suchen…', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'Kein Einsatzort', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(site).toHaveText('Kein Einsatzort');
    await expect(site).toBeFocused();
    await contact.click();
    await page.getByRole('option', { name: 'Kein Ansprechpartner', exact: true }).click();
    await expect(contact).toHaveText('Kein Ansprechpartner');
    if (fixture === 'edit-job')
      await expect(dialog.getByRole('textbox', { name: 'Ort', exact: true })).toHaveValue(
        'Lindenstraße 5, 10115 Berlin',
      );
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expectHeldWrite(page, fixture === 'edit-job' ? 'update-job' : 'update-offer');
    const input = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
    expect(input).toMatchObject(
      fixture === 'edit-job' ? { input: { siteId: '', contactId: '' } } : { siteId: null, contactId: null },
    );
    await answerHeldWrite(page, 'update_failed');
  });
}

for (const width of [375, 1280]) {
  test(`a contact against the Vorgaben goes on only with a saved reason at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openCommunication(page);
    const opener = page.getByRole('button', { name: 'Anna anrufen', exact: true });
    const guard = page.getByRole('dialog', { name: 'Kontaktvorgabe prüfen' });
    // Leaving the guard contacts nobody. A phone has the X alone.
    await opener.click();
    await expect(guard.getByRole('listitem')).toHaveCount(3);
    await expect(guard.getByRole('button', { name: SHARED_COPY.action.cancel, exact: true })).toBeVisible({
      visible: width === 1280,
    });
    await guard.getByRole('button', { name: SHARED_COPY.action.close, exact: true }).click();
    await expect(guard).toHaveCount(0);
    await expect(opener).toBeFocused();

    await opener.click();
    const reason = guard.getByRole('textbox', { name: /Begründung für die Ausnahme/ });
    const goOn = guard.getByRole('button', { name: 'Begründet fortfahren', exact: true });
    await goOn.click();
    await expect(guard.getByText('Bitte begründe die Ausnahme.', { exact: true })).toBeVisible();
    await expect(reason).toBeFocused();
    expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

    await reason.fill('Heizung ausgefallen');
    // A refused save and a lost one: the reason stays, the call does not start.
    for (const [refusal, message] of [
      ['update_failed', 'Die begründete Ausnahme konnte nicht dokumentiert werden.'],
      ['transport', ANSWER_LOST],
    ] as const) {
      await goOn.click();
      await expect(goOn).toBeDisabled();
      await answerHeldWrite(page, refusal);
      await expect(guard.getByRole('alert')).toHaveText(message);
      await expect(reason).toHaveValue('Heizung ausgefallen');
      await expect(goOn).toBeEnabled();
    }
    expect(await openedLinks(page)).toEqual([]);
    await goOn.click();
    await answerHeldWrite(page, null);
    await expect(guard).toHaveCount(0);
    expect(await openedLinks(page)).toEqual(['tel:+49305550100']);
  });
}

test('a repeated exception keeps its key until the contact opens, another one takes a new key', async ({
  page,
}) => {
  await openCommunication(page);
  const guard = page.getByRole('dialog', { name: 'Kontaktvorgabe prüfen' });
  const reason = guard.getByRole('textbox', { name: /Begründung für die Ausnahme/ });
  const open = () => page.getByRole('button', { name: 'Anna anrufen', exact: true }).click();
  const send = async (text: string, answer: string | null) => {
    await reason.fill(text);
    await guard.getByRole('button', { name: 'Begründet fortfahren', exact: true }).click();
    await answerHeldWrite(page, answer);
    if (answer === null) await expect(guard).toHaveCount(0);
    else await expect(guard.getByRole('alert')).toHaveText(ANSWER_LOST);
  };
  await open();
  await send('Heizung ausgefallen', 'transport');
  await send('Heizung ausgefallen ', 'transport');
  // The guard opened again after a lost answer still repeats the exception nobody was contacted for.
  await guard.getByRole('button', { name: SHARED_COPY.action.close, exact: true }).click();
  await open();
  await send('Heizung ausgefallen', 'transport');
  await send('Rohrbruch', 'transport');
  await send('Rohrbruch', null);
  // The contact opened, so the same reason is a new exception.
  await open();
  await send('Rohrbruch', 'transport');
  // So is it once the contact opened without a warning, because the preference was lifted for a while.
  await guard.getByRole('button', { name: SHARED_COPY.action.close, exact: true }).click();
  await page.evaluate(() => {
    window.uiContractGuidance = 'clear';
  });
  await open();
  await expect.poll(() => openedLinks(page)).toHaveLength(2);
  await page.evaluate(() => {
    window.uiContractGuidance = undefined;
  });
  await open();
  await send('Rohrbruch', null);
  const keys = await page.evaluate(() =>
    window.uiContractWrites.calls.map(
      ({ input }) => /"attemptKey":"([^"]+)"/.exec(JSON.stringify(input))?.[1],
    ),
  );
  const [first, , , changed, , later, unwarned] = keys;
  expect(keys).toEqual([first, first, first, changed, changed, later, unwarned]);
  expect(new Set([first, changed, later, unwarned, undefined]).size).toBe(5);
});

test("the customer's own number goes through the same check", async ({ page }) => {
  await openCommunication(page);
  await page.getByRole('link', { name: '030 555 0199', exact: true }).click();
  const guard = page.getByRole('dialog', { name: 'Kontaktvorgabe prüfen' });
  await guard.getByRole('textbox', { name: /Begründung für die Ausnahme/ }).fill('Notdienst');
  expect(await openedLinks(page)).toEqual([]);
  await guard.getByRole('button', { name: 'Begründet fortfahren', exact: true }).click();
  await answerHeldWrite(page, null);
  await expect(guard).toHaveCount(0);
  const writes = await page.evaluate(() => JSON.stringify(window.uiContractWrites.calls));
  expect(writes, 'the exception names the customer, no Ansprechpartner').toContain('"contactId":null');
  expect(await openedLinks(page)).toEqual(['tel:0305550199']);
});

test("a middle press on the customer's number is checked too, and the browser's own menu stays", async ({
  page,
}) => {
  await openCommunication(page);
  const number = page.getByRole('link', { name: '030 555 0199', exact: true });
  const presses = await page.evaluateHandle(() => {
    const seen: { button: number; opens: boolean }[] = [];
    window.addEventListener('auxclick', (event) =>
      seen.push({ button: event.button, opens: !event.defaultPrevented }),
    );
    return seen;
  });
  await number.click({ button: 'right' });
  await number.click({ button: 'middle' });
  await expect(page.getByRole('dialog', { name: 'Kontaktvorgabe prüfen' })).toBeVisible();
  expect(await presses.jsonValue()).toEqual([
    { button: 2, opens: true },
    { button: 1, opens: false },
  ]);
  expect(await openedLinks(page)).toEqual([]);
});

test('a contact whose Vorgaben could not be checked is not opened', async ({ page }) => {
  await openCommunication(page);
  const opener = page.getByRole('button', { name: 'Anna anrufen', exact: true });
  for (const [guidance, message] of [
    ['refused', 'Die Kontaktvorgaben konnten nicht geprüft werden.'],
    ['lost', ANSWER_LOST],
  ] as const) {
    await page.evaluate((value) => {
      window.uiContractGuidance = value;
    }, guidance);
    await opener.click();
    await expect(visibleText(page, message, true)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(await openedLinks(page)).toEqual([]);
  // The next try checks again.
  await page.evaluate(() => {
    window.uiContractGuidance = undefined;
  });
  await opener.click();
  await expect(page.getByRole('dialog', { name: 'Kontaktvorgabe prüfen' })).toBeVisible();
});

test('a lost answer keeps the Kontaktvorgaben and the Kontaktpräferenz open for a repeat', async ({
  page,
}) => {
  await openCommunication(page);
  for (const [opener, title, field, refusal] of [
    [
      'Allgemein bearbeiten',
      'Allgemeine Kontaktvorgaben',
      'Quelle der Angaben',
      'Die allgemeinen Kontaktvorgaben konnten nicht gespeichert werden.',
    ],
    [
      'Präferenz',
      'Kontaktpräferenz festhalten',
      'Quelle der Angabe',
      'Die Kontaktpräferenz konnte nicht gespeichert werden.',
    ],
  ] as const) {
    await page.getByRole('main').getByRole('button', { name: opener, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title });
    const source = dialog.getByRole('textbox', { name: field });
    const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
    await source.fill('Telefonat');
    await save.click();
    await answerHeldWrite(page, 'transport');
    await expect(dialog.getByRole('alert')).toHaveText(ANSWER_LOST);
    await expect(source).toHaveValue('Telefonat');
    await save.click();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    // A refused repeat says nothing about the first press, so the next one is still a repeat.
    await answerHeldWrite(page, 'communication_preferences_load_failed');
    await expect(dialog.getByRole('alert')).toHaveText(refusal);
    await save.click();
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
  }
  const sent = await sentSaves(page);
  const values = sent.map((call) => call?.values);
  expect(values.slice(0, 3), 'each repeat sends the same settings').toEqual(Array(3).fill(values[0]));
  expect(values.slice(3), 'each repeat sends the same preference').toEqual(Array(3).fill(values[3]));
  // A repeat says so, and the server then writes no second history entry.
  expect(sent.map((call) => call?.repeat)).toEqual([false, true, true, false, true, true]);
});

test('a saved Kontaktpräferenz leaves the lost answer of the Kontaktvorgaben a repeat', async ({ page }) => {
  await openCommunication(page);
  const main = page.getByRole('main');
  const settings = page.getByRole('dialog', { name: 'Allgemeine Kontaktvorgaben' });
  const preference = page.getByRole('dialog', { name: 'Kontaktpräferenz festhalten' });
  const save = { name: 'Speichern', exact: true };
  await main.getByRole('button', { name: 'Allgemein bearbeiten', exact: true }).click();
  await settings.getByRole('button', save).click();
  await answerHeldWrite(page, 'transport');
  await expect(settings.getByRole('alert')).toHaveText(ANSWER_LOST);
  await settings.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await main.getByRole('button', { name: 'Präferenz', exact: true }).click();
  await preference.getByRole('button', save).click();
  await answerHeldWrite(page, null);
  await expect(preference).toHaveCount(0);
  await main.getByRole('button', { name: 'Allgemein bearbeiten', exact: true }).click();
  await settings.getByRole('button', save).click();
  await answerHeldWrite(page, null);
  await expect(settings).toHaveCount(0);
  expect((await sentSaves(page)).map((call) => call?.repeat)).toEqual([false, false, true]);
});

test('a failed save is a repeat on the next press, because the database may hold it', async ({ page }) => {
  await openCommunication(page);
  for (const [opener, title] of [
    ['Allgemein bearbeiten', 'Allgemeine Kontaktvorgaben'],
    ['Präferenz', 'Kontaktpräferenz festhalten'],
  ] as const) {
    await page.getByRole('main').getByRole('button', { name: opener, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title });
    const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
    await save.click();
    await answerHeldWrite(page, 'save_failed');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await save.click();
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
  }
  expect((await sentSaves(page)).map((call) => call?.repeat)).toEqual([false, true, false, true]);
});

/** The values and the repeat mark of each save so far. */
function sentSaves(page: Page) {
  return page.evaluate(() =>
    window.uiContractWrites.calls.map(({ input }) =>
      Array.isArray(input)
        ? { values: JSON.stringify(input.slice(0, -1)), repeat: input.at(-1) === true }
        : null,
    ),
  );
}

const ANSWER_LOST = 'Die Antwort ist ausgeblieben. Versuche es erneut.';

function openCommunication(page: Page): Promise<void> {
  return openContractFixture(page, 'customer-communication', { stylesheet: true });
}

/** The contact links the guard opened. */
function openedLinks(page: Page): Promise<string[]> {
  return page.evaluate(() => window.uiContractOpenedLinks ?? []);
}

test('refused Kontaktvorgaben keep their values, an archived Ansprechpartner included', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openContractFixture(page, 'customer-communication', { stylesheet: true });
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Allgemein bearbeiten', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Allgemeine Kontaktvorgaben' });
  const contact = settings.getByRole('combobox', { name: 'Bevorzugter Ansprechpartner' });
  const channel = settings.getByRole('combobox', { name: 'Bevorzugter Kanal' });
  await expect(contact).toHaveText('Emil Ehemalig · archiviert');
  await expectRow([contact, channel], 'side by side');
  await settings.getByRole('textbox', { name: 'Sprache' }).fill('Polnisch');
  await settings.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-communication-settings');
  await answerHeldWrite(page, 'update_failed');
  await expect(settings.getByRole('alert')).toHaveText(
    'Die allgemeinen Kontaktvorgaben konnten nicht gespeichert werden.',
  );
  await expect(settings.getByRole('textbox', { name: 'Sprache' })).toHaveValue('Polnisch');
  await expect(contact).toHaveText('Emil Ehemalig · archiviert');
  await settings.getByRole('button', { name: SHARED_COPY.action.close, exact: true }).click();
  await expect(settings).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await main.getByRole('button', { name: 'Allgemein bearbeiten', exact: true }).click();
  await expectRow([contact, channel], 'stacked');
  await settings.getByRole('button', { name: SHARED_COPY.action.close, exact: true }).click();

  await main.getByRole('button', { name: 'Präferenz', exact: true }).click();
  const preference = page.getByRole('dialog', { name: 'Kontaktpräferenz festhalten' });
  const source = preference.getByRole('textbox', { name: 'Quelle der Angabe' });
  await source.fill('Telefonat');
  await preference.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-communication-settings', 'save-communication-preference');
  await answerHeldWrite(page, 'update_failed');
  await expect(preference.getByRole('alert')).toHaveText(
    'Die Kontaktpräferenz konnte nicht gespeichert werden.',
  );
  await expect(source).toHaveValue('Telefonat');
});

async function openSavedRelations(page: Page, fixture: 'edit-job' | 'offers') {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
  });
  await openContractFixture(page, fixture);
  if (fixture === 'edit-job') {
    await page.getByRole('button', { name: 'Aktionen öffnen' }).click();
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  } else {
    await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  }
  const dialog = page.getByRole('dialog', {
    name: fixture === 'edit-job' ? 'Auftrag bearbeiten' : 'Angebotskopf bearbeiten',
  });
  await expect(dialog.getByText('Wird geladen…', { exact: true })).toHaveCount(0);
  return dialog;
}

test('loading saved relations hides ids and a failed read offers retry before clearing', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
    window.uiContractHoldRelations = true;
    window.uiContractRelationsFailure = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Angebotskopf bearbeiten' });
  const site = dialog.getByRole('combobox', { name: 'Einsatzort', exact: true });
  const contact = dialog.getByRole('combobox', { name: 'Ansprechperson', exact: true });
  await expect(site).toHaveText('Wird geladen…');
  await expect(site).toBeDisabled();
  await expect(contact).toHaveText('Wird geladen…');
  await expect(contact).toBeDisabled();
  await page.evaluate(() => window.uiContractReleaseRelations?.());
  await expect(
    dialog.getByText('Einsatzorte und Ansprechpartner konnten nicht geladen werden'),
  ).toBeVisible();
  for (const field of [site, contact]) {
    await expect(field).toBeDisabled();
    await expect(field).toHaveText('Nicht verfügbar');
  }
  await page.evaluate(() => {
    window.uiContractHoldRelations = false;
    window.uiContractRelationsFailure = false;
  });
  await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(site).toHaveText('Gespeicherter Einsatzort (deaktiviert)');
  await expect(site).toBeEnabled();
  await expect(contact).toHaveText('Gespeicherter Ansprechpartner (deaktiviert)');
});
