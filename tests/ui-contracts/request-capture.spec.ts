import { expect, test, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { expectDockedActions } from './dialog-actions';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { openRequest, refreshRequest } from './request-record-page';

// Every press of one opening of „Neue Anfrage erfassen“ sends the same attempt
// key, so a retry after a lost answer returns the request the first press
// captured instead of a second one (werk-flow/werkflow-planning#324). The next
// opening captures another request under a new key.

/** The attempt keys of the saves the dialog issued, once the gate holds the last one open. */
async function heldSaveKeys(page: Page, count: number): Promise<unknown[]> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        saves: window.uiContractWrites.calls.length,
        open: window.uiContractWrites.answer !== null,
      })),
    )
    .toEqual({ saves: count, open: true });
  return page.evaluate(() =>
    window.uiContractWrites.calls.map((call) =>
      call.input && typeof call.input === 'object' && 'attemptKey' in call.input
        ? call.input.attemptKey
        : null,
    ),
  );
}

test('a retry after a lost answer reuses the attempt key; the next opening gets a new one', async ({
  page,
}) => {
  await openContractFixture(page, 'request-capture');
  const heading = page.getByRole('heading', { name: 'Neue Anfrage erfassen' });
  const save = page.getByRole('button', { name: 'Anfrage erfassen' });

  await page.getByRole('button', { name: 'Anfrage erfassen' }).click();
  await expect(heading).toBeVisible();
  await page.getByLabel('Anliegen').fill('Heizung fällt aus');
  await save.click();
  const [firstKey] = await heldSaveKeys(page, 1);
  expect(firstKey).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));

  // The answer never arrives: the dialog stays open with the entered summary.
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('dialog').getByText('Ein unerwarteter Fehler ist aufgetreten.')).toBeVisible();
  await expect(page.getByLabel('Anliegen')).toHaveValue('Heizung fällt aus');

  await save.click();
  expect(await heldSaveKeys(page, 2)).toEqual([firstKey, firstKey]);
  await answerHeldWrite(page, null);
  await expect(heading).toBeHidden();
  await expect(page.getByRole('alert').filter({ hasText: 'Anfrage wurde erfasst.' })).toBeVisible();

  await page.getByRole('button', { name: 'Anfrage erfassen' }).click();
  await page.getByLabel('Anliegen').fill('Wartung bestätigen');
  await save.click();
  const keys = await heldSaveKeys(page, 3);
  expect(keys.slice(0, 2)).toEqual([firstKey, firstKey]);
  expect(keys[2]).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
  expect(keys[2]).not.toBe(firstKey);
});

// The first press landed, its answer was lost, and the person changed the form (werk-flow/werkflow-planning#1520).
test('a changed retry is refused with its input kept, and the unchanged one still answers', async ({
  page,
}) => {
  await openContractFixture(page, 'request-capture');
  const save = page.getByRole('button', { name: 'Anfrage erfassen' });
  const summary = page.getByLabel('Anliegen');
  await save.click();
  await summary.fill('Heizung fällt aus');
  await save.click();
  const [firstKey] = await heldSaveKeys(page, 1);
  await answerHeldWrite(page, 'lost');

  await summary.fill('Heizung und Warmwasser fallen aus');
  await save.click();
  await heldSaveKeys(page, 2);
  await answerHeldWrite(page, 'attempt_changed');
  await expect(
    page.getByRole('dialog').getByText('Ein früherer Versuch hat andere Werte gespeichert.'),
  ).toBeVisible();
  await expect(summary).toHaveValue('Heizung und Warmwasser fallen aus');

  // The same key goes out again: a new one would capture a second request.
  await summary.fill('Heizung fällt aus');
  await save.click();
  expect(await heldSaveKeys(page, 3)).toEqual([firstKey, firstKey, firstKey]);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('heading', { name: 'Neue Anfrage erfassen' })).toBeHidden();
});

test('a number suggested after the first press never changes the retry', async ({ page }) => {
  await openContractFixture(page, 'request-capture');
  const save = page.getByRole('button', { name: 'Anfrage erfassen' });
  const number = page.getByLabel('Anfragenummer');
  const suggest = (requestNumber: string) =>
    page.evaluate((suggested) => window.uiContractSuggestNumber?.(suggested), requestNumber);
  await save.click();
  await page.getByLabel('Anliegen').fill('Heizung fällt aus');
  await save.click();
  await heldSaveKeys(page, 1);
  await answerHeldWrite(page, 'lost');
  await suggest('AN-2026-7');
  await save.click();
  await heldSaveKeys(page, 2);
  const sent = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(sent[1]).toEqual(sent[0]);
  await answerHeldWrite(page, null);

  // Before the first press the suggestion still fills the empty field.
  await save.click();
  await suggest('AN-2026-8');
  await expect(number).toHaveValue('AN-2026-8');
});

