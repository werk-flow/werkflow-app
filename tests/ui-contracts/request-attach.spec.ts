import { expect, test, type Page } from '@playwright/test';
import { expectDockedActions } from './dialog-actions';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { openRequest, refreshRequest } from './request-record-page';

const ANSWER_LOST = 'Die Antwort ist ausgeblieben. Versuche es erneut.';

// „Hinzufügen“ attaches the request for good, so it only ever submits work
// the user can see: a selection the search hides stays pinned on top of the
// list as „Deine Auswahl“, also when the search finds nothing or fails
// (werk-flow/werkflow-planning#328).
test('a selection the search hides stays visible and is the work that is attached', async ({ page }) => {
  await openContractFixture(page, 'request-attach');
  await page.getByRole('button', { name: 'Zu Arbeit hinzufügen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const heating = dialog.getByRole('radio', { name: /Heizungswartung Lindenhof 1/ });
  const bathroom = dialog.getByRole('radio', { name: /Badsanierung Lindenhof 7/ });
  const search = dialog.getByRole('textbox', { name: 'Offene Arbeit durchsuchen' });
  const pinnedLabel = dialog.getByText('Deine Auswahl', { exact: true });

  await heating.click();
  await expect(heating).toHaveAttribute('aria-checked', 'true');
  await expect(pinnedLabel).toHaveCount(0);

  // A search that matches other work keeps the selection pinned above it.
  await search.fill('Bad');
  await expect(bathroom).toHaveAttribute('aria-checked', 'false');
  await expect(pinnedLabel).toBeVisible();
  await expect(heating).toBeVisible();
  await expect(heating).toHaveAttribute('aria-checked', 'true');

  // A search without a match still shows the selection next to its empty state.
  await search.fill('Keller');
  await expect(dialog.getByText('Keine offene Arbeit gefunden')).toBeVisible();
  await expect(bathroom).toHaveCount(0);
  await expect(heating).toBeVisible();
  await expect(heating).toHaveAttribute('aria-checked', 'true');

  // A failed search shows its error and retry, and the selection still above it.
  await search.fill('Störung');
  await expect(dialog.getByRole('alert')).toContainText(
    'Die offene Arbeit des Kunden konnte nicht geladen werden',
  );
  await expect(dialog.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
  await expect(pinnedLabel).toBeVisible();
  await expect(heating).toHaveAttribute('aria-checked', 'true');

  await dialog.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expectHeldWrite(page, 'attachRequestToWork');
  const [write] = await page.evaluate(() => window.uiContractWrites.calls);
  expect(write?.input).toMatchObject({
    requestId: 'contract-request',
    work: { kind: 'job', id: 'contract-job-heizung' },
  });

  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Anfrage wurde zu Auftrag A-51 hinzugefügt.' }),
  ).toBeVisible();
});

/** The inputs of the writes issued so far, once the gate holds the last one open. */
async function heldInputs(page: Page, ...kinds: [string, ...string[]]): Promise<unknown[]> {
  await expectHeldWrite(page, ...kinds);
  return page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
}

test('attaching after a lost answer sends the same key; the next opening a new one', async ({ page }) => {
  await openContractFixture(page, 'request-attach');
  const dialog = page.getByRole('dialog');
  const attach = dialog.getByRole('button', { name: 'Hinzufügen', exact: true });
  const openAndSelect = async () => {
    await page.getByRole('button', { name: 'Zu Arbeit hinzufügen', exact: true }).click();
    await dialog.getByRole('radio', { name: /Heizungswartung Lindenhof 1/ }).click();
  };
  await openAndSelect();
  await attach.click();
  await expectHeldWrite(page, 'attachRequestToWork');
  await answerHeldWrite(page, 'lost');
  await expect(dialog.getByText(ANSWER_LOST)).toBeVisible();
  await attach.click();
  const [first, retry] = await heldInputs(page, 'attachRequestToWork', 'attachRequestToWork');
  expect(retry).toEqual(first);
  await answerHeldWrite(page, 'lost');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  await openAndSelect();
  await attach.click();
  const inputs = await heldInputs(page, 'attachRequestToWork', 'attachRequestToWork', 'attachRequestToWork');
  expect(inputs[2]).not.toEqual(first);
});

// The retry repeats the key of the first press, so it must name the same work. After the lost answer the
// office may still pick other work: the first save may never have arrived, and if it did, the server says so.
test('the chosen work is locked while the save runs and free again after a lost answer', async ({ page }) => {
  await openContractFixture(page, 'request-attach');
  await page.getByRole('button', { name: 'Zu Arbeit hinzufügen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const heating = dialog.getByRole('radio', { name: /Heizungswartung Lindenhof 1/ });
  const bathroom = dialog.getByRole('radio', { name: /Badsanierung Lindenhof 7/ });
  const attach = dialog.getByRole('button', { name: 'Hinzufügen', exact: true });
  await heating.click();
  await attach.click();
  await expectHeldWrite(page, 'attachRequestToWork');
  await expect(heating).toBeDisabled();
  await expect(bathroom).toBeDisabled();

  await answerHeldWrite(page, 'lost');
  await expect(dialog.getByText(ANSWER_LOST)).toBeVisible();
  await expect(heating).toHaveAttribute('aria-checked', 'true');
  await bathroom.click();
  await expect(bathroom).toHaveAttribute('aria-checked', 'true');
  await attach.click();
  await expectHeldWrite(page, 'attachRequestToWork', 'attachRequestToWork');
  await answerHeldWrite(page, 'already_attached');
  await expect(dialog.getByText('Diese Anfrage wurde schon zu anderer Arbeit hinzugefügt.')).toBeVisible();
});

async function openMatchedRequest(page: Page, options: { stylesheet?: boolean } = {}): Promise<void> {
  await openRequest(page, options);
  await refreshRequest(page, 'customer');
  await expect(page.getByRole('link', { name: 'Familie Imhof' })).toBeVisible();
}

// A conversion whose answer is lost may have made the work: the retry sends the
// same key and the same input, whatever the page read in between.
test('a conversion retried after a lost answer and two refreshes sends the same input', async ({ page }) => {
  await openMatchedRequest(page);
  await page.getByRole('button', { name: 'Umwandeln', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const convert = dialog.getByRole('button', { name: 'In Auftrag umwandeln' });
  await expect(dialog.getByLabel('Auftragsnummer')).toHaveValue('A-2026-0101');
  await dialog.getByLabel('Titel').fill('Brenner tauschen');
  await dialog.getByRole('radio', { name: 'Hoch' }).click();
  await convert.click();
  await expectHeldWrite(page, 'convertRequestToJob');
  await answerHeldWrite(page, 'lost');
  await expect(dialog.getByText(ANSWER_LOST)).toBeVisible();

  await refreshRequest(page, 'failed');
  await refreshRequest(page, 'customer');
  await expect(dialog.getByLabel('Titel')).toHaveValue('Brenner tauschen');
  await convert.click();
  const [first, retry] = await heldInputs(page, 'convertRequestToJob', 'convertRequestToJob');
  expect(first).toMatchObject({ title: 'Brenner tauschen', priority: 'hoch', clientId: 'contract-client' });
  expect(retry).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Anfrage wurde in einen Auftrag umgewandelt.' }),
  ).toBeVisible();
});

// The first press landed, its answer was lost, and the person changed the form (werk-flow/werkflow-planning#1520).
test('a changed conversion is refused with its input kept, and the unchanged one still answers', async ({
  page,
}) => {
  await openMatchedRequest(page);
  await page.getByRole('button', { name: 'Umwandeln', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const convert = dialog.getByRole('button', { name: 'In Auftrag umwandeln' });
  const title = dialog.getByLabel('Titel');
  await expect(dialog.getByLabel('Auftragsnummer')).toHaveValue('A-2026-0101');
  await title.fill('Brenner tauschen');
  await convert.click();
  await expectHeldWrite(page, 'convertRequestToJob');
  await answerHeldWrite(page, 'lost');

  await title.fill('Brenner und Pumpe tauschen');
  await convert.click();
  await heldInputs(page, 'convertRequestToJob', 'convertRequestToJob');
  await answerHeldWrite(page, 'attempt_changed');
  await expect(dialog.getByText('Ein früherer Versuch hat andere Werte gespeichert.')).toBeVisible();
  await expect(title).toHaveValue('Brenner und Pumpe tauschen');

  // The same key goes out again: under a new one the converted request would only refuse.
  await title.fill('Brenner tauschen');
  await convert.click();
  const [first, , unchanged] = await heldInputs(
    page,
    'convertRequestToJob',
    'convertRequestToJob',
    'convertRequestToJob',
  );
  expect(unchanged).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
});

// A project needs no number, so the first press can go out before one is suggested.
test('a project number suggested after the first press never changes the retry', async ({ page }) => {
  await openMatchedRequest(page);
  await page.evaluate(() => {
    window.uiContractHoldProjectNumber = true;
  });
  await page.getByRole('button', { name: 'Umwandeln', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const number = dialog.getByLabel('Projektnummer');
  const suggest = async (projectNumber: string) => {
    await expect
      .poll(() => page.evaluate(() => typeof window.uiContractSuggestProjectNumber))
      .toBe('function');
    await page.evaluate((suggested) => {
      window.uiContractSuggestProjectNumber?.(suggested);
      // The next opening of the target reads again and sets its own.
      window.uiContractSuggestProjectNumber = undefined;
    }, projectNumber);
  };
  await expect(dialog.getByLabel('Auftragsnummer')).toHaveValue('A-2026-0101');
  await dialog.getByLabel('Auftragsnummer').fill('');
  await dialog.getByRole('tab', { name: 'Projekt' }).click();
  const convert = dialog.getByRole('button', { name: 'In Projekt umwandeln' });
  await convert.click();
  await expectHeldWrite(page, 'convertRequestToProject');
  await answerHeldWrite(page, 'lost');
  await expect(dialog.getByText(ANSWER_LOST)).toBeVisible();
  await suggest('P-2026-0102');
  await convert.click();
  const [first, retry] = await heldInputs(page, 'convertRequestToProject', 'convertRequestToProject');
  expect(first).not.toHaveProperty('projectNumber');
  expect(retry).toEqual(first);
  await answerHeldWrite(page, 'lost');

  // Another target starts again with its own suggestion.
  await dialog.getByRole('tab', { name: 'Auftrag' }).click();
  await expect(dialog.getByLabel('Auftragsnummer')).toHaveValue('A-2026-0101');
  await dialog.getByRole('tab', { name: 'Projekt' }).click();
  await suggest('P-2026-0103');
  await expect(number).toHaveValue('P-2026-0103');
});

// Each target opens a new customer picker, whose list is read again.
test('the conversion names its customer on every target, while the list loads and after it failed', async ({
  page,
}) => {
  await openMatchedRequest(page);
  await page.getByRole('button', { name: 'Umwandeln', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const customer = dialog.getByRole('combobox', { name: 'Kunde' });
  await expect(customer).toHaveText('Familie Imhof');
  await customer.click();
  // Opening reads the list after a short pause; both reads must wait before they are answered.
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(2);
  await page.evaluate(() => {
    window.optionContract.requests.forEach((_, index) =>
      window.optionContract.resolve(index, [
        { value: 'contract-client', label: 'Familie Imhof' },
        { value: 'contract-other-client', label: 'Hausverwaltung Lindenhof' },
      ]),
    );
  });
  await page.getByRole('option', { name: 'Hausverwaltung Lindenhof' }).click();
  await expect(customer).toHaveText('Hausverwaltung Lindenhof');

  // The reads each picker issued, by the customer it names.
  const readsOf = () =>
    page.evaluate(() => window.optionContract.requests.map((request) => request.selectedIds?.[0]));
  await expect.poll(readsOf).toEqual(['contract-client', 'contract-client', 'contract-other-client']);
  await dialog.getByRole('tab', { name: 'Projekt' }).click();
  await expect(dialog.getByLabel('Projektnummer')).toBeVisible();
  await expect.poll(async () => (await readsOf())[3]).toBe('contract-other-client');
  await expect(customer).toHaveText('Hausverwaltung Lindenhof');
  await page.evaluate(() => window.optionContract.fail(3));
  await expect(customer).toHaveText('Hausverwaltung Lindenhof');
  // The closed picker shows no failure. Opening it reads again, and that failure stands in its list.
  await customer.click();
  await expect.poll(async () => (await readsOf())[4]).toBe('contract-other-client');
  await page.evaluate(() => window.optionContract.fail(4));
  await expect(page.getByRole('alert')).toHaveText('Die Auswahl konnte nicht geladen werden.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(customer).toHaveText('Hausverwaltung Lindenhof');

  // An offer goes to the request's own customer, and the choice for work ends there.
  await dialog.getByRole('tab', { name: 'Angebot' }).click();
  await expect(customer).toHaveText('Familie Imhof');
});

test('a conversion without customer and number leads to the customer, the first field shown', async ({
  page,
}) => {
  await openRequest(page);
  await page.getByRole('button', { name: 'Umwandeln', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Auftragsnummer')).toHaveValue('A-2026-0101');
  await dialog.getByLabel('Auftragsnummer').fill('');
  await dialog.getByLabel('Titel').fill('');
  await dialog.getByRole('button', { name: 'In Auftrag umwandeln' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Kunde' })).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('the message of a failed conversion goes when the office picks another target', async ({ page }) => {
  await openMatchedRequest(page);
  await page.getByRole('button', { name: 'Umwandeln', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const message = dialog.getByText(ANSWER_LOST);
  await expect(dialog.getByLabel('Auftragsnummer')).toHaveValue('A-2026-0101');
  await dialog.getByLabel('Titel').fill('Brenner tauschen');
  await dialog.getByRole('button', { name: 'In Auftrag umwandeln' }).click();
  await expectHeldWrite(page, 'convertRequestToJob');
  await answerHeldWrite(page, 'lost');
  await expect(message).toBeVisible();

  await dialog.getByRole('tab', { name: 'Angebot' }).click();
  await expect(dialog.getByRole('button', { name: 'In Angebot umwandeln' })).toBeVisible();
  await expect(message).toHaveCount(0);
  await expect(dialog.getByLabel('Titel')).toHaveValue('Brenner tauschen');
  await dialog.getByRole('tab', { name: 'Auftrag' }).click();
  await expect(message).toHaveCount(0);
});

test('a Servicefall retried after a lost answer and a refresh is the same case', async ({ page }) => {
  await openMatchedRequest(page);
  await page.getByRole('button', { name: 'Als Servicefall übernehmen' }).click();
  const dialog = page.getByRole('dialog');
  const takeOver = dialog.getByRole('button', { name: 'Übernehmen', exact: true });
  await takeOver.click();
  await expectHeldWrite(page, 'createServiceCase');
  await answerHeldWrite(page, 'lost');
  await expect(dialog.getByText(ANSWER_LOST)).toBeVisible();
  await refreshRequest(page, 'failed');
  await takeOver.click();
  const [first, retry] = await heldInputs(page, 'createServiceCase', 'createServiceCase');
  expect(retry).toEqual(first);
});

test('closing a request keeps reason and note after a lost answer', async ({ page }) => {
  await openMatchedRequest(page);
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Schließen' }).click();
  const dialog = page.getByRole('dialog');
  const reason = dialog.getByRole('combobox', { name: 'Grund' });
  await reason.click();
  await page.getByRole('option', { name: 'Duplikat' }).click();
  await dialog.getByLabel('Notiz').fill('Kunde meldet sich im Frühjahr');
  await dialog.getByRole('button', { name: 'Anfrage schließen' }).click();
  await answerHeldWrite(page, 'lost');
  await expect(dialog.getByRole('alert')).toContainText('Ein unerwarteter Fehler ist aufgetreten.');
  await expect(reason).toHaveText('Duplikat');
  await expect(dialog.getByLabel('Notiz')).toHaveValue('Kunde meldet sich im Frühjahr');
});

for (const width of [375, 1280]) {
  test(`at ${width} px the request's dialogs keep their actions docked in view`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openMatchedRequest(page, { stylesheet: true });
    const dialog = page.getByRole('dialog');
    for (const { opener, item, submit } of [
      { opener: 'Umwandeln', submit: 'In Auftrag umwandeln' },
      // The phone moves „Bearbeiten“ into the menu.
      width === 375
        ? { opener: 'Weitere Aktionen', item: 'Bearbeiten', submit: 'Speichern' }
        : { opener: 'Bearbeiten', submit: 'Speichern' },
      { opener: 'Weitere Aktionen', item: 'Schließen', submit: 'Anfrage schließen' },
      { opener: 'Als Servicefall übernehmen', submit: 'Übernehmen' },
    ]) {
      await page.getByRole('button', { name: opener, exact: true }).click();
      if (item) await page.getByRole('menuitem', { name: item }).click();
      await expect(dialog).toHaveAttribute('data-pattern', 'dialog');
      await expectDockedActions(dialog.locator('[data-pattern-region="actions"]'));
      await expect(dialog.getByRole('button', { name: submit, exact: true })).toBeInViewport({ ratio: 1 });
      expect(await dialog.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });
}
