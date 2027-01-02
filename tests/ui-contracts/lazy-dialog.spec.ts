import { CHANGED_MEANWHILE, JOB_IS_PARKED } from '@werkflow/copy/action-messages';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { textInDom, timeInput, typeIntoDatePicker, typeIntoTimeInput } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, loadContractBundle, openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

async function openContractPage(page: Page): Promise<void> {
  assertWorkspaceTestLock();
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
}

async function openFixture(page: Page): Promise<void> {
  await openContractPage(page);
  await page.evaluate(() => {
    window.uiContractFixture = 'lazy-dialog';
  });
  await loadContractBundle(page);
  await expect(page.getByRole('button', { name: 'Neu', includeHidden: true })).toBeEnabled();
}

const loads = (page: Page) => page.evaluate(() => window.uiContractLazyDialog.loads);
const answer = (page: Page, loaded: boolean) =>
  page.evaluate((value) => window.uiContractLazyDialog.answer?.(value), loaded);

test('a lazy dialog downloads on intent only, and an early open shows pending until it lands', async ({
  page,
}) => {
  await openFixture(page);
  const create = page.getByRole('button', { name: 'Neu', includeHidden: true });
  expect(await loads(page)).toBe(0);
  expect(await page.evaluate(() => window.uiContractLazyDialog.menuLoads)).toBe(0);

  await create.hover();
  expect(await loads(page)).toBe(1);
  await create.click();
  await expect(create).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('dialog', { name: 'Formular wird geladen' })).toBeVisible();

  await answer(page, true);
  await expect(page.getByRole('dialog', { name: 'Geladener Dialog' })).toBeVisible();
  expect(await loads(page)).toBe(1);

  // The open modal hides the page from the accessibility tree; read the button after it closes.
  await page.keyboard.press('Escape');
  await expect(create).not.toHaveAttribute('aria-busy');
  expect(await page.evaluate(() => window.uiContractLazyDialog.menuLoads)).toBe(0);
});

for (const { way, inside } of [
  { way: 'nobody touched', inside: false },
  { way: 'the Tab key moved into', inside: true },
]) {
  test(`closing a form that replaced a loading window ${way} focuses the button that opened it`, async ({
    page,
  }) => {
    await openFixture(page);
    const create = page.getByRole('button', { name: 'Neu', includeHidden: true });
    await create.focus();
    await page.keyboard.press('Enter');
    const loading = page.getByRole('dialog', { name: 'Formular wird geladen' });
    await expect(loading).toBeVisible();
    if (inside) {
      await page.keyboard.press('Tab');
      await expect(loading.getByRole('button', { name: 'Schließen' })).toBeFocused();
    }

    await answer(page, true);
    const loaded = page.getByRole('dialog', { name: 'Geladener Dialog' });
    await expect(loaded).toBeVisible();
    await expect(loading).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(loaded).toHaveCount(0);
    await expect(create).toBeFocused();
  });
}