test('a number suggested in the moment of the first press never changes the retry', async ({ page }) => {
  await openContractFixture(page, 'request-capture');
  const save = page.getByRole('button', { name: 'Anfrage erfassen' });
  await save.click();
  await page.getByLabel('Anliegen').fill('Heizung fällt aus');
  // The press runs after the suggestion queued its update and before React renders it.
  await save.evaluate(
    (button: HTMLElement) =>
      new Promise<void>((resolve) => {
        const press = new MessageChannel();
        press.port1.onmessage = () => {
          button.click();
          resolve();
        };
        press.port2.postMessage(null);
        window.uiContractSuggestNumber?.('AN-2026-7');
      }),
  );
  await heldSaveKeys(page, 1);
  await answerHeldWrite(page, 'lost');
  await save.click();
  await heldSaveKeys(page, 2);
  const sent = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(sent[1]).toEqual(sent[0]);
});

// A refresh that fails keeps the last request on screen, so an open dialog and
// what was typed there outlive it (werk-flow/werkflow-planning#1006).
test('a failed refresh keeps the request, its open dialog and the typed text', async ({ page }) => {
  await openRequest(page);
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const summary = page.getByRole('dialog').getByLabel('Anliegen');
  await summary.fill('Heizung und Warmwasser fallen aus');

  await refreshRequest(page, 'failed');
  await expect(summary).toHaveValue('Heizung und Warmwasser fallen aus');
  await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen' }).click();

  await expect(
    page.getByRole('main').getByText('Die Anfrage konnte nicht aktualisiert werden'),
  ).toBeVisible();
  // The outdated request offers no new change until its retry has read it again.
  await expect(page.getByRole('heading', { name: 'Heizung fällt aus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Umwandeln' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Bearbeiten' })).toBeDisabled();
  await page.evaluate(() => {
    window.uiContractRequestRead = 'caller';
  });
  await page
    .getByRole('alert')
    .filter({ hasText: 'Die Anfrage konnte nicht aktualisiert werden' })
    .getByRole('button', { name: 'Erneut versuchen' })
    .click();
  await expect(page.getByRole('main').getByText('Die Anfrage konnte nicht aktualisiert werden')).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: 'Umwandeln' })).toBeEnabled();
});

test('an outdated request locks who pays and the documents until its retry; an open dialog stays', async ({
  page,
}) => {
  await openRequest(page, { read: 'customer' });
  const parties = page.getByRole('button', { name: 'Auftraggeber und Rechnungsempfänger ändern' });
  const lockedDocuments = page
    .getByRole('main')
    .locator('[inert]')
    .getByRole('button', { name: 'Hochladen' });
  await expect(page.getByRole('button', { name: 'Hochladen' })).toBeVisible();
  await expect(lockedDocuments).toHaveCount(0);
  await parties.click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  await expect(dialog).toBeVisible();

  await refreshRequest(page, 'failed');
  await expect(visibleText(page, 'Die Anfrage konnte nicht aktualisiert werden')).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();
  await expect(parties).toBeDisabled();
  await expect(lockedDocuments).toBeVisible();

  await refreshRequest(page, 'customer');
  await expect(parties).toBeEnabled();
  await expect(lockedDocuments).toHaveCount(0);
});

