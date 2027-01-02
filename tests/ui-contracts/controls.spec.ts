import { expect, test, type Page } from '@playwright/test';
import { timeInput } from '../golden/support/steps/shared';
import { measureInteractions } from '@/lib/testing/interaction-audit/measure';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { expectDefined } from '@/lib/testing/spec-support/expect-defined';
import { LIVE_READ_HELD_ATTRIBUTE, LIVE_READ_PENDING_ATTRIBUTE } from '@/lib/ui/route-refresh-signal';
import { loadContractBundle } from './open-fixture';
import { chooseFileInGerman, uploadPersonnelContractFile } from './personnel-support';

const pageErrors = new WeakMap<Page, string[]>();

test(
  'personnel receipt confirms the accepted version without removing access to the document',
  {
    annotation: { type: 'fixture', description: 'own-personnel' },
  },
  async ({ page }) => {
    await page.getByRole('button', { name: 'Erhalt bestätigen' }).click();
    await expect(page.getByRole('alert')).toContainText('Der Erhalt der Dokumentversion wurde bestätigt.');
    await expect(page.getByRole('button', { name: 'Öffnen', exact: true })).toBeEnabled();
    expect(await page.evaluate(() => window.uiContractPersonnel.acknowledgements)).toBe(1);
  },
);

test(
  'rejected personnel receipt reports failure without a success confirmation',
  {
    annotation: { type: 'fixture', description: 'own-personnel' },
  },
  async ({ page }) => {
    await page.evaluate(() => {
      window.uiContractPersonnel.rejectAcknowledgement = true;
    });
    await page.getByRole('button', { name: 'Erhalt bestätigen' }).click();
    await expect(page.getByRole('alert')).toHaveText(
      'Die Empfangsbestätigung konnte nicht gespeichert werden.',
    );
    await expect(page.getByRole('button', { name: 'Erhalt bestätigen' })).toBeEnabled();
    expect(await page.evaluate(() => window.uiContractPersonnel.acknowledgements)).toBe(0);
  },
);

test(
  'own evidence upload shows its rejection inside the filled dialog and confirms an explicit successful retry',
  {
    annotation: { type: 'fixture', description: 'own-personnel' },
  },
  async ({ page }) => {
    await page.evaluate(() => {
      window.uiContractPersonnel.rejectUpload = true;
    });
    await page.getByRole('button', { name: 'Nachweis hochladen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' });
    await chooseFileInGerman(page, dialog, 'Nachweis auswählen', {
      name: 'nachweis.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Contract evidence'),
    });
    await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Der Nachweis konnte nicht hochgeladen werden.');
    await expect(dialog.getByLabel('Dokumentart')).toHaveValue('Krankheitsnachweis');
    expect(await page.evaluate(() => window.uiContractPersonnel.uploads)).toBe(0);
    await page.evaluate(() => {
      window.uiContractPersonnel.rejectUpload = false;
    });
    await dialog.getByRole('button', { name: 'Hochladen', exact: true }).press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Der Gesundheitsnachweis wurde hochgeladen.');
    expect(await page.evaluate(() => window.uiContractPersonnel.uploads)).toBe(1);
  },
);

test.beforeEach(async ({ page }, testInfo) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  assertWorkspaceTestLock();
  // Deliberately no product styles: this suite proves browser semantics and
  // focus behavior; the real app viewport suite owns layout and theme evidence.
  // A fulfilled localhost document gives real secure-context browser APIs
  // (including crypto.randomUUID) without starting or contacting a server.
  const fixtureUrl = 'http://localhost/ui-contracts';
  await page.route(fixtureUrl, async (route) => {
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    });
  });
  await page.goto(fixtureUrl);
  expect(await page.evaluate(() => window.isSecureContext && typeof crypto.randomUUID === 'function')).toBe(
    true,
  );
  const fixture =
    testInfo.annotations.find((annotation) => annotation.type === 'fixture')?.description ?? 'default';
  await page.evaluate((selection) => {
    if (
      selection !== 'default' &&
      selection !== 'personnel' &&
      selection !== 'own-personnel' &&
      selection !== 'live-view' &&
      selection !== 'dialog-pending'
    )
      throw new Error(`Unknown UI contract fixture: ${selection}`);
    window.uiContractFixture = selection;
  }, fixture);
  await loadContractBundle(page);
  await expect(page.getByRole('heading', { name: 'Komponentenverträge' })).toBeVisible();
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

test(
  'disabling a held live read aborts it and clears refreshing; reenabling reads fresh',
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    // The pending-read marker the lab settle step waits on stands exactly while a read runs.
    const pendingMarker = (): Promise<string | null> =>
      page.evaluate((name) => document.documentElement.getAttribute(name), LIVE_READ_PENDING_ATTRIBUTE);
    await expect.poll(pendingMarker).toBeNull();
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('1');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Lädt');
    await expect(section.getByLabel('Lesesignal 1', { exact: true })).toHaveText('Aktiv');
    await expect.poll(pendingMarker).toBe('true');
    await section.getByRole('button', { name: 'Lesen deaktivieren', exact: true }).click();
    await expect(section.getByLabel('Lesesignal 1', { exact: true })).toHaveText('Abgebrochen');
    await expect(section.getByLabel('Abgebrochene Lesevorgänge', { exact: true })).toHaveText('1');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Ruhend');
    await expect.poll(pendingMarker).toBeNull();
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesesignal 2', { exact: true })).toHaveText('Aktiv');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Lädt');
    await expect.poll(pendingMarker).toBe('true');
    await section.getByRole('button', { name: 'Lesen 2 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Ruhend');
    await expect.poll(pendingMarker).toBeNull();
    await section.getByRole('button', { name: 'Lesen 1 abschließen', exact: true }).click();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Ruhend');
  },
);