test('an edit chosen while its form downloads shows a busy row, and only the latest choice opens', async ({
  page,
}) => {
  await openFixture(page);
  const first = page.getByRole('region', { name: 'Erste Zeile', includeHidden: true });
  const second = page.getByRole('region', { name: 'Zweite Zeile', includeHidden: true });
  await first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true }).click();
  expect(await page.evaluate(() => window.uiContractLazyDialog.menuLoads)).toBe(1);
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeDisabled();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toHaveAttribute(
    'aria-busy',
    'true',
  );

  await page.keyboard.press('Escape');
  await second.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeEnabled();
  await expect(second.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractLazyDialog.menuLoads)).toBe(1);

  await page.evaluate(() => window.uiContractLazyDialog.answerMenu?.());
  await expect(page.getByRole('dialog', { name: 'Zweite Zeile bearbeiten' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('opening a loaded dialog closes an edit still waiting for its download', async ({ page }) => {
  await openFixture(page);
  const create = page.getByRole('button', { name: 'Neu', includeHidden: true });
  const first = page.getByRole('region', { name: 'Erste Zeile', includeHidden: true });
  await create.hover();
  await answer(page, true);

  await first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await create.click();
  await expect(page.getByRole('dialog', { name: 'Geladener Dialog' })).toBeVisible();

  await page.evaluate(() => window.uiContractLazyDialog.answerMenu?.());
  await page.keyboard.press('Escape');
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a page that renders again keeps a dialog waiting that opened from a loaded one', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Verschachtelt' }).click();
  await page.getByRole('dialog', { name: 'Äußerer Dialog' }).getByRole('button', { name: 'Weiter' }).click();
  const waiting = page.getByRole('dialog', { name: 'Formular wird geladen' });
  await expect(waiting).toBeVisible();

  await page.evaluate(() => window.uiContractLazyDialog.renderPage?.());
  await expect(waiting).toBeVisible();
  await page.evaluate(() => window.uiContractLazyDialog.answerOtherMenu?.());
  await expect(page.getByRole('dialog', { name: 'Innerer Dialog' })).toBeVisible();
});

test('a failed download closes the open with an error, and the next open retries', async ({ page }) => {
  await openFixture(page);
  const create = page.getByRole('button', { name: 'Neu', includeHidden: true });
  await create.click();
  expect(await loads(page)).toBe(1);
  await answer(page, false);
  await expect(page.getByRole('alert')).toContainText('Das Formular konnte nicht geladen werden.');
  await expect(create).not.toHaveAttribute('aria-busy');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(create).toBeFocused();

  await create.click();
  expect(await loads(page)).toBe(2);
  await answer(page, true);
  await expect(page.getByRole('dialog', { name: 'Geladener Dialog' })).toBeVisible();
});

/** A manager's job page whose save the server refuses with a warning that cannot download. */
async function openWarnedJob(
  page: Page,
  warning: 'planning' | 'qualification' | 'both',
  inProject = false,
): Promise<void> {
  await openContractPage(page);
  await page.evaluate(
    (given) => {
      window.uiContractFixture = 'warning-download';
      window.uiContractWarnings = { ...given, downloads: 'fail', reasons: [], createdNumbers: [] };
    },
    { warning, inProject },
  );
  await loadContractBundle(page);
}

const setDownloads = (page: Page, downloads: 'fail' | 'wait' | 'work') =>
  page.evaluate((value) => {
    if (window.uiContractWarnings) window.uiContractWarnings.downloads = value;
  }, downloads);
const savedReasons = (page: Page) => page.evaluate(() => window.uiContractWarnings?.reasons);

const PLANNING = { title: 'Planungshinweise prüfen', confirm: 'Mit Begründung speichern' } as const;
const QUALIFICATION = { title: 'Zuweisung prüfen', confirm: 'Trotz Hinweis zuweisen' } as const;
const WARNINGS = [
  { warning: 'planning', ...PLANNING },
  { warning: 'qualification', ...QUALIFICATION },
] as const;

/** The assign dialog with Jonas Weber chosen and not yet saved. */
async function chooseCrew(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Zuweisen' }).click();
  const assign = page.getByRole('dialog', { name: 'Mitarbeiter zuweisen' });
  await assign.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Jonas Weber' }).click();
  await assign.getByRole('heading', { name: 'Mitarbeiter zuweisen' }).click();
  return assign;
}

/** Gives the reason in the open warning and saves with it. */
async function confirmWarning(
  page: Page,
  { title, confirm }: typeof PLANNING | typeof QUALIFICATION,
  reason: string,
): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name: title });
  await dialog.getByRole('textbox', { name: 'Kurze Begründung' }).fill(reason);
  await dialog.getByRole('button', { name: confirm }).click();
  return dialog;
}

