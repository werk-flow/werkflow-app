import { expect, test, type Page } from '@playwright/test';
import type { WorkHandoverGates } from '@/components/auftraege/handover/work-handover-gates';
import type { WorkHandoverPackageState } from '@/lib/work-handover/types';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The office opens the handover of an execution-complete job for the first
// time. The review must not look like a dead end until a draft exists: it
// shows the closing checks, the Übergabevermerk and the release at once, and
// the first preview saves the selection as the draft by itself.

async function openHandover(page: Page, withoutSources: boolean): Promise<void> {
  await page.addInitScript((empty) => {
    window.uiContractHandoverWithoutSources = empty;
  }, withoutSources);
  await openContractFixture(page, 'work-handover');
}

test('a first-opened handover shows the checks, the Übergabevermerk and the release before any draft exists', async ({
  page,
}) => {
  await openHandover(page, false);
  const main = page.getByRole('main');
  await expect(main.getByText('Harte Prüfung')).toBeVisible();
  await expect(main.getByLabel('Übergabevermerk')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Freigeben und übergeben' })).toBeVisible();
  await expect(main.getByText('Wähle unten mindestens einen Inhalt aus.', { exact: false })).toBeVisible();
});

test('the first preview saves the selection as the draft, then previews that draft', async ({ page }) => {
  await openHandover(page, false);
  const main = page.getByRole('main');
  await main.getByLabel('Arbeitsbericht Thermostat').check();
  const popup = page.waitForEvent('popup');
  await main.getByRole('button', { name: 'Vorschau öffnen' }).click();
  await popup;

  await expectHeldWrite(page, 'save-draft');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    expectedPackageVersion: 0,
    selectedSourceKeys: ['artifact:9a000000-0000-4000-8000-000000000165'],
  });
  await answerHeldWrite(page, null);
  // The save revalidates the route: its answer brings the saved draft as new props.
  await page.evaluate(() =>
    window.uiContractHandoverServerRender?.({
      packageVersion: 1,
      packageState: 'draft',
      selectedSourceKeys: ['artifact:9a000000-0000-4000-8000-000000000165'],
    }),
  );

  await expect
    .poll(() => page.evaluate(() => window.uiContractWrites.calls.map((call) => call.kind)))
    .toEqual(['save-draft', 'preview']);
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
    expectedPackageVersion: 1,
  });
  await answerHeldWrite(page, null);

  await expect(main.getByRole('button', { name: 'Freigeben und übergeben' })).toBeEnabled();
  expect(
    await page.evaluate(() => window.uiContractWrites.calls.length),
    'the preview of the saved draft needs no second save',
  ).toBe(2);
});

test('a handover with nothing to hand over names the next step and links to the job', async ({ page }) => {
  await openHandover(page, true);
  const main = page.getByRole('main');
  await expect(main.getByText('Noch keine Unterlagen zum Übergeben')).toBeVisible();
  await expect(main.getByRole('link', { name: 'Auftrag öffnen' })).toHaveAttribute(
    'href',
    '/auftraege/AUF-2026-163',
  );
  await expect(main.getByRole('button', { name: 'Entwurf speichern' })).toHaveCount(0);
  await expect(main.getByLabel('Übergabevermerk')).toBeVisible();
});

