import { expect, test, type Locator, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { appFonts } from './app-fonts';
import { loadContractBundle, openContractFixture } from './open-fixture';

// Support's triage of a report (docs/features/problem-reports.md, "Triage"
// and "Original"): a save shows its pending state in the first frame, sends
// only the changed fields and confirms only after the server accepted it; a
// refusal and a failed request keep what was typed and say what happened;
// unsaved fields survive the refresh that „Original öffnen“ starts; a
// failed opening shows nothing of the original; a save refused because
// someone else changed the field keeps the input, shows what is saved and
// saves over it on the next press; and a report shows its scrubbed context,
// or says in words that no text is left.

const ANSWER = 'Behoben, ab morgen live.';
const ORIGINAL = 'Bei Familie Beispiel speichert der Auftrag nicht.';
const REQUEST_FAILED = 'Das hat gerade nicht geklappt. Prüfe deine Verbindung und versuche es erneut.';
const SAVED = 'Gespeichert. Die Person sieht es in „Meine Meldungen“.';
const CONFLICT =
  'Jemand anderes hat diese Meldung inzwischen geändert. Unter deinen Eingaben steht, was jetzt gespeichert ist. Drücke noch einmal auf „Speichern“, wenn deine Eingaben es ersetzen sollen.';

test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  const fixtureUrl = 'http://localhost/ui-contracts';
  await page.route(fixtureUrl, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(fixtureUrl);
  await page.evaluate(() => {
    window.uiContractFixture = 'support-triage';
  });
  await loadContractBundle(page);
  await expect(page.getByRole('heading', { name: 'Komponentenverträge' })).toBeVisible();
});

const answerField = (page: Page): Locator =>
  page.getByRole('textbox', { name: 'Antwort an die Person', exact: true });
const saveButton = (page: Page): Locator => page.getByRole('button', { name: 'Speichern', exact: true });
const openOriginalButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Original öffnen', exact: true });
/** The banner that confirms a save; a field's own error is an alert too, so the text decides. */
const savedBanner = (page: Page): Locator => page.getByRole('alert').filter({ hasText: SAVED });

async function answerOpenSave(page: Page, refusal: string | null): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  await page.evaluate((code) => window.uiContractWrites.answer?.(code), refusal);
}

test('a save shows its pending state in the first frame, sends only the changed field and confirms after the answer', async ({
  page,
}) => {
  await answerField(page).fill(ANSWER);
  await saveButton(page).click();
  await expect(saveButton(page)).toBeDisabled();
  await expect(answerField(page)).toBeDisabled();
  await expect(savedBanner(page)).toHaveCount(0);

  await answerOpenSave(page, null);
  await expect(savedBanner(page)).toBeVisible();
  await expect(answerField(page)).toBeEnabled();
  await expect(answerField(page)).toHaveValue(ANSWER);
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([
    {
      kind: 'triage',
      input: {
        reportId: '33500000-0000-4000-8000-000000000020',
        changes: { response: ANSWER },
        expected: { response: null },
      },
    },
  ]);
});

