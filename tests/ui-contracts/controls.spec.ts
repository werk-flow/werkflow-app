import { expect, test, type Locator, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { expectDefined } from '@/lib/testing/spec-support/expect-defined';
import { WORK_EXECUTION_LABELS, workTransitionActionLabel } from '@/lib/work-lifecycle/types';
import { LIVE_READ_HELD_ATTRIBUTE, LIVE_READ_PENDING_ATTRIBUTE } from '@/lib/ui/route-refresh-signal';
import { loadContractBundle, openContractFixture } from './open-fixture';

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
      selection !== 'lifecycle' &&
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
  'a refresh during a read waits for it, drops its result and reads exactly once after it',
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    const pendingMarker = (): Promise<string | null> =>
      page.evaluate((name) => document.documentElement.getAttribute(name), LIVE_READ_PENDING_ATTRIBUTE);
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('1');
    // Two refreshes while the first read runs: the server finishes the work it
    // started, and both refreshes join one follow-up read.
    await section.getByRole('button', { name: 'Erneut lesen', exact: true }).click();
    await section.getByRole('button', { name: 'Erneut lesen', exact: true }).click();
    await expect(section.getByLabel('Lesesignal 1', { exact: true })).toHaveText('Aktiv');
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('1');
    // The first read may predate the save behind the refresh: its result never shows.
    await section.getByRole('button', { name: 'Lesen 1 abschließen', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('Unbekannt');
    await expect(section.getByLabel('Abgebrochene Lesevorgänge', { exact: true })).toHaveText('0');
    // The view reads without a gap from the first read to the follow-up, so a settle step cannot end between them.
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Lädt');
    await expect.poll(pendingMarker).toBe('true');
    await section.getByRole('button', { name: 'Lesen 2 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Ruhend');
    await expect.poll(pendingMarker).toBeNull();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
  },
);

test(
  'a changed read input aborts the read in flight, and its late result never replaces the newer one',
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('1');
    await section.getByRole('button', { name: 'Suche ändern', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesesignal 1', { exact: true })).toHaveText('Abgebrochen');
    await section.getByRole('button', { name: 'Lesen 2 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Ruhend');
    // The aborted read for the old search still answers: it must not show.
    await section.getByRole('button', { name: 'Lesen 1 abschließen', exact: true }).click();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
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
  'a retry in the commit of a new search, before its passive effects, reads the new search',
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await expect(section.getByLabel('Lesesuche 1', { exact: true })).toHaveText('a');
    // The retry runs in a layout effect of the commit that changes the search to „b“.
    await section.getByRole('button', { name: 'Suche ändern und sofort erneut laden', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await expect(section.getByLabel('Lesesignal 1', { exact: true })).toHaveText('Abgebrochen');
    await expect(section.getByLabel('Lesesuche 2', { exact: true })).toHaveText('b');
    // The search's own refresh follows the retry's read instead of aborting it.
    await expect(section.getByLabel('Lesesignal 2', { exact: true })).toHaveText('Aktiv');
    await section.getByRole('button', { name: 'Lesen 2 abschließen', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('3');
    await expect(section.getByLabel('Lesesuche 3', { exact: true })).toHaveText('b');
  },
);

test(
  'an echo that lands before the save answers still costs its one read after the refresh',
  {
    annotation: { type: 'fixture', description: 'live-view' },
  },
  async ({ page }) => {
    const section = page.getByRole('region', { name: 'Leseaktivierung' });
    // A paused clock: the debounce stays pending until the refresh started, however long the click takes.
    await page.clock.install({ time: new Date('2026-09-08T08:00:00Z') });
    await page.clock.pauseAt(new Date('2026-09-08T08:00:01Z'));
    await section.getByRole('button', { name: 'Lesen aktivieren', exact: true }).click();
    await section.getByRole('button', { name: 'Lesen 1 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('1');
    // The echo arrives first; the refresh after the save follows inside the debounce.
    await page.evaluate(() => window.calendarContract.emit('jobs', { id: 'echo', organization_id: 'org-a' }));
    await section.getByRole('button', { name: 'Erneut lesen', exact: true }).click();
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('2');
    await page.clock.runFor(1_000);
    await section.getByRole('button', { name: 'Lesen 2 abschließen', exact: true }).click();
    // Echo first or answer first: the same two reads after the save.
    await expect(section.getByLabel('Lesevorgänge', { exact: true })).toHaveText('3');
    await section.getByRole('button', { name: 'Lesen 3 abschließen', exact: true }).click();
    await expect(section.getByLabel('Leseergebnis', { exact: true })).toHaveText('3');
    await expect(section.getByLabel('Lesezustand', { exact: true })).toHaveText('Ruhend');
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

test(
  "office lifecycle success reconciles route metadata from the action's own render, with no second client refresh and no Realtime",
  { annotation: { type: 'fixture', description: 'lifecycle' } },
  async ({ page }) => {
    const section = page.getByRole('region', {
      name: 'Arbeitsstand und Auftragsdetails',
    });
    const metadata = section.getByRole('status', { name: 'Auftragsstatus' });
    await expect(metadata).toHaveText(WORK_EXECUTION_LABELS.not_started);
    await section
      .getByRole('button', { name: workTransitionActionLabel('not_started', 'in_progress'), exact: true })
      .click();
    const dialog = page.getByRole('dialog', {
      name: workTransitionActionLabel('not_started', 'in_progress'),
      exact: true,
    });
    await dialog.getByRole('button', { name: 'Änderung speichern' }).click();
    await expect(dialog).toHaveCount(0);
    // The real card refreshes its snapshot independently of route metadata.
    await expect(
      section.getByRole('button', {
        name: workTransitionActionLabel('in_progress', 'execution_complete'),
        exact: true,
      }),
    ).toBeVisible();
    await expect(metadata).toHaveText(WORK_EXECUTION_LABELS.in_progress);
    expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(1);
    const reconciliation = await page.evaluate(() => window.uiContractServices.navigation);
    // One save is one route render: the action's response, never a client refresh after it.
    expect(reconciliation).not.toContain('refresh');
    expect(reconciliation.indexOf('action-render')).toBeGreaterThanOrEqual(0);
    expect(reconciliation.indexOf('read-work-lifecycle')).toBeGreaterThan(
      reconciliation.indexOf('action-render'),
    );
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

test('real custom controls keep the owning field names and error descriptions', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Feldeingabe' });
  for (const [name, id] of [
    ['Einsatzdatum', 'date'],
    ['Einsatzbeginn', 'time'],
  ] as const) {
    const control = section.getByRole('group', { name, exact: true });
    await expect(control).toHaveAttribute('aria-describedby', `${id}-error ${id}-description ${id}-required`);
    await expect(control).toHaveAttribute('data-invalid', 'true');
    await section.locator(`label[for="${id}"]`).click();
    await expect(control).toBeFocused();
  }
  const duration = section.getByRole('textbox', { name: 'Geplante Dauer' });
  await expect(duration).toHaveAttribute('aria-required', 'true');
  await expect(duration).toHaveAttribute('aria-invalid', 'true');
  await expect(duration).toHaveAttribute('aria-describedby', 'duration-error duration-description');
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
    const dialog = page.getByRole('dialog', { name: 'Zuweisung', exact: true });
    const save = dialog.getByRole('button', { name: 'Speichern' });
    const note = dialog.getByRole('textbox', { name: 'Notiz' });
    await save.focus();
    // When focus returns to the save button, the next control takes it in the same task,
    // as a fast click does while the return still waits for its stable frames.
    await save.evaluate(
      (button, field) => {
        button.addEventListener('focus', () => queueMicrotask(() => field.focus()), { once: true });
      },
      await note.elementHandle(),
    );
    await page.keyboard.press('Enter');
    const warning = page.getByRole('dialog', { name: 'Zuweisung prüfen' });
    await expect(warning).toBeVisible();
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

test('a row menu settles its focus in the commit that opens it, so a chosen item keeps it', async ({
  page,
}) => {
  // Styled, so focusing an item cannot scroll the page and close the menu (see the test above).
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run the styled contracts through test:ui.');
  await page.addStyleTag({ path: css });
  const section = page.getByRole('region', { name: 'Zeilenaktionen' });
  const trigger = section.getByRole('button', { name: 'Aktionen öffnen' });
  // Open and choose the second item in one task, as a fast keyboard user or a test does: no frame
  // passes between them. A focus the menu defers to a later frame would land after the choice.
  const focusedOnOpen = await trigger.evaluate(async (button) => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // React commits the click's update in a microtask, which runs before any next input event.
    await Promise.resolve();
    const focused = document.activeElement;
    const opened =
      focused?.getAttribute('role') === 'menuitem' ? (focused.textContent ?? '') : (focused?.tagName ?? '');
    const edit = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
      (item) => item.textContent === 'Bearbeiten',
    );
    edit?.focus();
    return opened;
  });
  expect(focusedOnOpen, 'the first item holds focus once the opening click commits').toBe('Markieren');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('dialog', { name: 'Eintrag bearbeiten' }),
    'Enter selects the item the user focused, not the first item',
  ).toBeVisible();
});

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

test('authoritative props settle without reporting a refresh failure', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Aktualisierung' });
  await section.getByRole('button', { name: 'Aktualisierung mit Serverantwort' }).click();
  await expect(section.getByRole('status', { name: 'Aktualisierungsstatus' })).toHaveText('Beendet');
  await expect(page.getByRole('alert').filter({ hasText: 'aktualisiert' })).toHaveCount(0);
});

test('unmount cancels an outstanding refresh without a failure banner', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Aktualisierung' });
  await section.getByRole('button', { name: 'Mit offener Aktualisierung entfernen' }).click();
  await expect(section.getByRole('status', { name: 'Ansicht vorhanden' })).toHaveText('Nein');
  await expect(section.getByRole('status', { name: 'Warten abgebrochen' })).toHaveText('Ja');
  await expect(page.getByRole('alert').filter({ hasText: 'aktualisiert' })).toHaveCount(0);
});

/**
 * werk-flow/werkflow-planning#309: the field „Datei“ is a German button that
 * opens the file chooser and shows the chosen file's name, never the browser's
 * own „Choose File No file chosen“ in the browser's language.
 */
async function chooseFileInGerman(
  page: Page,
  dialog: Locator,
  buttonText: string,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<void> {
  const button = dialog.getByRole('button', { name: `Datei ${buttonText}`, exact: true });
  await expect(button).toHaveText(buttonText);
  const chooser = page.waitForEvent('filechooser');
  await button.click();
  await (await chooser).setFiles(file);
  await expect(dialog.getByText(file.name, { exact: true })).toBeVisible();
}

test(
  'a file picker accessible name includes its field label and visible button text',
  { annotation: { type: 'fixture', description: 'personnel' } },
  async ({ page }) => {
    await page.getByTestId('personnel-lifecycle').getByRole('button', { name: 'Datei', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
    await expect(dialog.getByRole('button').filter({ hasText: 'Datei auswählen' })).toHaveAccessibleName(
      'Datei Datei auswählen',
    );
  },
);

async function uploadPersonnelContractFile(page: Page): Promise<void> {
  const section = page.getByRole('main').getByTestId('personnel-lifecycle');
  await section.getByRole('button', { name: 'Datei', exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Geschützte Personalunterlage',
    exact: true,
  });
  await chooseFileInGerman(page, dialog, 'Datei auswählen', {
    name: 'willkommen-contract.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Protected contract fixture'),
  });
  await dialog.getByRole('textbox', { name: 'Dokumentart', exact: true }).fill('Willkommensunterlage');
  await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
}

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
  'an edited personnel field drops its own message and keeps the others',
  { annotation: { type: 'fixture', description: 'personnel' } },
  async ({ page }) => {
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    await section.getByRole('button', { name: 'Datei', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
    const documentType = dialog.getByRole('textbox', { name: 'Dokumentart', exact: true });
    // Enter submits the form as the button does, and nothing incomplete is sent.
    await documentType.press('Enter');
    await expect(dialog.getByText('Bitte wähle eine Datei aus.')).toBeVisible();
    await expect(dialog.getByText('Bitte gib die Dokumentart an.')).toBeVisible();
    await documentType.fill('Arbeitsvertrag');
    await expect(dialog.getByText('Bitte gib die Dokumentart an.')).toHaveCount(0);
    await expect(dialog.getByText('Bitte wähle eine Datei aus.')).toBeVisible();
    expect(await page.evaluate(() => window.uiContractPersonnel.uploads)).toBe(0);
  },
);

test(
  'a personnel dialog on a view that failed to refresh says so and saves nothing',
  { annotation: { type: 'fixture', description: 'personnel' } },
  async ({ page }) => {
    await page.evaluate(() => {
      window.uiContractPersonnel.refuseEmploymentStep = true;
      window.uiContractPersonnel.rejectRead = true;
    });
    const section = page.getByRole('main').getByTestId('personnel-lifecycle');
    await section.getByRole('button', { name: 'Übergang erfassen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Beschäftigungsübergang erfassen', exact: true });
    const reason = dialog.getByLabel('Grund');
    await reason.fill('Kündigung liegt vor');
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(dialog.getByText('Der Personalprozess konnte nicht aktualisiert werden.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
    await expect(reason).toHaveValue('Kündigung liegt vor');
    expect(await page.evaluate(() => window.uiContractPersonnel.employmentSteps)).toEqual(['record_notice']);
    // The retried read lets the next save through again.
    await page.evaluate(() => {
      window.uiContractPersonnel.rejectRead = false;
    });
    await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    await section.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await section.getByRole('button', { name: 'Übergang erfassen', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeEnabled();
  },
);

/** Opens the record again as the given role sees it, with one long requirement and one long file name. */
async function openLongPersonnelRecord(
  page: Page,
  role: { canManage: boolean; canAdministerAccess: boolean },
  width = 'auto',
): Promise<Locator> {
  await page.addInitScript((access) => {
    window.uiContractPersonnelSetup = {
      ...access,
      snapshot: {
        plans: [
          {
            id: 'contract-plan',
            name: 'Einarbeitung',
            state: 'in_progress',
            targetStartDate: null,
            version: 1,
            requirements: [
              {
                id: 'contract-requirement',
                planId: 'contract-plan',
                requirementType: 'manual',
                title: 'Unterweisung für Arbeiten an gasführenden Leitungen und Druckbehältern bestätigen',
                description: null,
                state: 'pending',
                isRequired: true,
                blocksAccess: true,
                ownerEmployeeRecordId: null,
                dueDate: '2026-10-14',
                blockerReason: null,
                version: 1,
              },
            ],
          },
        ],
        documents: [
          {
            id: 'contract-document',
            documentId: 'contract-file',
            displayName: 'Arbeitsvertrag_unterschrieben_mit_Nachtrag_und_Zusatzvereinbarung_2026.pdf',
            documentType: 'Arbeitsvertrag',
            accessClass: 'personnel_standard',
            evidenceState: 'valid',
            validUntil: null,
            currentVersionNumber: 1,
            releasedToEmployee: false,
            deletedAt: null,
            version: 1,
          },
        ],
      },
    };
  }, role);
  // The page margin (PageBody), which the row's text actions may reach into.
  await openContractFixture(page, 'personnel', {
    stylesheet: true,
    extraCss: `body { padding: 1rem } main { width: ${width} }`,
  });
  return page.getByRole('main').getByTestId('personnel-lifecycle');
}

for (const { place, viewport, column, actionHeight } of [
  { place: 'on a phone', viewport: 375, column: 'auto', actionHeight: 44 },
  { place: 'in the narrow record column', viewport: 1280, column: '476px', actionHeight: 30 },
])
  test(`a long personnel requirement and file name stay whole, with their actions below, ${place}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport, height: 812 });
    const admin = { canManage: true, canAdministerAccess: true };
    const section = await openLongPersonnelRecord(page, admin, column);
    for (const { title, action } of [
      { title: /^Unterweisung für Arbeiten/, action: 'Erledigen' },
      { title: /^Arbeitsvertrag_unterschrieben/, action: 'Öffnen' },
    ]) {
      const row = section.getByRole('listitem').filter({ hasText: title });
      const words = row.getByText(title);
      expect(await words.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      const wordsBox = expectDefined(await words.boundingBox(), 'the title box');
      const actionBox = expectDefined(
        await row.getByRole('button', { name: action, exact: true }).boundingBox(),
        'the action box',
      );
      expect(actionBox.y).toBeGreaterThanOrEqual(wordsBox.y + wordsBox.height);
      expect(actionBox.height).toBeGreaterThanOrEqual(actionHeight);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport);
  });

for (const { role, access, offered } of [
  {
    role: 'Büro',
    access: { canManage: true, canAdministerAccess: false },
    offered: ['Anforderung', 'Erledigen', 'Erlassen', 'Abbrechen', 'Datei', 'Öffnen', 'Freigeben'],
  },
  { role: 'a reader', access: { canManage: false, canAdministerAccess: false }, offered: ['Öffnen'] },
])
  test(`the personnel process offers ${role} only the actions of that role`, async ({ page }) => {
    const section = await openLongPersonnelRecord(page, access);
    await expect(section.getByRole('button')).toHaveText(offered);
  });

test('a personnel upload offers an Admin every access class', async ({ page }) => {
  const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: true });
  await section.getByRole('button', { name: 'Datei', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
  await dialog.getByRole('combobox', { name: 'Zugriffsklasse' }).click();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText([
    /^Personalunterlage/,
    /^Nur Admin/,
    /^Gesundheitsnachweis/,
  ]);
});

test('a personnel upload shows Büro its one access class as a value and saves it', async ({ page }) => {
  const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: false });
  await section.getByRole('button', { name: 'Datei', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
  await expect(dialog.getByRole('group', { name: 'Zugriffsklasse' })).toHaveText('Personalunterlage');
  await expect(dialog.getByText('Admin und Büro; Freigabe an die betroffene Person möglich')).toBeVisible();
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await uploadPersonnelContractFile(page);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractPersonnel.uploads)).toBe(1);
  expect(await page.evaluate(() => window.uiContractPersonnel.snapshot.documents.at(-1))).toMatchObject({
    displayName: 'willkommen-contract.txt',
    accessClass: 'personnel_standard',
  });
});

/** Fills the open upload dialog with a file only Admins may see. */
async function fillAdminUpload(page: Page, dialog: Locator): Promise<void> {
  await chooseFileInGerman(page, dialog, 'Datei auswählen', {
    name: 'abmahnung-contract.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Protected contract fixture'),
  });
  await dialog.getByRole('textbox', { name: 'Dokumentart', exact: true }).fill('Abmahnung');
  await dialog.getByRole('combobox', { name: 'Zugriffsklasse' }).click();
  await page.getByRole('option', { name: /^Nur Admin/ }).click();
}

const becomeOffice = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('contract-personnel-becomes-office')));

const LOST_PERMISSION = 'Du hast keine Berechtigung für diese Aktion.';

test('a viewer who becomes Büro no longer sees an Admin file, and an Admin upload draft is dropped', async ({
  page,
}) => {
  const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: true });
  const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
  const add = section.getByRole('button', { name: 'Datei', exact: true });
  await add.click();
  await fillAdminUpload(page, dialog);
  await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
  await expect(section.getByText('abmahnung-contract.txt', { exact: true })).toBeVisible();
  await add.click();
  await fillAdminUpload(page, dialog);
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await becomeOffice(page);
  await expect(section.getByText('abmahnung-contract.txt', { exact: true })).toHaveCount(0);
  await expect(section.getByText(/^Arbeitsvertrag_unterschrieben/)).toBeVisible();
  await add.click();
  await expect(dialog.getByRole('group', { name: 'Zugriffsklasse' })).toHaveText('Personalunterlage');
  await expect(dialog.getByRole('textbox', { name: 'Dokumentart', exact: true })).toHaveValue('');
  await expect(dialog.getByText('abmahnung-contract.txt', { exact: true })).toHaveCount(0);
});

test('an upload that is refused because its viewer became Büro keeps its dialog and says so', async ({
  page,
}) => {
  const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: true });
  const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
  await section.getByRole('button', { name: 'Datei', exact: true }).click();
  await fillAdminUpload(page, dialog);
  await page.evaluate(() => {
    window.uiContractPersonnel.holdUpload = true;
    window.uiContractPersonnel.rejectUpload = true;
  });
  await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractPersonnel.releaseUpload !== null)).toBe(true);
  await becomeOffice(page);
  await page.evaluate(() => window.uiContractPersonnel.releaseUpload?.());
  await expect(dialog.getByRole('button', { name: 'Hochladen', exact: true })).toBeDisabled();
  await expect(dialog.getByText(LOST_PERMISSION)).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Zugriffsklasse' })).toHaveText('Nur Admin');
});

for (const { opener, title } of [
  { opener: 'Zugang steuern', title: 'Organisationszugang steuern' },
  { opener: 'Übergang erfassen', title: 'Beschäftigungsübergang erfassen' },
])
  test(`${title} blocks its save once the viewer became Büro`, async ({ page }) => {
    const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: true });
    await section.getByRole('button', { name: opener, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    await dialog.getByLabel('Grund').fill('Kündigung liegt vor');
    await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeEnabled();
    await becomeOffice(page);
    await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
    await expect(dialog.getByText(LOST_PERMISSION)).toBeVisible();
  });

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