for (const { warning, ...dialog } of WARNINGS) {
  test(`a ${warning} warning that cannot download leaves the typed value unsaved in its field, and the next save asks`, async ({
    page,
  }) => {
    await openWarnedJob(page, warning);
    const field = page.getByRole('group', { name: 'Geschätzte Dauer' });
    await field.getByRole('button', { name: 'Geschätzte Dauer bearbeiten' }).click();
    await field.getByRole('textbox').fill('2,5');
    await field.getByRole('button', { name: 'Speichern' }).click();
    await expect(field.getByText('Die Änderung konnte nicht gespeichert werden.')).toBeVisible();
    await expect(field.getByRole('textbox')).toHaveValue('2,5');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await setDownloads(page, 'work');
    await field.getByRole('button', { name: 'Speichern' }).click();
    await confirmWarning(page, dialog, 'Mit dem Team abgestimmt');
    await expect(field.getByRole('textbox')).toHaveCount(0);
    await expect(field).toContainText('2 Std. 30 Min.');
    expect(await savedReasons(page)).toEqual([null, null, 'Mit dem Team abgestimmt']);
  });

  test(`a ${warning} warning that cannot download keeps the chosen crew, and the next save asks`, async ({
    page,
  }) => {
    await openWarnedJob(page, warning);
    const assign = await chooseCrew(page);
    await assign.getByRole('button', { name: 'Speichern' }).click();
    await expect(assign.getByText('Die Zuweisung konnte nicht gespeichert werden.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(assign).toContainText('1 Mitarbeiter');

    await setDownloads(page, 'work');
    await assign.getByRole('button', { name: 'Speichern' }).click();
    await confirmWarning(page, dialog, 'Mit dem Team abgestimmt');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await savedReasons(page)).toEqual([null, null, 'Mit dem Team abgestimmt']);
  });
}

test('a field of the job page saves with the value it opened with, not with a colleague’s newer one', async ({
  page,
}) => {
  await openWarnedJob(page, 'planning');
  const field = page.getByRole('group', { name: 'Geschätzte Dauer' });
  await field.getByRole('button', { name: 'Geschätzte Dauer bearbeiten' }).click();
  await field.getByRole('textbox').fill('2,5');
  await page.evaluate((event) => window.dispatchEvent(new Event(event)), ROUTE_REFRESH_EVENT);
  await expect(page.getByRole('group', { name: 'Titel' })).toContainText('Heizkörper tauschen');
  await expect(field.getByRole('textbox')).toHaveValue('2,5');
  await field.getByRole('button', { name: 'Speichern' }).click();
  await expect
    .poll(() => page.evaluate(() => window.uiContractWarnings?.edits))
    .toEqual([{ estimatedDurationMinutes: 150, expected: { estimatedDurationMinutes: null } }]);
});

test('a date for a parked job is refused with the way to plan it', async ({ page }) => {
  await openWarnedJob(page, 'planning');
  await page.evaluate(() => {
    if (window.uiContractWarnings) window.uiContractWarnings.parked = true;
  });
  const field = page.getByRole('group', { name: 'Geplantes Datum' });
  await field.getByRole('button', { name: 'Geplantes Datum bearbeiten' }).click();
  await typeIntoDatePicker(field, 'Datum', '20112037');
  await field.getByRole('button', { name: 'Speichern' }).click();
  await expect(field.getByText(JOB_IS_PARKED)).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.uiContractWarnings?.edits))
    .toEqual([{ plannedDate: '2037-11-20', expected: { plannedDate: null } }]);
});

const CHOSEN = '9a000000-0000-4000-8000-000000000301';
const openedRelations = { clientId: null, siteId: null, contactId: null };
const RELATIONS = [
  {
    relation: 'customer',
    opener: 'Kunde zuordnen',
    title: 'Kunde zum Auftrag hinzufügen',
    label: 'Familie Brandt',
    edit: { clientId: CHOSEN, expected: openedRelations },
  },
  {
    relation: 'project',
    opener: 'Projekt zuordnen',
    title: 'Projekt zum Auftrag hinzufügen',
    label: 'Badsanierung',
    edit: { projectId: CHOSEN, expected: { projectId: null, ...openedRelations } },
  },
];

/** Opens a relation dialog, chooses the option, and lets a refresh bring a colleague's values behind it. */
async function chooseBeforeColleague(
  page: Page,
  { opener, title, label }: Pick<(typeof RELATIONS)[number], 'opener' | 'title' | 'label'>,
): Promise<Locator> {
  await page.getByRole('button', { name: opener }).click();
  const dialog = page.getByRole('dialog', { name: title });
  await dialog.getByRole('combobox').click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate((option) => window.optionContract.resolve(0, [option]), { value: CHOSEN, label });
  await page.getByRole('option', { name: label }).click();
  await expect(dialog.getByRole('combobox')).toContainText(label);

  await page.evaluate((event) => window.dispatchEvent(new Event(event)), ROUTE_REFRESH_EVENT);
  await expect(textInDom(page, 'Heizkörper tauschen')).toHaveCount(1);
  await expect(dialog.getByRole('combobox')).toContainText(label);
  return dialog;
}

for (const { relation, edit, ...choice } of RELATIONS)
  test(`the ${relation} dialog of the job page keeps the choice when a refresh brings a colleague’s, and saves it with the values it opened with`, async ({
    page,
  }) => {
    await openWarnedJob(page, 'planning');
    await setDownloads(page, 'work');
    const dialog = await chooseBeforeColleague(page, choice);
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect.poll(() => page.evaluate(() => window.uiContractWarnings?.edits)).toEqual([edit]);
  });