test('the open checks follow the page data and keep a typed Übergabevermerk', async ({ page }) => {
  await openHandover(page, false);
  const main = page.getByRole('main');
  await expect(main.getByText('Keine offene Ausnahme')).toBeVisible();
  await main.getByLabel('Übergabevermerk').fill('Heizkreis entlüftet und geprüft.');

  await page.evaluate(() =>
    window.uiContractHandoverServerRender?.(
      {},
      {
        activeClocks: 1,
        overrideable: [{ key: 'openBlockers', label: 'Blocker offen', count: 2 }],
        warnings: ['Keine Zeitbuchung vorhanden'],
        unassessed: ['Materialverbrauch'],
      },
    ),
  );
  await expect(main.getByText('Eine laufende Zeiterfassung', { exact: true })).toBeVisible();
  await expect(main.getByText('Blocker offen: 2')).toBeVisible();
  await expect(main.getByLabel('Begründung der Ausnahme')).toBeVisible();
  await expect(main.getByText('Keine Zeitbuchung vorhanden')).toBeVisible();
  await expect(main.getByText('Nicht automatisch bewertet: Materialverbrauch.')).toBeVisible();

  await page.evaluate(() => window.uiContractHandoverServerRender?.({}, {}));
  await expect(main.getByText('Keine offene Ausnahme')).toBeVisible();
  await expect(main.getByLabel('Begründung der Ausnahme')).toHaveCount(0);
  await expect(main.getByLabel('Übergabevermerk')).toHaveValue('Heizkreis entlüftet und geprüft.');
});

const SOURCE = 'artifact:9a000000-0000-4000-8000-000000000165';

const RELEASES = [2, 1].map((number) => ({
  id: `9a000000-0000-4000-8000-00000000020${number}`,
  release_number: number,
  commercial_readiness: 'ready_with_exceptions' as const,
  reviewed_at: `2026-11-0${number}T08:00:00.000Z`,
  package_document_id: '9a000000-0000-4000-8000-000000000300',
  overridden_gates: [],
  override_reason: null,
}));

// Named fields: the whole workspace holds JSON, whose type Playwright's argument type cannot resolve.
type HandoverPatch = {
  targetType?: 'project';
  executionState?: 'in_progress' | 'execution_complete';
  packageVersion: number;
  packageState: WorkHandoverPackageState;
  selectedSourceKeys?: string[];
  releases?: typeof RELEASES;
};

function serverRender(page: Page, patch: HandoverPatch, gates?: Partial<WorkHandoverGates>): Promise<void> {
  return page.evaluate(([next, checks]) => window.uiContractHandoverServerRender?.(next, checks), [
    patch,
    gates,
  ] as const);
}

test('a refused release keeps the exception, its reason and the note as typed', async ({ page }) => {
  await openHandover(page, false);
  await serverRender(
    page,
    { packageVersion: 1, packageState: 'draft', selectedSourceKeys: [SOURCE] },
    { overrideable: [{ key: 'openDefects', label: 'Mängel offen', count: 2 }] },
  );
  const main = page.getByRole('main');
  const popup = page.waitForEvent('popup');
  await main.getByRole('button', { name: 'Vorschau öffnen' }).click();
  await popup;
  await expectHeldWrite(page, 'preview');
  await answerHeldWrite(page, null);

  const release = main.getByRole('button', { name: 'Freigeben und übergeben' });
  const exception = main.getByLabel('Begründung der Ausnahme');
  const note = main.getByLabel('Übergabevermerk');
  await note.fill('Heizkreis entlüftet und geprüft.');
  await release.click();
  await expect(exception, 'a missing reason is named at its field and sends nothing').toBeFocused();
  await expect(exception).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(1);

  await exception.fill('Restmangel ist mit der Kundin vereinbart.');
  await release.click();
  await expectHeldWrite(page, 'preview', 'release');
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
    expectedPackageVersion: 1,
    expectedExecutionVersion: 3,
    overrideGates: true,
    overrideReason: 'Restmangel ist mit der Kundin vereinbart.',
    reason: 'Heizkreis entlüftet und geprüft.',
  });
  await expect(main.getByRole('button', { name: 'Entwurf speichern' })).toBeDisabled();
  await answerHeldWrite(page, 'work_handover_active_clock');
  await expect(main.getByRole('alert')).toHaveText('Für diesen Auftrag läuft noch eine Zeiterfassung.');
  await expect(exception).toHaveValue('Restmangel ist mit der Kundin vereinbart.');
  await expect(note).toHaveValue('Heizkreis entlüftet und geprüft.');
  await expect(main.getByText('Mängel offen: 2')).toBeVisible();
});