test('the matches of a former caller never stand under the new one, and the failed search retries', async ({
  page,
}) => {
  await openRequest(page, { read: 'known-caller' });
  const assign = page.getByRole('button', { name: 'Familie Imhof zuordnen' });
  await expect(assign).toBeVisible();

  await refreshRequest(page, 'changed-caller');
  await expect(page.getByRole('main')).toContainText('Bernd Beispiel');
  await expect(
    page.getByRole('main').getByText('Prüfung auf vorhandene Kunden fehlgeschlagen'),
  ).toBeVisible();
  await expect(textInDom(page, 'Familie Imhof')).toHaveCount(0);
  await expect(assign).toHaveCount(0);

  await page.evaluate(() => {
    window.uiContractRequestRead = 'known-caller';
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(assign).toBeVisible();
});

test('a new customer despite matches is armed for one caller, not for the next', async ({ page }) => {
  await openRequest(page, { read: 'known-caller' });
  const create = page.getByRole('button', { name: 'Als neuen Kunden anlegen' });
  const createAnyway = page.getByRole('button', { name: 'Trotzdem neu anlegen' });
  await create.click();
  await refreshRequest(page, 'known-caller');
  await expect(createAnyway).toBeVisible();

  // A colleague corrects the caller between the two presses. The next press asks for matches again.
  await refreshRequest(page, 'changed-caller');
  await expect(page.getByRole('main')).toContainText('Bernd Beispiel');
  await expect(create).toBeVisible();
  await expect(page.getByRole('main').getByText('Es gibt schon passende Kunden.')).toHaveCount(0);
  await create.click();
  await expectHeldWrite(page, 'promoteCallerToClient');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    createDespiteMatches: false,
  });
  await answerHeldWrite(page, 'caller_matches_customer');
  await expect(createAnyway).toBeVisible();
});

test('a caller who comes back after another one is not armed again', async ({ page }) => {
  await openRequest(page, { read: 'known-caller' });
  const create = page.getByRole('button', { name: 'Als neuen Kunden anlegen' });
  await create.click();
  await expect(page.getByRole('button', { name: 'Trotzdem neu anlegen' })).toBeVisible();
  await refreshRequest(page, 'changed-caller');
  await expect(page.getByRole('main')).toContainText('Bernd Beispiel');

  await refreshRequest(page, 'caller');
  await expect(page.getByRole('main')).toContainText('Ines Imhof');
  await create.click();
  await expectHeldWrite(page, 'promoteCallerToClient');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    createDespiteMatches: false,
  });
});

test('the message about a match leaves the page with the caller it speaks of', async ({ page }) => {
  await openRequest(page);
  const create = page.getByRole('button', { name: 'Als neuen Kunden anlegen' });
  const message = page.getByRole('main').getByText('Inzwischen passt ein vorhandener Kunde');
  await create.click();
  await answerHeldWrite(page, 'caller_matches_customer');
  await expect(message).toBeVisible();
  await refreshRequest(page, 'known-caller');
  await expect(message).toBeVisible();

  await refreshRequest(page, 'changed-caller');
  await expect(page.getByRole('main')).toContainText('Bernd Beispiel');
  await expect(create).toBeVisible();
  await expect(message).toHaveCount(0);
  await refreshRequest(page, 'known-caller');
  await expect(page.getByRole('main')).toContainText('Ines Imhof');
  await expect(message).toHaveCount(0);
});

for (const press of ['first', 'second'])
  test(`a ${press} press for a caller who changed meanwhile creates nothing and shows the new caller`, async ({
    page,
  }) => {
    await openRequest(page, { read: press === 'first' ? 'caller' : 'known-caller' });
    const create = page.getByRole('button', { name: 'Als neuen Kunden anlegen' });
    await create.click();
    if (press === 'second') await page.getByRole('button', { name: 'Trotzdem neu anlegen' }).click();
    await expectHeldWrite(page, 'promoteCallerToClient');
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      createDespiteMatches: press === 'second',
      confirmedCaller: expect.stringContaining('0561 555 0134'),
    });

    // The refusal reads the request again by itself; no live update is needed.
    await page.evaluate(() => {
      window.uiContractRequestRead = 'changed-caller';
    });
    await answerHeldWrite(page, 'request_changed');
    await expect(page.getByRole('main')).toContainText('Bernd Beispiel');
    await expect(create).toBeVisible();
    await expect(
      page.getByRole('main').getByText('Die Kontaktdaten der Anfrage haben sich gerade geändert.'),
    ).toBeVisible();
  });