test('the customer dialog of a job in a project saves with the values the project opened with, and a refusal keeps the choice', async ({
  page,
}) => {
  await openWarnedJob(page, 'planning', true);
  await setDownloads(page, 'work');
  const label = 'Familie Brandt';
  const dialog = await chooseBeforeColleague(page, {
    opener: 'Kunde zuordnen',
    title: 'Kunde zum Projekt hinzufügen',
    label,
  });
  const save = dialog.getByRole('button', { name: 'Speichern' });
  await save.click();
  await expectHeldWrite(page, 'update-project');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    projectId: '9a000000-0000-4000-8000-000000000205',
    input: {
      clientId: CHOSEN,
      expected: { ...openedRelations, siteId: '9a000000-0000-4000-8000-000000000206' },
    },
  });
  await answerHeldWrite(page, 'project_changed');
  await expect(dialog.getByText(CHANGED_MEANWHILE)).toBeVisible();
  await expect(dialog.getByRole('combobox')).toContainText(label);

  await save.click();
  await expectHeldWrite(page, 'update-project', 'update-project');
  await answerHeldWrite(page, 'update_failed');
  await expect(dialog.getByText('Der Kunde konnte nicht gespeichert werden.')).toBeVisible();
});

test('a confirmed crew save runs until the next warning has downloaded, and taking that back saves nothing', async ({
  page,
}) => {
  await openWarnedJob(page, 'both');
  await setDownloads(page, 'work');
  const assign = await chooseCrew(page);
  await assign.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog', { name: QUALIFICATION.title })).toBeVisible();

  await setDownloads(page, 'wait');
  const qualification = await confirmWarning(page, QUALIFICATION, 'Jonas kennt die Anlage');
  await expect.poll(() => page.evaluate(() => Boolean(window.uiContractWarnings?.release))).toBe(true);
  const change = qualification.getByRole('button', { name: 'Auswahl ändern' });
  await expect(change, 'the running save cannot be taken back').toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(qualification).toBeVisible();

  await page.evaluate(() => window.uiContractWarnings?.release?.());
  const planning = page.getByRole('dialog', { name: PLANNING.title });
  await planning.getByRole('button', { name: 'Änderung zurücknehmen' }).click();
  await change.click();
  await expect(assign.getByRole('button', { name: 'Speichern' })).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect(await savedReasons(page), 'no save leaves after the change was taken back').toEqual([
    null,
    'Jonas kennt die Anlage',
  ]);
});

async function submitNewJob(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Auftrag erstellen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Neuen Auftrag erstellen' });
  await expect(dialog.getByRole('textbox', { name: 'Auftragsnummer' })).toHaveValue('AUF-2026-156');
  await dialog.getByRole('textbox', { name: 'Titel' }).fill('Heizung warten');
  await dialog.getByRole('button', { name: 'Auftrag anlegen' }).click();
  return dialog;
}

const FORMS = [
  {
    form: 'edit',
    submit: async (page: Page) => {
      await page.getByRole('button', { name: 'Auftrag bearbeiten' }).click();
      await page
        .getByRole('dialog', { name: 'Auftrag bearbeiten' })
        .getByRole('button', { name: 'Speichern' })
        .click();
    },
  },
  {
    form: 'create',
    submit: submitNewJob,
  },
] as const;

for (const { form, submit } of FORMS)
  test(`the ${form} form's open warning says that its save failed and keeps the reason for the next try`, async ({
    page,
  }) => {
    await openWarnedJob(page, 'both');
    await submit(page);
    const qualification = await confirmWarning(page, QUALIFICATION, 'Jonas kennt die Anlage');
    await expect(qualification.getByText('Ein unerwarteter Fehler ist aufgetreten.')).toBeVisible();
    await expect(qualification.getByRole('textbox', { name: 'Kurze Begründung' })).toHaveValue(
      'Jonas kennt die Anlage',
    );

    await setDownloads(page, 'work');
    await qualification.getByRole('button', { name: QUALIFICATION.confirm }).click();
    await confirmWarning(page, PLANNING, 'Mit dem Team abgestimmt');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await savedReasons(page)).toEqual([
      null,
      'Jonas kennt die Anlage',
      'Jonas kennt die Anlage',
      'Mit dem Team abgestimmt',
    ]);
  });

test('a job number taken meanwhile closes the warning and gets the focus, and the next save asks again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openWarnedJob(page, 'qualification');
  await page.evaluate(() => {
    if (window.uiContractWarnings) window.uiContractWarnings.takenNumber = 'AUF-2026-156';
  });
  const form = await submitNewJob(page);
  const warning = await confirmWarning(page, QUALIFICATION, 'Jonas kennt die Anlage');
  await expect(warning).toHaveCount(0);
  await expect(form.getByText('Diese Auftragsnummer ist bereits vergeben.')).toBeInViewport();
  const number = form.getByRole('textbox', { name: 'Auftragsnummer' });
  await expect(number).toBeFocused();
  // Typed key by key: the closed warning must not take the focus back meanwhile.
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('AUF-2026-157');
  await expect(number).toHaveValue('AUF-2026-157');
  await expect(number).toBeFocused();

  await form.getByRole('button', { name: 'Auftrag anlegen' }).click();
  await confirmWarning(page, QUALIFICATION, 'Jonas kennt die Anlage');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractWarnings?.createdNumbers)).toEqual(['AUF-2026-157']);
});