test('a save stays busy until the saved report is on screen', async ({ page }) => {
  await page.evaluate(() => {
    window.uiContractSupport.holdRefresh = true;
  });
  await answerField(page).fill(ANSWER);
  await saveButton(page).click();
  await answerOpenSave(page, null);
  await expect(savedBanner(page)).toBeVisible();
  await expect(saveButton(page)).toHaveAttribute('aria-busy', 'true');
  await expect(saveButton(page)).toBeDisabled();

  await page.evaluate(() => {
    window.uiContractSupport.holdRefresh = false;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(saveButton(page)).toBeEnabled();
});

test('a refused save keeps what was typed and names the reason', async ({ page }) => {
  await answerField(page).fill(ANSWER);
  await saveButton(page).click();
  await answerOpenSave(page, 'report_not_found');
  await expect(
    page.getByRole('main').getByText('Diese Meldung gibt es nicht mehr. Lade die Liste neu.'),
  ).toBeVisible();
  await expect(answerField(page)).toHaveValue(ANSWER);
  await expect(saveButton(page)).toBeEnabled();
  await expect(savedBanner(page)).toHaveCount(0);
});

test('a save whose request fails keeps what was typed and says so', async ({ page }) => {
  await answerField(page).fill(ANSWER);
  await page.evaluate(() => {
    window.uiContractSupport.failNextRequest = true;
  });
  await saveButton(page).click();
  await expect(page.getByRole('main').getByText(REQUEST_FAILED)).toBeVisible();
  await expect(answerField(page)).toHaveValue(ANSWER);
  await expect(saveButton(page)).toBeEnabled();
  await expect(savedBanner(page)).toHaveCount(0);
});

test('an unsaved answer survives „Original öffnen“ and the refresh it starts', async ({ page }) => {
  await answerField(page).fill(ANSWER);
  await openOriginalButton(page).click();
  await expect(page.getByRole('main').getByText(ORIGINAL)).toBeVisible();
  // The refresh brought the report with the new history entry.
  await expect(page.getByRole('main').getByText('Original geöffnet')).toBeVisible();
  await expect(answerField(page)).toHaveValue(ANSWER);
});

test('an original that arrives while support types the answer leaves the focus in the answer', async ({
  page,
}) => {
  await answerField(page).evaluate((field) => {
    const buttons = [...document.querySelectorAll('button')];
    buttons.find((button) => button.textContent === 'Original öffnen')?.click();
    field.focus();
  });
  await expect(page.getByRole('main').getByText('Gemeldet von Rita Melder')).toBeVisible();
  await page.keyboard.type(ANSWER);
  await expect(answerField(page)).toHaveValue(ANSWER);
});

test('nothing of the original is on the page before the press, which brings its text, facts and files', async ({
  page,
}) => {
  const fileName = 'Ablauf-der-Planung-mit-allen-Einzelschritten.pdf';
  await page.evaluate((name) => {
    const state = window.uiContractSupport;
    state.original = {
      ...state.original,
      context: {
        routeTemplate: '/kalender',
        recentActions: [{ controlLabel: 'Speichern', routeTemplate: '/kalender' }],
        clientErrors: [],
        appVersion: '2026.11.02',
        device: { platform: 'ios', browser: 'safari', viewport: { width: 390, height: 844 } },
        offline: true,
      },
      attachments: [{ id: 'datei', fileName: name, mimeType: 'application/pdf', sizeBytes: 2048 }],
    };
    state.report = { ...state.report, attachmentCount: 1 };
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, fileName);
  const main = page.getByRole('main');
  await expect(main.getByText('dazu einen Anhang.')).toBeVisible();
  const before = await main.evaluate((element) => element.outerHTML);
  for (const secret of [ORIGINAL, fileName, 'Rita Melder', '2026.11.02'])
    expect(before).not.toContain(secret);

  await openOriginalButton(page).click();
  await expect(main.getByText('Gemeldet von Rita Melder')).toBeFocused();
  await expect(main.getByText(ORIGINAL)).toBeVisible();
  await expect(main.getByText('1. „Speichern“ auf /kalender')).toBeVisible();
  await expect(main.getByText('2026.11.02')).toBeVisible();

  // Each download asks the server again; its refusal shows at the files.
  await page.getByRole('button', { name: `„${fileName}“ herunterladen` }).click();
  await expect(main.getByText('Diesen Anhang gibt es nicht mehr. Seine Frist ist abgelaufen.')).toBeVisible();
});

test('the page keeps its frame while it loads and shows no word of a report', async ({ page }) => {
  await page.evaluate(() => {
    window.uiContractSupport.loading = true;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Meldungen' })).toHaveAttribute('href', '/support');
  await expect(main.getByText('Bei [Kunde] speichert der Auftrag nicht.')).toHaveCount(0);
  await expect(main.getByText('Muster Haustechnik GmbH')).toHaveCount(0);
  await expect(main.getByRole('button')).toHaveCount(0);
});

test('an opening whose request fails says so and shows nothing of the original', async ({ page }) => {
  await page.evaluate(() => {
    window.uiContractSupport.failNextRequest = true;
  });
  await openOriginalButton(page).click();
  await expect(page.getByRole('main').getByText(REQUEST_FAILED)).toBeVisible();
  await expect(page.getByRole('main').getByText(ORIGINAL)).toHaveCount(0);
  await expect(openOriginalButton(page)).toBeEnabled();
});

test("a field set back to its loaded value takes a colleague's later change, and a save of another field leaves it", async ({
  page,
}) => {
  const status = page.getByRole('combobox', { name: 'Status', exact: true });
  for (const label of ['Erledigt', 'Eingegangen']) {
    await status.click();
    await page.getByRole('option', { name: label, exact: true }).click();
    await expect(status).toHaveText(label);
  }
  // A colleague closes the report; the page reads it again.
  await page.evaluate(() => {
    const state = window.uiContractSupport;
    state.report = { ...state.report, status: 'erledigt' };
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(status).toHaveText('Erledigt');

  await answerField(page).fill(ANSWER);
  await saveButton(page).click();
  await answerOpenSave(page, null);
  await expect(savedBanner(page)).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input))).toEqual([
    {
      reportId: '33500000-0000-4000-8000-000000000020',
      changes: { response: ANSWER },
      expected: { response: null },
    },
  ]);
});

test('the page shows the scrubbed context, and a report whose original went before its scrub says that no text is left', async ({
  page,
}) => {
  const main = page.getByRole('main');
  await expect(main.getByText('Bei [Kunde] speichert der Auftrag nicht.')).toBeVisible();
  await expect(main.getByText('bei der Bereinigung entfernt', { exact: true })).toBeVisible();
  await expect(main.getByText('4182 auf /auftraege/[jobNumber]')).toBeVisible();

  await page.evaluate(() => {
    const state = window.uiContractSupport;
    state.report = {
      ...state.report,
      scrubState: 'nicht_bereinigbar',
      scrubbedDescription: null,
      scrubbedContext: null,
      originalsDeleted: true,
    };
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(
    main.getByText(
      'Zu dieser Meldung gibt es keinen Text mehr: Er ließ sich nicht rechtzeitig bereinigen, und das Original ist nach seiner Frist gelöscht.',
    ),
  ).toBeVisible();
  await expect(
    main.getByText('Das Original ist nach seiner Frist gelöscht. Es bleibt der Verlauf.'),
  ).toBeVisible();
  await expect(main.getByText('App-Version', { exact: true })).toHaveCount(0);
  await expect(openOriginalButton(page)).toHaveCount(0);
});

test('a save refused because someone else changed the answer keeps the input, shows what is saved and saves over it on the next press', async ({
  page,
}) => {
  const colleagueAnswer = 'Ist schon behoben.';
  await answerField(page).fill(ANSWER);
  // A colleague saves an answer before this page heard of it.
  await page.evaluate((response) => {
    const state = window.uiContractSupport;
    state.report = { ...state.report, response };
  }, colleagueAnswer);
  await saveButton(page).click();
  await answerOpenSave(page, 'triage_conflict');

  const main = page.getByRole('main');
  await expect(main.getByText(CONFLICT)).toBeVisible();
  await expect(main.getByText(`Inzwischen gespeichert: „${colleagueAnswer}“`)).toBeVisible();
  await expect(answerField(page)).toHaveValue(ANSWER);
  await expect(savedBanner(page)).toHaveCount(0);

  await saveButton(page).click();
  await answerOpenSave(page, null);
  await expect(savedBanner(page)).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input))).toEqual([
    {
      reportId: '33500000-0000-4000-8000-000000000020',
      changes: { response: ANSWER },
      expected: { response: null },
    },
    {
      reportId: '33500000-0000-4000-8000-000000000020',
      changes: { response: ANSWER },
      expected: { response: colleagueAnswer },
    },
  ]);
});

/** Shows the queue the address asks for once its read has answered, as the route does. */
async function commitQueue(page: Page): Promise<void> {
  await page.evaluate(() => {
    const request = window.listNavigationContract.requests.at(-1);
    if (!request) throw new Error('The queue asked for no page.');
    window.listNavigationContract.commit(request);
  });
}

const queueRequest = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.listNavigationContract.requests.at(-1));

test.describe("support's queue", () => {
  const tab = (page: Page, name: string): Locator => page.getByRole('tab', { name, exact: true });
  const bucketFilter = (page: Page): Locator =>
    page.getByRole('combobox', { name: 'Einordnung', exact: true }).filter({ visible: true });
  const refreshButton = (page: Page): Locator =>
    page.getByRole('button', { name: 'Meldungen aktualisieren', exact: true }).filter({ visible: true });
  const filingLink = (page: Page): Locator =>
    page.getByRole('link', { name: 'Meldung aufnehmen', exact: true }).filter({ visible: true });

  test('a tab and a bucket show at once, start on the first page and leave their defaults out of the address', async ({
    page,
  }) => {
    await openContractFixture(page, 'support-queue', { stylesheet: true, heading: 'Meldungen' });
    await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?seite=2'));
    await expect(page.getByRole('navigation', { name: 'Seiten der Meldungen' })).toBeVisible();

    await tab(page, 'Erledigt').click();
    await expect(tab(page, 'Erledigt')).toHaveAttribute('aria-selected', 'true');
    await bucketFilter(page).click();
    await page.getByRole('option', { name: 'Fehler', exact: true }).click();
    // The rows still come from the first page: both choices already show.
    await expect(bucketFilter(page)).toContainText('Fehler');
    await expect(tab(page, 'Erledigt')).toHaveAttribute('aria-selected', 'true');
    expect(await queueRequest(page)).toBe('/ui-contracts?status=erledigt&einordnung=fehler');

    await commitQueue(page);
    await expect(page.getByRole('main').getByText('Keine Meldungen gefunden')).toBeVisible();
    await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
    await expect(tab(page, 'Offen')).toHaveAttribute('aria-selected', 'true');
    expect(await queueRequest(page)).toBe('/ui-contracts?');
  });

  test('a failed read keeps the filters, the refresh and the filing link beside its retry', async ({
    page,
  }) => {
    await openContractFixture(page, 'support-queue', { stylesheet: true, heading: 'Meldungen' });
    await page.evaluate(() => {
      window.uiContractSupportQueue.state = 'failed';
      window.listNavigationContract.commit('/ui-contracts?status=in_bearbeitung&einordnung=fehler&seite=2');
    });
    await expect(page.getByRole('alert')).toContainText('Die Meldungen konnten nicht geladen werden');
    await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
    await expect(tab(page, 'In Bearbeitung')).toHaveAttribute('aria-selected', 'true');
    await expect(bucketFilter(page)).toContainText('Fehler');
    await expect(refreshButton(page)).toBeEnabled();
    await expect(filingLink(page)).toHaveAttribute('href', '/support/aufnehmen');

    // Without a total there is no range and no missing page to name, but another choice shows its read.
    const main = page.getByRole('main');
    const readRuns = main.getByRole('status', { name: 'Liste wird geladen', exact: true });
    await expect(readRuns).toHaveCount(0);
    await tab(page, 'Erledigt').click();
    await expect(readRuns).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Seiten der Meldungen' })).toHaveCount(0);
    await expect(main.getByText('0 von 0')).toHaveCount(0);
    await expect(main.getByText('Seite nicht mehr vorhanden')).toHaveCount(0);
  });

  test('a page past the end says so without a failure, and its button leads to the first page of the same filters', async ({
    page,
  }) => {
    await openContractFixture(page, 'support-queue', { stylesheet: true, heading: 'Meldungen' });
    await page.evaluate(() => {
      window.uiContractSupportQueue.entries = [];
      window.uiContractSupportQueue.total = 63;
      window.listNavigationContract.commit('/ui-contracts?status=in_bearbeitung&einordnung=fehler&seite=9');
    });
    const main = page.getByRole('main');
    await expect(main.getByText('Seite nicht mehr vorhanden')).toHaveCount(1);
    await expect(main.getByText('Die Liste hat inzwischen weniger Seiten.')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
    await expect(main.getByText('Keine Meldungen gefunden')).toHaveCount(0);
    await page.getByRole('button', { name: 'Zur ersten Seite', exact: true }).click();
    expect(await queueRequest(page)).toBe('/ui-contracts?status=in_bearbeitung&einordnung=fehler');
  });

  // At 430 px the summary fits one line until its range arrives.
  for (const width of [375, 430, 1280]) {
    test(`at ${width} px the refresh ends the row of its tools, and the loading page holds every place`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openContractFixture(page, 'support-queue', {
        stylesheet: true,
        extraCss: appFonts(),
        heading: 'Meldungen',
      });
      const region = (name: string): Locator =>
        page.getByRole('main').locator(`[data-pattern-region="${name}"]`).filter({ visible: true });
      const boxOf = async (locator: Locator) => {
        const box = await locator.boundingBox();
        if (!box) throw new Error('The part has no box.');
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      };
      await expect(refreshButton(page)).toHaveCount(1);
      await expect(filingLink(page)).toHaveCount(1);
      const refresh = await boxOf(refreshButton(page));
      const beside = await boxOf(width < 768 ? bucketFilter(page) : region('tabs'));
      const primary = await boxOf(filingLink(page));
      expect(refresh.x).toBeGreaterThanOrEqual(beside.x + beside.width);
      expect(refresh.x + refresh.width).toBeCloseTo(primary.x + primary.width, 0);
      expect(primary.height).toBe(width < 768 ? 52 : 36);

      const names = ['header', 'primary', 'tools', 'tabs'];
      const places = async () =>
        Promise.all([...names.map((name) => region(name)), region('results')].map(boxOf)).then((boxes) =>
          boxes.map(({ x, y, width: wide }) => [x, y, wide].map(Math.round)),
        );
      const ready = await places();
      await page.evaluate(() => {
        window.uiContractSupportQueue.state = 'loading';
        window.dispatchEvent(new Event('ui-contract:route-refresh'));
      });
      await expect(refreshButton(page)).toHaveCount(0);
      expect(await places()).toEqual(ready);
    });
  }

  test('on a phone a long organization name gives way to the number, and the link is named by both', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await openContractFixture(page, 'support-queue', { stylesheet: true, heading: 'Meldungen' });
    const organization = 'Energie- und Gebäudetechnik Wilhelmshöhe-Süd GmbH & Co. KG';
    const row = page.getByRole('link', { name: `${organization} · Nr. 118`, exact: true });
    const number = row.getByText('· Nr. 118', { exact: true });
    await expect(number).toBeVisible();
    const [rowBox, numberBox] = [await row.boundingBox(), await number.boundingBox()];
    if (!rowBox || !numberBox) throw new Error('The row has no box.');
    expect(numberBox.x + numberBox.width).toBeLessThan(rowBox.x + rowBox.width);
    expect(await number.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expect(row).toHaveAccessibleDescription(/In Bearbeitung.*telefonisch aufgenommen/);
  });
});

test('a refresh whose read fails after a refused save keeps the input for the page that comes back', async ({
  page,
}) => {
  await answerField(page).fill(ANSWER);
  await page.evaluate(() => {
    const state = window.uiContractSupport;
    state.report = { ...state.report, response: 'Ist schon behoben.' };
    state.failNextRead = true;
  });
  await saveButton(page).click();
  await answerOpenSave(page, 'triage_conflict');
  // The refresh after the refusal failed: the retry stands where the report was.
  await expect(page.getByRole('main').getByText('Die Meldung konnte nicht geladen werden.')).toBeVisible();
  await expect(answerField(page)).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
  await expect(answerField(page)).toHaveValue(ANSWER);
  await expect(
    page.getByRole('main').getByText('Inzwischen gespeichert: „Ist schon behoben.“'),
  ).toBeVisible();
});