test('a region that fails to refresh keeps its last answer and says so', async ({ page }) => {
  await openRequest(page);
  await refreshRequest(page, 'regions-failed');
  await expect(
    page.getByRole('main').getByText('Ein Teil der Anfrage konnte nicht aktualisiert werden'),
  ).toBeVisible();
  await expect(
    page.getByRole('main').getByText('Der Verlauf der Anfrage konnte nicht geladen werden'),
  ).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Verlauf' })).toContainText('Erika Musterfrau');
  await expect(
    page.getByRole('main').locator('[inert]').getByRole('button', { name: 'Hochladen' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Umwandeln' })).toBeEnabled();
});

test('a new customer after a lost answer keeps the attempt key, also across refreshes', async ({ page }) => {
  await openRequest(page);
  const create = page.getByRole('button', { name: 'Als neuen Kunden anlegen' });
  await create.click();
  const [firstKey] = await heldSaveKeys(page, 1);
  expect(firstKey).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('main').getByText('Der Kunde konnte nicht angelegt werden.')).toBeVisible();

  await refreshRequest(page, 'failed');
  await expect(create).toBeDisabled();
  await refreshRequest(page, 'caller');
  await create.click();
  expect(await heldSaveKeys(page, 2)).toEqual([firstKey, firstKey]);
  await page.evaluate(() => {
    window.uiContractRequestRead = 'customer';
  });
  await answerHeldWrite(page, null);
  await expect(page.getByRole('link', { name: 'Familie Imhof' })).toHaveAttribute(
    'href',
    '/kunden/contract-client',
  );
});

test('a status change whose answer is lost returns to the old status and says so', async ({ page }) => {
  await openRequest(page);
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'In Klärung setzen' }).click();
  await expect(page.getByRole('main').getByText('In Klärung', { exact: true })).toBeVisible();
  await answerHeldWrite(page, 'lost');
  await expect(page.getByRole('main').getByText('Der Status konnte nicht geändert werden.')).toBeVisible();
  await expect(page.getByRole('main').getByText('In Klärung', { exact: true })).toHaveCount(0);
});

for (const width of [375, 1280, 1920]) {
  test(`at ${width} px the request offers its next step, the caller and the way there`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openRequest(page, { stylesheet: true });
    const call = page.getByRole('link', { name: 'Ines Imhof anrufen' });
    const route = page.getByRole('link', { name: 'Route zu Lindenweg 4, 34260 Kaufungen öffnen' });
    if (width === 375) {
      await expect(call).toHaveAttribute('href', 'tel:05615550134');
      await expect(route).toHaveAttribute('href', /^geo:0,0\?q=Lindenweg%204/);
      await expect(call).toBeInViewport({ ratio: 1 });
    } else {
      await expect(call).toBeHidden();
      await expect(route).toBeHidden();
    }
    // The captured number itself calls at every width.
    await expect(page.getByRole('link', { name: '0561 555 0134' })).toHaveAttribute(
      'href',
      'tel:05615550134',
    );
    const convert = page.getByRole('button', { name: 'Umwandeln' });
    await expect(convert).toBeInViewport({ ratio: 1 });
    // An unmatched caller can become neither a Servicefall nor part of a customer's work yet.
    await expect(page.getByRole('button', { name: 'Zu Arbeit hinzufügen' })).toHaveCount(0);

    const customer = await page.getByRole('region', { name: 'Kunde', exact: true }).boundingBox();
    const details = await page.getByRole('region', { name: 'Details' }).boundingBox();
    if (!customer || !details) throw new Error('Expected both regions on screen.');
    if (width === 375) expect(details.x).toBe(customer.x);
    else expect(details.x).not.toBe(customer.x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    // On the phone every way to plan the work is as wide as the first one.
    await refreshRequest(page, 'customer');
    const widthOf = async (name: string) =>
      (await page.getByRole('button', { name, exact: true }).boundingBox())?.width;
    const first = await widthOf('Umwandeln');
    for (const name of ['Als Servicefall übernehmen', 'Zu Arbeit hinzufügen']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
      if (width === 375) expect(await widthOf(name)).toBe(first);
      else expect(await widthOf(name)).not.toBe(first);
    }
  });
}