test('a project release refused because a job changed keeps the reasons through the new checks', async ({
  page,
}) => {
  const project = { targetType: 'project', packageVersion: 1, packageState: 'draft' } as const;
  const selection = { selectedSourceKeys: [SOURCE] };
  const missingHandover = {
    key: 'incompleteChildHandovers',
    label: 'Untergeordnete Übergaben fehlen',
    count: 1,
  };
  await openHandover(page, false);
  await serverRender(page, { ...project, ...selection }, { overrideable: [missingHandover] });
  const main = page.getByRole('main');
  const exception = main.getByLabel('Begründung der Ausnahme');
  const note = main.getByLabel('Übergabevermerk');
  const popup = page.waitForEvent('popup');
  await main.getByRole('button', { name: 'Vorschau öffnen' }).click();
  await popup;
  await expectHeldWrite(page, 'preview');
  await answerHeldWrite(page, null);
  await expect(main.getByText('1 Ausnahme zu begründen', { exact: true })).toBeVisible();
  await exception.fill('Die Übergabe des Teilauftrags folgt.');
  await note.fill('Alle Leitungen gespült und geprüft.');
  await main.getByRole('button', { name: 'Freigeben und übergeben' }).click();
  await expectHeldWrite(page, 'preview', 'release');
  await answerHeldWrite(page, 'work_handover_gate_stale');
  const refusal = main.getByRole('alert');
  await expect(refusal).toHaveText('Die Abschlussprüfung hat sich geändert. Bitte prüfe sie erneut.');

  const openDefects = { key: 'openDefects', label: 'Mängel offen', count: 1 };
  await serverRender(page, { ...project, ...selection }, { overrideable: [missingHandover, openDefects] });
  await expect(main.getByText('Mängel offen: 1')).toBeVisible();
  await expect(main.getByText('2 Ausnahmen zu begründen', { exact: true })).toBeVisible();
  await expect(refusal, 'the refreshed checks do not hide why the release was refused').toBeVisible();
  await expect(exception).toHaveValue('Die Übergabe des Teilauftrags folgt.');
  await expect(note).toHaveValue('Alle Leitungen gespült und geprüft.');

  // A job back in execution closes the review; the reasons return with it.
  await serverRender(page, { ...project, ...selection, executionState: 'in_progress' });
  await expect(note).toHaveCount(0);
  await serverRender(
    page,
    { ...project, ...selection, executionState: 'execution_complete' },
    { overrideable: [missingHandover] },
  );
  await expect(exception).toHaveValue('Die Übergabe des Teilauftrags folgt.');
  await expect(note).toHaveValue('Alle Leitungen gespült und geprüft.');
});

for (const [state, field, action, kind] of [
  ['released', 'Grund für die Rücknahme', 'Übergabe zurücknehmen', 'withdraw'],
  ['reopened', 'Ausführung erneut öffnen', 'Zur Korrektur in Ausführung geben', 'correction'],
] as const) {
  test(`a refused ${kind} keeps its reason, beside the history of all releases`, async ({ page }) => {
    await openHandover(page, false);
    await serverRender(page, { packageVersion: 4, packageState: state, releases: RELEASES });
    const main = page.getByRole('main');
    const reason = main.getByLabel(field);
    const step = main.getByRole('button', { name: action });
    await step.click();
    await expect(reason, 'a missing reason is named at its field and sends nothing').toBeFocused();
    await reason.fill('Seriennummer fehlt im Bericht.');
    await step.click();
    await expectHeldWrite(page, kind);
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      expectedPackageVersion: 4,
      expectedExecutionVersion: 3,
      reason: 'Seriennummer fehlt im Bericht.',
    });
    await answerHeldWrite(page, 'work_handover_action_failed');
    await expect(main.getByRole('alert')).toHaveText('Die Übergabe konnte nicht gespeichert werden.');
    await expect(reason).toHaveValue('Seriennummer fehlt im Bericht.');
    await expect(
      main
        .getByRole('region', { name: 'Freigabeverlauf' })
        .getByText(/^Freigabe \d · Mit begründeten Ausnahmen prüfbar$/),
    ).toHaveText([/^Freigabe 2/, /^Freigabe 1/]);
  });
}