// Each section hands on the failure of its own download.
for (const name of ['Urlaubsanträge', 'Freigaben', 'Zeitkorrekturen', 'Verlauf', 'Zeitachse'])
  test(`the time area's „${name}“ loads on the retry once the signal is back, without a reload`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.uiContractLazySections = { signal: false, loads: 0 };
    });
    await openContractFixture(page, 'lazy-sections');
    const downloads = () => page.evaluate(() => window.uiContractLazySections.loads);
    const retry = page.getByRole('button', { name: 'Erneut versuchen' });
    await page.getByRole('button', { name }).click();
    await expect(page.getByRole('alert')).toContainText('Diese Seite konnte nicht geladen werden');
    expect(await downloads(), 'the failed section asks once, not in a loop').toBe(1);

    await retry.click();
    await expect.poll(downloads).toBe(2);
    await expect(retry).toBeEnabled();

    await page.evaluate(() => {
      window.uiContractLazySections.signal = true;
    });
    await retry.click();
    await expect(page.getByRole('main').getByText('Bereich geladen')).toBeVisible();
    expect(await downloads()).toBe(3);
  });

test.describe('„Zeit nachtragen“ in the header of the time area', () => {
  // The head holds the button twice, for the phone and for wider screens; the page shows one.
  const opener = (page: Page) =>
    page
      .getByRole('button', { name: 'Zeit nachtragen', exact: true, includeHidden: true })
      .filter({ visible: true });
  const form = (page: Page) => page.getByRole('dialog', { name: 'Zeit nachtragen', exact: true });
  const waiting = (page: Page) => page.getByRole('dialog', { name: 'Formular wird geladen' });
  const downloads = (page: Page) => page.evaluate(() => window.uiContractManualEntryButton.downloads);
  const arrive = (page: Page, loaded: boolean) =>
    page.evaluate((value) => window.uiContractManualEntryButton.answer?.(value), loaded);

  async function openTimeHeader(page: Page): Promise<void> {
    await openContractFixture(page, 'manual-entry', { stylesheet: true });
    await page.evaluate(() => {
      window.uiContractManualEntryButton.held = true;
    });
    await expect(opener(page)).toBeEnabled();
    expect(await downloads(page), 'the page alone downloads no form').toBe(0);
  }

  test('the pointer on the button starts the one download, and the form opens from it', async ({ page }) => {
    await openTimeHeader(page);
    await opener(page).hover();
    expect(await downloads(page)).toBe(1);
    await arrive(page, true);
    await opener(page).click();
    await expect(form(page)).toBeVisible();
    expect(await downloads(page)).toBe(1);
  });

  test('a form opened before its download stays until the save ends, then the clock is read and the focus returns', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-07-15T10:00:00Z'));
    await openTimeHeader(page);
    await opener(page).focus();
    await page.keyboard.press('Enter');
    await expect(waiting(page)).toBeVisible();
    await arrive(page, true);
    await typeIntoTimeInput(form(page), timeInput(form(page), 'Einstempeln'), '0730');
    await typeIntoTimeInput(form(page), timeInput(form(page), 'Ausstempeln'), '1100');
    await page.keyboard.press('Enter');
    await expectHeldWrite(page, 'manual-entry');
    await page.keyboard.press('Escape');
    await expect(form(page)).toBeVisible();

    await answerHeldWrite(page, null);
    await expect(form(page)).toHaveCount(0);
    await expect(opener(page)).toBeFocused();
    expect(await page.evaluate(() => window.uiContractManualEntryButton.clockReads)).toBe(1);
  });

  test('a failed download says so and gives the focus back, and a second press opens the form', async ({
    page,
  }) => {
    await openTimeHeader(page);
    await opener(page).focus();
    await page.keyboard.press('Enter');
    await expect(waiting(page)).toBeVisible();
    await arrive(page, false);
    await expect(page.getByRole('alert')).toContainText('Das Formular konnte nicht geladen werden.');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener(page)).toBeFocused();

    await page.keyboard.press('Enter');
    await expect.poll(() => downloads(page)).toBe(2);
    await arrive(page, true);
    await expect(form(page)).toBeVisible();
  });
});
