import { expect, test, type Locator, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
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

test('a chosen bucket filters the queue, and reports with the same number are told apart by their organization', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'support-queue', { stylesheet: true });
  for (const organization of ['Haustechnik Sonnenberg GmbH', 'Bad & Wärme Lindner KG'])
    await expect(page.getByRole('link', { name: `${organization} · Nr. 3`, exact: true })).toBeVisible();

  const bucket = page.getByRole('combobox', { name: 'Einordnung' });
  await bucket.click();
  await page.getByRole('option', { name: 'Fehler', exact: true }).click();
  await expect(bucket).toContainText('Fehler');
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/ui-contracts?einordnung=fehler',
  ]);
});