/** The last write is the one before it again, attempt key included, so the server never does it twice. */
async function expectRepeatedWrite(page: Page): Promise<void> {
  const [first, repeat] = await page.evaluate(() =>
    window.uiContractWrites.calls.slice(-2).map((call) => JSON.stringify(call.input)),
  );
  expect(repeat, 'the repeat sends the same request').toBe(first);
}

const REOPENINGS = {
  withdraw: ['released', 'Grund für die Rücknahme', 'Übergabe zurücknehmen'],
  correction: ['reopened', 'Ausführung erneut öffnen', 'Zur Korrektur in Ausführung geben'],
} as const;

for (const [kind, message] of [
  ['withdraw', 'Ob die Übergabe zurückgenommen wurde, ist unklar. Versuche es erneut.'],
  ['correction', 'Ob die Ausführung zur Korrektur geöffnet wurde, ist unklar. Versuche es erneut.'],
] as const) {
  test(`a ${kind} whose answer is lost says so until the page knows more`, async ({ page }) => {
    const [state, field, action] = REOPENINGS[kind];
    await openHandover(page, false);
    await serverRender(page, { packageVersion: 4, packageState: state, releases: RELEASES });
    const main = page.getByRole('main');
    await main.getByLabel(field).fill('Seriennummer fehlt im Bericht.');
    await main.getByRole('button', { name: action }).click();
    await expectHeldWrite(page, kind);
    await answerHeldWrite(page, 'lost');
    await expect(main.getByRole('alert')).toHaveText(message);
    await expect(main.getByLabel(field)).toHaveValue('Seriennummer fehlt im Bericht.');
    // A live refresh that shows no result keeps the attempt: the repeat is the same request.
    await serverRender(
      page,
      { packageVersion: 4, packageState: state, releases: RELEASES },
      { warnings: ['Keine Zeitbuchung vorhanden'] },
    );
    await main.getByRole('button', { name: action }).click();
    await expectHeldWrite(page, kind, kind);
    await expectRepeatedWrite(page);
    await answerHeldWrite(page, 'lost');
    await expect(main.getByRole('alert')).toHaveText(message);
    // The next page data shows what the server did, so the doubt ends.
    await serverRender(page, { packageVersion: 5, packageState: 'reopened', releases: RELEASES });
    await expect(main.getByRole('alert')).toHaveCount(0);
  });
}