test(
  "a read for the old search that answers before the new search's passive effects never shows",
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('1');
    // Read 1 answers in the commit of the new search, before the view's passive effects.
    await section
      .getByRole('button', { name: 'Suche ändern, während das Lesen antwortet', exact: true })
      .click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('Unbekannt');
    await section.getByRole('button', { name: 'Lesen 2 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('2');
  },
);

test(
  'after a failed first read, the retry replaces a stalled event read and stays pending only for its own read',
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    await page.clock.install();
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await section.getByRole('button', { name: 'Lesen 1 fehlschlagen', exact: true }).click();
    const retry = section.getByRole('alert').getByRole('button', { name: 'Erneut versuchen', exact: true });
    await expect(retry).toBeEnabled();
    // An event's read starts in the background and never answers.
    await page.evaluate(() =>
      window.calendarContract.emit('jobs', { id: 'other', organization_id: 'org-a' }),
    );
    await page.clock.runFor(1_000);
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Lädt');
    // The person's retry is not held by that read: it replaces it.
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('3');
    await expect(section.getByLabel('Lesesignal 2', { exact: true })).toHaveText('Abgebrochen');
    await expect(retry).toBeDisabled();
    await section.getByRole('button', { name: 'Lesen 3 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('3');
    await expect(section.getByRole('alert')).toHaveCount(0);
  },
);

test(
  'an event during a read waits while a dialog is open and catches up once when it closes',
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    const heldMarker = (): Promise<string | null> =>
      page.evaluate((name) => document.documentElement.getAttribute(name), LIVE_READ_HELD_ATTRIBUTE);
    await page.clock.install();
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('1');
    // The event's debounced read joins the read in flight before the dialog opens.
    await page.evaluate(() =>
      window.calendarContract.emit('jobs', { id: 'other', organization_id: 'org-a' }),
    );
    await page.clock.runFor(1_000);
    await section.getByRole('button', { name: 'Dialog öffnen', exact: true }).click();
    await section.getByRole('button', { name: 'Lesen 1 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('1');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Ruhend');
    await expect.poll(heldMarker).toBe('true');
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('1');
    await section.getByRole('button', { name: 'Dialog schließen', exact: true }).click();
    await page.clock.runFor(1_000);
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await expect.poll(heldMarker).toBeNull();
  },
);

test(
  'a failed follow-up keeps the last data visible and stale; a newer success clears it',
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await section.getByRole('button', { name: 'Lesen 1 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('1');
    // Read 2 runs; a second refresh during it coalesces into follow-up read 3.
    await section.getByRole('button', { name: 'Erneut lesen', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await section.getByRole('button', { name: 'Erneut lesen', exact: true }).click();
    await section.getByRole('button', { name: 'Lesen 2 abschließen', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('3');
    await section.getByRole('button', { name: 'Lesen 3 fehlschlagen', exact: true }).click();
    await expect(section.getByLabel('Lesestatus', { exact: true })).toHaveText('Veraltet');
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('1');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Ruhend');
    await section.getByRole('button', { name: 'Erneut lesen', exact: true }).click();
    await section.getByRole('button', { name: 'Lesen 4 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('4');
    await expect(section.getByLabel('Lesestatus', { exact: true })).toHaveText('Aktuell');
  },
);

test('nested location Enter saves only the child and preserves the parent draft', async ({ page }) => {
  const section = page.getByRole('region', {
    name: 'Verschachtelte Lagererstellung',
    includeHidden: true,
  });
  await section.getByRole('combobox', { name: 'Lager', exact: true }).click();
  await page.getByRole('button', { name: 'Neues Lager erstellen', exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Lager erstellen',
    exact: true,
  });
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Werkstatt');
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(section.getByRole('status', { name: 'Artikel gespeichert' })).toHaveText('0');
  await expect(section.getByRole('status', { name: 'Übernommenes Lager' })).toHaveText('contract-location');
  await expect(section.getByRole('textbox', { name: 'Artikelbezeichnung' })).toHaveValue('Ventil');
  expect(await page.evaluate(() => window.uiContractServices.createdLocations)).toEqual(['Werkstatt']);
  await section.getByRole('textbox', { name: 'Artikelbezeichnung' }).press('Enter');
  await expect(section.getByRole('status', { name: 'Artikel gespeichert' })).toHaveText('1');
});

test('dropdown positions immediately, survives parent updates and restores keyboard focus', async ({
  page,
}) => {
  // The modal portal hides its sibling region from the accessibility tree while open.
  const section = page.getByRole('region', {
    name: 'Dropdown-Menü',
    includeHidden: true,
  });
  const trigger = section.getByRole('button', {
    name: 'Projektaktionen testen',
  });
  const menu = page.getByRole('menu');
  const refresh = menu.getByRole('menuitem', { name: 'Ansicht aktualisieren' });
  const apply = menu.getByRole('menuitem', { name: 'Markierung übernehmen' });

  await trigger.click();
  await expect(menu).toBeInViewport({ timeout: 3_000 });
  await expect(refresh).toBeInViewport({ timeout: 3_000 });
  await refresh.click();
  await expect(section.locator('output[aria-label="Ansichtsrevision"]')).toHaveText('1');
  await expect(menu).toBeInViewport({ timeout: 3_000 });
  await expect(apply).toBeInViewport({ timeout: 3_000 });
  await apply.click();
  await expect(menu).toBeHidden();
  await expect(section.getByRole('status', { name: 'Menüergebnis' })).toHaveText('Übernommen');
  await expect(trigger).toBeFocused();

  await trigger.press('ArrowDown');
  await expect(menu).toBeInViewport({ timeout: 3_000 });
  await expect(refresh).toBeFocused();
  await page.keyboard.press('End');
  await expect(apply).toBeFocused();
  await expect(apply).toBeInViewport({ timeout: 3_000 });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const failure of ['returned', 'thrown'] as const) {
  test(`payment ${failure} failure stays visible and permits retry`, async ({ page }) => {
    await page.evaluate((mode) => {
      window.uiContractServices.paymentFailure = mode;
    }, failure);
    const section = page.getByRole('region', { name: 'Zahlung', exact: true });
    const button = section.getByRole('button', {
      name: 'Weiter zur Zahlung',
    });
    await button.click();
    await expect(section.getByRole('alert')).toBeVisible();
    await expect(button).toBeEnabled();
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  });

  for (const [region, name] of [
    ['Abmeldung', 'Sitzung beenden'],
    ['Einladungswechsel', 'Abmelden & anmelden'],
  ] as const) {
    test(`${region} ${failure} auth failure stays visible without navigating`, async ({ page }) => {
      await page.evaluate((mode) => {
        window.uiContractServices.authFailure = mode;
      }, failure);
      const priorUrl = page.url();
      const button = page
        .getByRole('region', { name: region, exact: true })
        .getByRole('button', { name, exact: true });
      const failureAlert = page.getByRole('alert').filter({ hasText: 'Die Abmeldung konnte nicht' });
      await expect(failureAlert).toHaveCount(0);
      await button.click();
      await expect(failureAlert).toBeVisible();
      await expect(button).toBeEnabled();
      expect(page.url()).toBe(priorUrl);
      expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
      expect(await page.evaluate(() => window.uiContractServices.callbackCalls)).toBe(0);
    });
  }
}

test('a failed session callback reports failure and permits retry without navigation', async ({ page }) => {
  await page.evaluate(() => {
    window.uiContractServices.authFailure = 'none';
    window.uiContractServices.callbackFailure = true;
  });
  const button = page.getByRole('button', {
    name: 'Sitzung beenden',
    exact: true,
  });
  const failureAlert = page.getByRole('alert').filter({ hasText: 'Die Abmeldung konnte nicht' });
  await expect(failureAlert).toHaveCount(0);
  await button.click();
  await expect(failureAlert).toBeVisible();
  await expect(button).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  expect(await page.evaluate(() => window.uiContractServices.callbackCalls)).toBe(1);
});

test('single choice supports keyboard filtering, selection, none and focus restoration', async ({ page }) => {
  const section = page.getByRole('region', {
    name: 'Einzelauswahl',
    exact: true,
  });
  const trigger = section.getByRole('combobox', {
    name: 'Verantwortliche Person',
  });
  await expect(trigger).not.toHaveAttribute('aria-controls');
  await trigger.focus();
  await trigger.press('ArrowDown');
  const search = page.getByRole('textbox', {
    name: 'Person suchen',
    exact: true,
  });
  await expect(search).toBeFocused();
  await search.fill('Bernd');
  const list = page.getByRole('listbox', { name: 'Verantwortliche Person' });
  await expect(trigger).toHaveAttribute(
    'aria-controls',
    expectDefined(await list.getAttribute('id'), 'the id of the listbox'),
  );
  await expect(list.getByRole('option')).toHaveCount(2);
  await search.press('ArrowDown');
  await expect(list.getByRole('option', { name: 'Keine Auswahl' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(list.getByRole('option', { name: 'Bernd Schmidt' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(trigger).toBeFocused();
  await expect(trigger).not.toHaveAttribute('aria-controls');
  await expect(section.getByRole('status', { name: 'Gewählte Person' })).toHaveText('bernd');
  await trigger.click();
  await expect(search).toBeFocused();
  await search.press('ArrowDown');
  await expect(list.getByRole('option', { name: 'Keine Auswahl' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(section.getByRole('status', { name: 'Gewählte Person' })).toHaveText('Keine');
});

test('empty search and clear have accessible names; inline create remains keyboard reachable', async ({
  page,
}) => {
  const section = page.getByRole('region', {
    name: 'Einzelauswahl',
    exact: true,
  });
  await section.getByRole('combobox').click();
  const search = page.getByRole('textbox', {
    name: 'Person suchen',
    exact: true,
  });
  await search.fill('Kein Treffer');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await search.press('Tab');
  await expect(page.getByRole('button', { name: 'Suche leeren' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await search.press('Tab');
  await expect(page.getByRole('button', { name: 'Person anlegen' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(section.getByRole('status', { name: 'Person angelegt' })).toHaveText('Ja');
});

test('multi choice announces selected options and supports Space, arrows, Home and clear', async ({
  page,
}) => {
  const section = page.getByRole('region', {
    name: 'Mehrfachauswahl',
    exact: true,
  });
  const trigger = section.getByRole('combobox', { name: 'Team', exact: true });
  await expect(trigger).not.toHaveAttribute('aria-controls');
  await trigger.click();
  const search = page.getByRole('textbox', { name: 'Team durchsuchen' });
  const list = page.getByRole('listbox', { name: 'Team', exact: true });
  await expect(trigger).toHaveAttribute(
    'aria-controls',
    expectDefined(await list.getAttribute('id'), 'the id of the listbox'),
  );
  await expect(list).toHaveAttribute('aria-multiselectable', 'true');
  await search.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(list.getByRole('option', { name: 'Anna Müller' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(list.getByRole('option', { name: 'Bernd Schmidt' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(list.getByRole('option', { name: 'Anna Müller' })).toBeFocused();
  await page.getByRole('button', { name: 'Auswahl leeren', exact: true }).click();
  await expect(section.getByRole('status', { name: 'Gewähltes Team' })).toHaveText('Keine');
  await search.focus();
  await search.press('Tab');
  await expect(section.getByRole('button', { name: 'Nach der Mehrfachauswahl' })).toBeFocused();
});

test.describe('phone time entry', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });

  const hours = { position: { x: 24, y: 18 } };
  const minutes = { position: { x: 68, y: 18 } };
  const time = (page: Page) =>
    page.getByRole('region', { name: 'Feldeingabe' }).locator('div:has(> [data-segment="hours"])');

  test.beforeEach(async ({ page }) => {
    const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
    if (!css) throw new Error('Run the styled contracts through test:ui.');
    await page.addStyleTag({ path: css });
  });

  test('a label tap focuses the field and starts a time at hours', async ({ page }) => {
    const section = page.getByRole('region', { name: 'Feldeingabe' });
    await section.locator('label[for="date"]').tap();
    await expect(section.getByRole('group', { name: 'Einsatzdatum', exact: true })).toBeFocused();
    const label = section.locator('label[for="time"]');
    const box = expectDefined(await label.boundingBox(), 'the time label');
    await label.tap({ position: { x: box.width - 8, y: box.height / 2 } });
    const input = timeInput(section, 'Einsatzbeginn');
    await expect(input).toBeFocused();
    await page.keyboard.type('0730');
    await expect(input).toHaveValue('07:30');
  });

  test('both full-height targets focus a numeric editor and four digits fill the time', async ({ page }) => {
    const field = time(page);
    const input = timeInput(page, 'Einsatzbeginn');
    const box = expectDefined(await field.boundingBox(), 'the time field');
    // Safari needs focus inside the gesture. A later focus would also pass toBeFocused().
    const taps = await field.evaluateHandle((frame) => {
      const focused: boolean[] = [];
      document.addEventListener('click', (event) => {
        const editor = frame.querySelector('input:focus:enabled:read-write[inputmode="numeric"]');
        focused.push(editor instanceof HTMLInputElement && editor.type === 'text' && event.target === editor);
      });
      return focused;
    });
    await field.tap({ position: { x: 8, y: 2 } });
    expect(await taps.jsonValue()).toEqual([true]);
    await expect(input).toBeFocused();
    expect(await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(
      16,
    );
    await page.keyboard.type('0005');
    await expect(field).toHaveText('00:05');
    await input.blur();
    await field.tap({ position: { x: box.width - 8, y: box.height - 2 } });
    expect(await taps.jsonValue()).toEqual([true, true]);
    await expect(input).toBeFocused();
    await page.keyboard.type('48');
    await expect(field).toHaveText('00:48');
    await page.setViewportSize({ width: 820, height: 375 });
    await expect(input).toHaveCSS('font-size', '16px');
  });

  test('text and deletion without keydown edit the chosen part, including a pasted time', async ({
    page,
  }) => {
    const field = time(page);
    await field.tap(hours);
    await page.keyboard.insertText('0');
    await page.keyboard.insertText('1');
    await page.keyboard.insertText('35');
    await expect(field).toHaveText('01:35');
    await page.evaluate(() => document.execCommand('delete'));
    await expect(field).toHaveText('01:00');
    await page.keyboard.press('ControlOrMeta+a');
    await page.context().grantPermissions(['clipboard-write']);
    await page.evaluate(() => navigator.clipboard.writeText('23:59'));
    await page.keyboard.press('ControlOrMeta+v');
    await expect(field).toHaveText('23:59');
    await field.tap(hours);
    await page.keyboard.insertText('2');
    await page.keyboard.insertText('1:30');
    await expect(field).toHaveText('01:30');

    // Some phone keyboards preview a digit before committing the entire composition.
    await field.tap(hours);
    const keyboard = await page.context().newCDPSession(page);
    await keyboard.send('Input.imeSetComposition', { text: '1', selectionStart: 1, selectionEnd: 1 });
    await keyboard.send('Input.insertText', { text: '12' });
    await expect(field).toHaveText('12:30');
    const changes = page.getByLabel('Zeitänderungen');
    const before = Number(await changes.textContent());
    await keyboard.send('Input.imeSetComposition', { text: '4', selectionStart: 1, selectionEnd: 1 });
    await expect(field).toHaveText('12:04');
    await expect(changes).toHaveText(String(before));
    await page.getByRole('button', { name: 'Zeit übernehmen' }).tap();
    await expect(page.getByLabel('Gespeicherte Zeit')).toHaveText('12:04');
    await expect(changes).toHaveText(String(before + 1));
  });

  for (const start of ['hours', 'minutes']) {
    for (const order of ['before', 'after']) {
      test(`switching from ${start} ${order} composition ends keeps the edit on its original part`, async ({
        page,
      }) => {
        const field = time(page);
        const fromHours = start === 'hours';
        const target = fromHours ? minutes : hours;
        await field.tap(fromHours ? hours : minutes);
        const keyboard = await page.context().newCDPSession(page);
        await keyboard.send('Input.imeSetComposition', { text: '12', selectionStart: 2, selectionEnd: 2 });
        const expected = fromHours ? '12:00' : '08:12';
        await expect(field).toHaveText(expected);
        if (order === 'before') await field.tap(target);
        await keyboard.send('Input.insertText', { text: '12' });
        if (order === 'after') await field.tap(target);
        await expect(field).toHaveText(expected);
        await expect(page.getByLabel('Zeitänderungen')).toHaveText('1');
        await page.keyboard.type('4');
        await expect(field).toHaveText(fromHours ? '12:04' : '04:12');
      });
    }
  }

  test('Enter during composition does not save the previous job time', async ({ page }) => {
    const input = timeInput(page, 'Auftragszeit');
    const saved = page.getByLabel('Gespeicherte Auftragszeit');
    await input.tap(hours);
    await page.keyboard.type('12');
    const keyboard = await page.context().newCDPSession(page);
    await keyboard.send('Input.imeSetComposition', { text: '4', selectionStart: 1, selectionEnd: 1 });
    const enters = await page.evaluateHandle(() => {
      const keys: string[] = [];
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') keys.push(event.key);
      });
      return keys;
    });
    await page.keyboard.press('Enter');
    await expect(saved).toBeEmpty();
    expect(await enters.jsonValue()).toEqual([]);
    await keyboard.send('Input.insertText', { text: '4' });
    await page.keyboard.press('Enter');
    await expect(saved).toHaveText('12:04');
  });

  test('a fresh digit replaces the selected part and completed digits start a new part', async ({ page }) => {
    const field = time(page);
    await field.tap(hours);
    await page.keyboard.type('0204');
    await expect(field).toHaveText('02:04');
    await field.tap(hours);
    await page.keyboard.type('1');
    await expect(field).toHaveText('01:04');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('37');
    await expect(field).toHaveText('03:07');
    await page.keyboard.type('15');
    await expect(field).toHaveText('03:15');
    await field.tap(minutes);
    await page.keyboard.type('012');
    await expect(field).toHaveText('03:02');
  });

  test('mouse and arrows edit the named field, Tab leaves after minutes and Enter submits', async ({
    page,
  }) => {
    const field = time(page);
    await field.evaluate((frame) => frame.setAttribute('data-field-worker', ''));
    const audit = { role: 'employee', id: 'time', width: 375, scheme: 'light' };
    expect(await measureInteractions(page, audit, field.locator('..'))).toEqual([]);
    await field.click(minutes);
    await page.keyboard.press('ArrowDown');
    await expect(field).toHaveText('08:59');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowUp');
    await expect(field).toHaveText('09:00');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Zeit übernehmen' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    const editor = timeInput(page, 'Einsatzbeginn');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveAccessibleDescription(/Uhrzeit prüfen.*Berliner Ortszeit.*Pflichtfeld/);
    await expect(field).toHaveAttribute('data-invalid', 'true');
    await expect(editor).toHaveAttribute('aria-invalid', 'true');
    await expect(editor).toHaveAttribute('aria-required', 'true');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('25');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Gespeicherte Zeit')).toHaveText('09:25');
  });
});

test('row action selection restores its trigger without stealing a newly opened dialog focus', async ({
  page,
}) => {
  // Unstyled, the portaled menu falls below the fold, and focusing its first item scrolls the
  // page and closes it. The app stylesheet keeps it fixed beside its trigger, as in the product.
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run the styled contracts through test:ui.');
  await page.addStyleTag({ path: css });
  const section = page.getByRole('region', { name: 'Zeilenaktionen' });
  const trigger = section.getByRole('button', { name: 'Aktionen öffnen' });
  await expect(trigger, 'list results must expose the row menu as a registry button').toHaveAttribute(
    'data-slot',
    'button',
  );
  await trigger.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Markieren' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Markieren' }).click();
  await expect(trigger).toBeFocused();
  await expect(section.getByRole('status', { name: 'Aktionsergebnis' })).toHaveText('Markiert');
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Eintrag bearbeiten' }).getByRole('textbox', { name: 'Bezeichnung' }),
  ).toBeFocused();
});

test(
  'a dialog with a running request refuses Escape, outside clicks and its close controls until the answer',
  { annotation: { type: 'fixture', description: 'dialog-pending' } },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Laufende Anfrage' });
    const saved = section.getByRole('status', { name: 'Gespeicherte Anfragen' });
    await section.getByRole('button', { name: 'Formular öffnen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Formular mit Anfrage' });
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await expect(dialog).toBeVisible();
    // The refusal is observable, so a settle step can wait on it instead of on time.
    await expect(dialog).toHaveAttribute('aria-busy', 'true');
    await expect(dialog).toHaveAttribute('data-pending', 'true');
    await expect(dialog.getByRole('button', { name: 'Schließen' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();

    // A failed request leaves the dialog open with its error and dismissible again.
    await dialog.getByRole('button', { name: 'Antwort: Fehler' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Speichern fehlgeschlagen.');
    await expect(dialog).not.toHaveAttribute('aria-busy');
    await expect(dialog).not.toHaveAttribute('data-pending');
    await expect(dialog.getByRole('button', { name: 'Schließen' })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(saved).toHaveText('0');

    // The owner's success path closes the dialog that was pending until then.
    await section.getByRole('button', { name: 'Formular öffnen' }).click();
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog.getByRole('button', { name: 'Schließen' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Antwort: Erfolg' }).click();
    await expect(dialog).toBeHidden();
    await expect(saved).toHaveText('1');

    const confirmation = page.getByRole('alertdialog', { name: 'Bestätigung mit Anfrage' });
    await section.getByRole('button', { name: 'Bestätigung öffnen' }).click();
    await confirmation.getByRole('button', { name: 'Löschen' }).click();
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toHaveAttribute('aria-busy', 'true');
    await expect(confirmation).toHaveAttribute('data-pending', 'true');
    await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    await confirmation.getByRole('button', { name: 'Antwort: Fehler' }).click();
    await expect(confirmation.getByRole('alert')).toHaveText('Speichern fehlgeschlagen.');
    await expect(confirmation).not.toHaveAttribute('data-pending');
    await confirmation.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(confirmation).toBeHidden();

    await section.getByRole('button', { name: 'Bestätigung öffnen' }).click();
    await confirmation.getByRole('button', { name: 'Löschen' }).click();
    await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    await confirmation.getByRole('button', { name: 'Antwort: Erfolg' }).click();
    await expect(confirmation).toBeHidden();
    await expect(saved).toHaveText('2');
  },
);

test(
  'a dialog, a confirmation and a sheet opened from state keep Tab inside and return focus to their opener on Escape',
  { annotation: { type: 'fixture', description: 'dialog-pending' } },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Laufende Anfrage' });
    const layers = [
      { opener: 'Formular öffnen', layer: page.getByRole('dialog', { name: 'Formular mit Anfrage' }) },
      {
        opener: 'Bestätigung öffnen',
        layer: page.getByRole('alertdialog', { name: 'Bestätigung mit Anfrage' }),
      },
      { opener: 'Filter öffnen', layer: page.getByRole('dialog', { name: 'Filter' }) },
    ];
    for (const { opener, layer } of layers) {
      const trigger = section.getByRole('button', { name: opener });
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(layer).toBeVisible();
      await expect.poll(() => layer.evaluate((root) => root.contains(document.activeElement))).toBe(true);
      for (let press = 0; press < 6; press += 1) {
        await page.keyboard.press('Tab');
        expect(
          await layer.evaluate((root) => root.contains(document.activeElement)),
          `${opener}: Tab ${press + 1}`,
        ).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(layer).toBeHidden();
      // Radix returns focus only to its own trigger; the registry returns it to the opening control.
      await expect(trigger).toBeFocused();
    }
  },
);

test(
  'a warning that opens after a save returns focus to the save button on Escape',
  { annotation: { type: 'fixture', description: 'dialog-pending' } },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Laufende Anfrage' });
    await section.getByRole('button', { name: 'Zuweisung öffnen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Zuweisung', exact: true });
    const save = dialog.getByRole('button', { name: 'Speichern' });
    await save.focus();
    await page.keyboard.press('Enter');
    const warning = page.getByRole('dialog', { name: 'Zuweisung prüfen' });
    await expect(warning).toBeVisible();
    await expect.poll(() => warning.evaluate((root) => root.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(warning).toBeHidden();
    await expect(save).toBeFocused();
  },
);

test(
  'a control focused in the parent dialog right after a nested dialog closes keeps focus',
  { annotation: { type: 'fixture', description: 'dialog-pending' } },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Laufende Anfrage' });
    await section.getByRole('button', { name: 'Zuweisung öffnen' }).click();
    // The open warning hides the parent dialog from assistive technology; the listener goes on then.
    const dialog = page.getByRole('dialog', { name: 'Zuweisung', exact: true, includeHidden: true });
    const save = dialog.getByRole('button', { name: 'Speichern', includeHidden: true });
    const note = dialog.getByRole('textbox', { name: 'Notiz', includeHidden: true });
    await save.focus();
    await page.keyboard.press('Enter');
    const warning = page.getByRole('dialog', { name: 'Zuweisung prüfen' });
    await expect(warning).toBeVisible();
    await expect.poll(() => warning.evaluate((root) => root.contains(document.activeElement))).toBe(true);
    // When focus returns to the save button, the next control takes it in the same task,
    // as a fast click does while the return still waits for its stable frames.
    // Only from here on: the end of the save gives the button the focus once before the warning opens.
    await save.evaluate(
      (button, field) => {
        button.addEventListener('focus', () => queueMicrotask(() => field.focus()), { once: true });
      },
      await note.elementHandle(),
    );
    await page.keyboard.press('Escape');
    await expect(warning).toBeHidden();
    // The return holds its target for three frames before it ends; six frames outlast it.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let frames = 0;
          const tick = (): void => {
            frames += 1;
            if (frames >= 6) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    await expect(note).toBeFocused();
  },
);

test('a scroll that leaves the row menu trigger in place keeps the menu open', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Zeilenaktionen' });
  const trigger = section.getByRole('button', { name: 'Aktionen öffnen' });
  await trigger.click();
  await expect(page.getByRole('menuitem', { name: 'Markieren' })).toBeFocused();
  // The scroll event of a scroll that ended before the click, as after a sideways table scroll.
  await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('menuitem', { name: 'Markieren' })).toBeVisible();
  // A scroll that moves the trigger away from the placed menu closes it.
  await trigger.evaluate((button) => {
    button.style.marginTop = '48px';
    document.dispatchEvent(new Event('scroll'));
  });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.evaluate((button) => {
    button.style.marginTop = '';
  });
});

test('Tab and ShiftTab leave a row menu at the adjacent page control', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Zeilenaktionen' });
  const trigger = section.getByRole('button', { name: 'Aktionen öffnen' });
  await trigger.click();
  await expect(page.getByRole('menuitem', { name: 'Markieren' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(section.getByRole('button', { name: 'Nach den Aktionen' })).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.click();
  await expect(page.getByRole('menuitem', { name: 'Markieren' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(section.getByRole('button', { name: 'Vor den Aktionen' })).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('a lost authoritative refresh ends pending with a visible failure', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Aktualisierung' });
  await section.getByRole('button', { name: 'Auf Aktualisierung warten' }).click();
  await expect(section.getByRole('status', { name: 'Aktualisierungsstatus' })).toHaveText('Beendet');
  await expect(page.getByRole('alert').filter({ hasText: 'aktualisiert' })).toBeVisible();
});

test(
  'personnel upload reads its saved document despite unchanged route props and no Realtime',
  {
    annotation: { type: 'fixture', description: 'personnel' },
  },
  async ({ page }) => {
    await uploadPersonnelContractFile(page);
    await expect(
      page.getByRole('dialog', {
        name: 'Geschützte Personalunterlage',
        exact: true,
      }),
    ).toHaveCount(0);
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    await expect(section.getByText('willkommen-contract.txt', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.uiContractPersonnel.uploads)).toBe(1);
    expect(await page.evaluate(() => window.uiContractPersonnel.reads)).toBeGreaterThan(0);
  },
);

test(
  'personnel upload distinguishes a failed reconciliation from accepted persistence and retries the read',
  {
    annotation: { type: 'fixture', description: 'personnel' },
  },
  async ({ page }) => {
    await page.evaluate(() => {
      window.uiContractPersonnel.rejectRead = true;
    });
    await uploadPersonnelContractFile(page);
    await expect(
      page.getByRole('dialog', {
        name: 'Geschützte Personalunterlage',
        exact: true,
      }),
    ).toHaveCount(0);
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    await expect(section.getByRole('alert')).toContainText('konnte nicht aktualisiert werden');
    await expect(section.getByRole('button', { name: 'Datei', exact: true })).toBeDisabled();
    expect(await page.evaluate(() => window.uiContractPersonnel.uploads)).toBe(1);
    await page.evaluate(() => {
      window.uiContractPersonnel.rejectRead = false;
    });
    await section.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await expect(section.getByText('willkommen-contract.txt', { exact: true })).toBeVisible();
    await expect(section.getByRole('alert')).toHaveCount(0);
    await expect(section.getByRole('button', { name: 'Datei', exact: true })).toBeEnabled();
    expect(await page.evaluate(() => window.uiContractPersonnel.uploads)).toBe(1);
  },
);

test(
  'personnel transition dialogs offer only the steps that fit, preselect the first and say what each does',
  {
    annotation: { type: 'fixture', description: 'personnel' },
  },
  async ({ page }) => {
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    const dialogs = [
      {
        opener: 'Zugang steuern',
        title: 'Organisationszugang steuern',
        steps: ['Sofort sperren', 'Sperre planen', 'Zugang beenden', 'Jetzt aktivieren'],
        effect: 'Vorübergehend: Die Person kann sich ab sofort nicht mehr anmelden',
      },
      {
        opener: 'Übergang erfassen',
        title: 'Beschäftigungsübergang erfassen',
        steps: ['Austritt vormerken', 'Austritt planen', 'Austritt festhalten', 'Inaktiv setzen'],
        effect: 'Die Kündigung liegt vor, das Austrittsdatum steht aber noch nicht fest',
      },
    ];
    for (const { opener, title, steps, effect } of dialogs) {
      await section.getByRole('button', { name: opener, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      const stepSelect = dialog.getByRole('combobox', { name: 'Übergang' });
      await expect(stepSelect).toContainText(expectDefined(steps[0], 'the first step'));
      await expect(dialog.getByText(effect)).toBeVisible();
      await stepSelect.click();
      const options = page.getByRole('listbox').getByRole('option');
      // Each option names its step and its effect sentence in full, in the order the state allows.
      await expect(options).toHaveText(steps.map((step) => new RegExp(`^${step}\\S.{20,}$`)));
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
  },
);

test(
  'the personnel record of a deleted login says why it offers no access step',
  {
    annotation: { type: 'fixture', description: 'personnel' },
  },
  async ({ page }) => {
    await page.evaluate(() => {
      window.uiContractPersonnel.snapshot.steps.access = [];
    });
    await uploadPersonnelContractFile(page);
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    await expect(section.getByText('Die Person hat ihr WerkFlow-Konto gelöscht.')).toBeVisible();
    await expect(section.getByRole('button', { name: 'Zugang steuern', exact: true })).toHaveCount(0);
    await expect(section.getByRole('button', { name: 'Übergang erfassen', exact: true })).toBeEnabled();
  },
);

test(
  'a personnel step refuses a year before 1900 at its date and sends nothing',
  {
    annotation: { type: 'fixture', description: 'personnel' },
  },
  async ({ page }) => {
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    await section.getByRole('button', { name: 'Übergang erfassen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Beschäftigungsübergang erfassen', exact: true });
    // „Austritt vormerken“ takes effect today or earlier, so its own date rule lets the year 202 pass.
    await expect(dialog.getByRole('combobox', { name: 'Übergang' })).toContainText('Austritt vormerken');
    await dialog.getByLabel('Grund').fill('Kündigung liegt vor');
    const day = dialog.getByRole('group', { name: 'Wirksam am' });
    await day.focus();
    await page.keyboard.type('1511202');
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(dialog.getByText('Bitte wähle ein gültiges Datum.')).toBeVisible();
    await expect(day).toContainText('15.11.0202');
    await expect(day).toBeFocused();
    expect(await page.evaluate(() => window.uiContractPersonnel.employmentSteps)).toEqual([]);
  },
);

test(
  'a personnel step that a refresh took away is cleared and never saved as another step',
  {
    annotation: { type: 'fixture', description: 'personnel' },
  },
  async ({ page }) => {
    await page.evaluate(() => {
      window.uiContractPersonnel.refuseEmploymentStep = true;
    });
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    await section.getByRole('button', { name: 'Übergang erfassen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Beschäftigungsübergang erfassen', exact: true });
    const stepSelect = dialog.getByRole('combobox', { name: 'Übergang' });
    await expect(stepSelect).toContainText('Austritt vormerken');
    await dialog.getByLabel('Grund').fill('Kündigung liegt vor');
    const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
    await save.click();
    // The refusal reloads the view; the person has exited meanwhile, so „Austritt vormerken“ no longer fits.
    await expect(dialog.getByRole('alert')).toContainText('passt nicht mehr zum aktuellen Stand');
    await expect(stepSelect).not.toContainText('Austritt vormerken');
    await expect(stepSelect).not.toContainText('Beschäftigung reaktivieren');
    await expect(dialog.getByLabel('Grund')).toHaveValue('Kündigung liegt vor');
    // A second save sends no step: it asks for one and focuses the field.
    await save.click();
    await expect(dialog.getByText('Bitte wähle einen Übergang.')).toBeVisible();
    await expect(stepSelect).toBeFocused();
    await expect(save).toBeEnabled();
    expect(await page.evaluate(() => window.uiContractPersonnel.employmentSteps)).toEqual(['record_notice']);
    // Only a step the admin picks again is saved.
    await stepSelect.click();
    await page
      .getByRole('listbox')
      .getByRole('option', { name: /^Beschäftigung reaktivieren/ })
      .click();
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.uiContractPersonnel.employmentSteps)).toEqual([
      'record_notice',
      'reactivate',
    ]);
  },
);

test(
  'personnel upload rejection keeps the dialog open without a successful save or reconciliation read',
  {
    annotation: { type: 'fixture', description: 'personnel' },
  },
  async ({ page }) => {
    await page.evaluate(() => {
      window.uiContractPersonnel.rejectUpload = true;
    });
    await uploadPersonnelContractFile(page);
    const dialog = page.getByRole('dialog', {
      name: 'Geschützte Personalunterlage',
      exact: true,
    });
    await expect(dialog.getByRole('alert')).toHaveText('Du hast keine Berechtigung für diese Aktion.');
    await expect(dialog.getByRole('button', { name: 'Hochladen', exact: true })).toBeEnabled();
    expect(
      await page.evaluate(() => ({
        uploads: window.uiContractPersonnel.uploads,
        reads: window.uiContractPersonnel.reads,
      })),
    ).toEqual({ uploads: 0, reads: 0 });
    // Another access class answers the refusal.
    await dialog.getByRole('combobox', { name: 'Zugriffsklasse' }).click();
    await page.getByRole('option', { name: /^Nur Admin/ }).click();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
  },
);

test(
  'personnel upload settlement shows progress without blocking an unrelated dialog',
  { annotation: { type: 'fixture', description: 'personnel' } },
  async ({ page }) => {
    await page.evaluate(() => {
      window.uiContractPersonnel.holdRead = true;
    });
    await uploadPersonnelContractFile(page);
    await expect(
      page.getByRole('dialog', {
        name: 'Geschützte Personalunterlage',
        exact: true,
      }),
    ).toHaveCount(0);
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    await expect(
      section.getByRole('status', {
        name: 'Personalprozess wird aktualisiert',
        exact: true,
      }),
    ).toBeVisible();
    const access = section.getByRole('button', {
      name: 'Zugang steuern',
      exact: true,
    });
    await expect(access).toBeEnabled();
    await access.click();
    const dialog = page.getByRole('dialog', {
      name: 'Organisationszugang steuern',
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await page.evaluate(() => {
      const release = window.uiContractPersonnel.releaseRead;
      if (!release) throw new Error('The authoritative personnel read was not held.');
      release();
    });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    await expect(section.getByText('willkommen-contract.txt', { exact: true })).toBeVisible();
    await expect(
      section.getByRole('status', {
        name: 'Personalprozess wird aktualisiert',
        exact: true,
      }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => ({
        uploads: window.uiContractPersonnel.uploads,
        reads: window.uiContractPersonnel.reads,
      })),
    ).toEqual({ uploads: 1, reads: 1 });
  },
);