for (const width of [375, 1280]) {
  test(`at ${width} px the request form keeps a failed save and its retry in view`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'request-capture', { stylesheet: true });
    await page.getByRole('button', { name: 'Anfrage erfassen' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('data-pattern', 'dialog');
    const header = dialog.locator('[data-pattern-region="header"]');
    await expect(header).toHaveCSS('text-align', 'left');
    await expect(header.getByRole('heading')).toHaveText('Neue Anfrage erfassen');
    await expect(dialog.locator('[data-pattern-region="actions"]')).toHaveCount(1);
    const form = dialog.locator('[data-pattern-region="body"] [data-pattern="form"]');
    await expect(form.locator('[data-pattern-region="header"]')).toHaveCount(0);
    const save = form.getByRole('button', { name: 'Anfrage erfassen' });
    const cancel = form.getByRole('button', { name: 'Abbrechen' });
    await expect(form.getByRole('heading', { name: 'Anrufer' })).toHaveCount(1);
    const actions = form.locator('[data-pattern-region="actions"]');
    await expect(dialog).toHaveAccessibleDescription(/Nur das Anliegen ist Pflicht/);
    const dock = form.locator(':scope > div:has([data-pattern-region="actions"])');
    await expect(dock).toHaveCSS('border-top-width', '1px');
    await expectDockedActions(actions);
    await expect(save).toHaveCSS('height', width === 375 ? '52px' : '36px');
    await expect(dock).toHaveCSS('padding-top', '16px');
    const { edge, line, first } = await dock.evaluate((row) => {
      const body = row.parentElement?.querySelector('[data-slot="dialog-body"]');
      const button = Array.from(row.querySelectorAll('button')).find((node) => node.getClientRects().length);
      if (!body || !button) throw new Error('Expected a scroll body and a visible action');
      body.scrollTop = 0;
      return {
        edge: body.getBoundingClientRect().bottom,
        line: row.getBoundingClientRect().top,
        first: button.getBoundingClientRect().top,
      };
    });
    expect(edge).toBeLessThanOrEqual(line);
    expect(line).toBeLessThan(first);
    const caller = form.getByRole('region', { name: 'Anrufer' });
    const top = (label: string) =>
      caller
        .getByLabel(label, { exact: true })
        .evaluate(
          (field) =>
            field.getBoundingClientRect().top - (field.closest('form')?.getBoundingClientRect().top ?? 0),
        );
    if (width === 375) {
      expect(await top('Telefon')).toBeGreaterThan(await top('Name'));
      expect(await top('Adresse')).toBeGreaterThan(await top('E-Mail'));
    } else {
      expect(await top('Telefon')).toBe(await top('Name'));
      expect(await top('Adresse')).toBe(await top('E-Mail'));
    }
    await form.getByLabel('Anliegen').fill('Warmwasser fällt aus');
    await save.click();
    await heldSaveKeys(page, 1);
    if (width === 375) await expect(cancel).toBeHidden();
    else await expect(cancel).toBeDisabled();
    await answerHeldWrite(page, 'lost');
    await expect(form.locator('[data-pattern-region="feedback"]').getByRole('alert')).toBeInViewport({
      ratio: 1,
    });
    await expect(save).toBeInViewport({ ratio: 1 });
    if (width === 1280) {
      await cancel.click();
      await expect(dialog).toBeHidden();
    }
  });
}

test('Beschreibung links to the case even without text and names photos only when present', async ({
  page,
}) => {
  await openRequest(page, { read: 'photo-case', stylesheet: true });
  const link = page.getByRole('link', { name: 'Fotos und Angaben ansehen', exact: true });
  await expect(link).toHaveAttribute('href', '/automationen/contract-case');
  const description = page
    .getByRole('main')
    .getByText('Seit heute früh kein warmes Wasser.', { exact: true });
  await expect(description).toBeVisible();
  // The failure notice moves the whole section down. The link stays on the same line below the text.
  const gap = async () =>
    (await link.evaluate((node) => node.getBoundingClientRect().top)) -
    (await description.evaluate((node) => node.getBoundingClientRect().bottom));
  const before = await gap();
  expect(before).toBeGreaterThanOrEqual(0);
  await refreshRequest(page, 'failed');
  await expect(visibleText(page, 'Die Anfrage konnte nicht aktualisiert werden')).toBeVisible();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', '/automationen/contract-case');
  await expect(description).toBeVisible();
  expect(await gap()).toBe(before);
  await refreshRequest(page, 'case-without-photos');
  await expect(page.getByRole('link', { name: 'Angaben ansehen', exact: true })).toHaveAttribute(
    'href',
    '/automationen/contract-case',
  );
  await expect(page.getByRole('main').getByText('Beschreibung', { exact: true })).toBeVisible();
  await expect(description).toHaveCount(0);
  await refreshRequest(page, 'caller');
  await expect(description).toBeVisible();
  await expect(page.getByRole('link', { name: /Angaben ansehen/ })).toHaveCount(0);
});

for (const table of ['organization_members', 'personnel_access_lifecycles', 'photo_cases'])
  test(`the link to the case leaves after a change in ${table} that ends the access`, async ({ page }) => {
    await openRequest(page, { read: 'photo-case' });
    const link = page.getByRole('link', { name: 'Fotos und Angaben ansehen', exact: true });
    await expect(link).toBeVisible();
    await page.evaluate((changed) => {
      window.uiContractRequestRead = 'caller';
      window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: changed }));
    }, table);
    await expect(link).toHaveCount(0);
  });