test('a draft, a preview and a release whose answer is lost say so and keep everything typed', async ({
  page,
}) => {
  await openHandover(page, false);
  const main = page.getByRole('main');
  const note = main.getByLabel('Übergabevermerk');
  const content = main.getByLabel('Arbeitsbericht Thermostat');
  const release = main.getByRole('button', { name: 'Freigeben und übergeben' });
  const openPreview = main.getByRole('button', { name: 'Vorschau öffnen' });
  await content.check();
  await note.fill('Heizkreis entlüftet und geprüft.');

  await main.getByRole('button', { name: 'Entwurf speichern' }).click();
  await expectHeldWrite(page, 'save-draft');
  await answerHeldWrite(page, 'lost');
  await expect(
    main.getByRole('region', { name: 'Inhalte der nächsten Freigabe' }).getByRole('alert'),
  ).toHaveText('Ob der Entwurf gespeichert wurde, ist unklar. Versuche es erneut.');

  const popup = page.waitForEvent('popup');
  await openPreview.click();
  const previewTab = await popup;
  await expectHeldWrite(page, 'save-draft', 'save-draft');
  await answerHeldWrite(page, 'lost');
  await expect(main.getByRole('alert')).toHaveText(
    'Die Vorschau konnte nicht erstellt werden. Versuche es erneut.',
  );
  await expect.poll(() => previewTab.isClosed(), 'the empty preview window closes').toBe(true);

  await serverRender(page, { packageVersion: 1, packageState: 'draft', selectedSourceKeys: [SOURCE] });
  await openPreview.click();
  await expectHeldWrite(page, 'save-draft', 'save-draft', 'preview');
  await answerHeldWrite(page, null);
  await release.click();
  await expectHeldWrite(page, 'save-draft', 'save-draft', 'preview', 'release');
  await answerHeldWrite(page, 'lost');
  await expect(main.getByRole('alert')).toHaveText(
    'Ob die Übergabe freigegeben wurde, ist unklar. Versuche es erneut.',
  );
  const warnings = ['Keine Zeitbuchung vorhanden'];
  await serverRender(
    page,
    { packageVersion: 1, packageState: 'draft', selectedSourceKeys: [SOURCE] },
    { warnings },
  );
  await expect(main.getByText('Keine Zeitbuchung vorhanden')).toBeVisible();
  await release.click();
  await expectHeldWrite(page, 'save-draft', 'save-draft', 'preview', 'release', 'release');
  await expectRepeatedWrite(page);
  await answerHeldWrite(page, null);
  await expect(content).toBeChecked();
  await expect(note).toHaveValue('Heizkreis entlüftet und geprüft.');
});

test('on the phone the next step comes first and its buttons are as wide as the panel', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.uiContractHandoverWithoutSources = false;
  });
  await openContractFixture(page, 'work-handover', { stylesheet: true });
  await serverRender(
    page,
    { packageVersion: 1, packageState: 'draft', selectedSourceKeys: [SOURCE], releases: RELEASES },
    {
      overrideable: [{ key: 'openDefects', label: 'Mängel offen', count: 2 }],
      warnings: ['Keine Zeitbuchung vorhanden'],
    },
  );
  const main = page.getByRole('main');
  const path = main.getByRole('navigation', { name: 'Pfad' });
  await expect(path, 'the bar has room for the number alone').toMatchAriaSnapshot(`
    - navigation "Pfad":
      - link "Aufträge"
      - text: AUF-2026-163
  `);
  const cutOff = await path
    .locator('.truncate')
    .evaluateAll((labels) => labels.some((label) => label.scrollWidth > label.clientWidth));
  expect(cutOff, 'the number stays whole').toBe(false);
  await expect(main.getByRole('heading', { level: 2 })).toHaveText([
    'Übergabe an das Büro',
    'Abschlussprüfungen',
    'Inhalte der nächsten Freigabe',
    'Offene Prüfpunkte',
    'Freigabe',
    'Hinweise',
    'Kunde',
    'Einsatzort',
    'Auftrag',
    'Freigabeverlauf',
  ]);
  const widths = await main
    .locator('[data-pattern-region="next"]')
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
  // The panel's 16 px on both sides, inside the page's.
  expect(widths).toEqual([311, 311]);

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(path).toMatchAriaSnapshot(`
    - navigation "Pfad":
      - link "Aufträge"
      - text: Übergabe AUF-2026-163
  `);
});

test('on the phone a long content wraps in its row, and its whole label toggles it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.uiContractHandoverWithoutSources = false;
  });
  await openContractFixture(page, 'work-handover', { stylesheet: true });
  await page.evaluate(() => {
    const title = document.querySelector('label[for^="handover-source-"] span');
    if (title) title.textContent = `Druckprüfung_${'Rohinstallation'.repeat(8)}.pdf`;
  });
  const main = page.getByRole('main');
  const content = main.getByRole('checkbox', { name: /^Druckprüfung/ });
  const version = main.getByText('Freigegebener Arbeitsnachweis · Version 1');
  await version.click();
  await expect(content).toBeChecked();
  await version.click();
  await expect(content).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
