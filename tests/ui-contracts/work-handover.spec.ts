import { expect, test, type Page } from '@playwright/test';
import type { WorkHandoverGates } from '@/components/auftraege/handover/work-handover-gates';
import type { WorkHandoverPackageState, WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { firstOpenWorkspace } from './example-handover';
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
  await expect(main.getByText('Wähle oben mindestens einen Inhalt aus.', { exact: false })).toBeVisible();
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
  await expect(main.getByText('1 begründbare Ausnahme', { exact: true })).toBeVisible();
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

const releaseNumber = (number: number) => ({
  id: `9a000000-0000-4000-8000-00000000020${number}`,
  release_number: number,
  commercial_readiness: 'ready_with_exceptions' as const,
  reviewed_at: `2026-11-0${number}T08:00:00.000Z`,
  package_document_id: '9a000000-0000-4000-8000-000000000300',
  overridden_gates: [],
  override_reason: null,
});
const NEWEST = releaseNumber(2);
const RELEASES = [NEWEST, releaseNumber(1)];

// Named fields: the whole workspace holds JSON, whose type Playwright's argument type cannot resolve.
type HandoverPatch = {
  packageVersion: number;
  packageState: WorkHandoverPackageState;
  executionState?: WorkHandoverWorkspace['executionState'];
  selectedSourceKeys?: string[];
  releases?: typeof RELEASES;
  currentReleaseId?: string;
  currentReleaseNumber?: number;
  commercialReadiness?: (typeof NEWEST)['commercial_readiness'];
  targetSnapshot?: WorkHandoverWorkspace['targetSnapshot'];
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

for (const [state, field, action, kind, newest] of [
  [
    'released',
    'Grund für die Rücknahme',
    'Übergabe zurücknehmen',
    'withdraw',
    'Freigabe 2 · Mit begründeten Ausnahmen prüfbar',
  ],
  [
    'reopened',
    'Ausführung erneut öffnen',
    'Zur Korrektur in Ausführung geben',
    'correction',
    'Freigabe 2 · Zurückgenommen',
  ],
] as const) {
  test(`a refused ${kind} keeps its reason, beside the history of all releases`, async ({ page }) => {
    await openHandover(page, false);
    await serverRender(page, {
      packageVersion: 4,
      packageState: state,
      releases: RELEASES,
      currentReleaseId: NEWEST.id,
      currentReleaseNumber: 2,
      commercialReadiness: 'ready_with_exceptions',
    });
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
      main.getByRole('region', { name: 'Freigabeverlauf' }).getByText(/^Freigabe \d · /),
      'a release that was taken back says so',
    ).toHaveText([newest, 'Freigabe 1 · Zurückgenommen']);
    await expect(main.getByRole('region', { name: 'Übergabe', exact: true })).toContainText(newest);
  });
}

const IN_REVIEW: HandoverPatch = { packageVersion: 4, packageState: 'draft', selectedSourceKeys: [SOURCE] };
const RELEASED: HandoverPatch = { packageVersion: 4, packageState: 'released' };
const WITHDRAWN: HandoverPatch = { packageVersion: 4, packageState: 'reopened' };
for (const { action, field, kind, before, after } of [
  { action: 'Entwurf speichern', field: null, kind: 'save-draft', before: IN_REVIEW, after: RELEASED },
  {
    action: 'Übergabe zurücknehmen',
    field: 'Grund für die Rücknahme',
    kind: 'withdraw',
    before: RELEASED,
    after: WITHDRAWN,
  },
  {
    action: 'Zur Korrektur in Ausführung geben',
    field: 'Ausführung erneut öffnen',
    kind: 'correction',
    before: WITHDRAWN,
    after: { ...WITHDRAWN, executionState: 'in_progress' },
  },
] as const) {
  test(`a ${kind} refused because someone else was faster stays explained after its button is gone`, async ({
    page,
  }) => {
    await openHandover(page, false);
    await serverRender(page, before);
    const main = page.getByRole('main');
    const button = main.getByRole('button', { name: action });
    if (field) await main.getByLabel(field).fill('Seriennummer fehlt im Bericht.');
    await button.click();
    await expectHeldWrite(page, kind);
    await answerHeldWrite(page, 'work_handover_stale_version');
    const refusal = main.getByRole('alert');
    await expect(refusal).toHaveText('Die Übergabe wurde inzwischen geändert. Die Seite wird aktualisiert.');
    await serverRender(page, { ...after, packageVersion: 5 });
    await expect(button).toHaveCount(0);
    await expect(refusal, 'the step takes the refusal over').toHaveText(
      'Die Übergabe wurde inzwischen geändert. Die Seite wird aktualisiert.',
    );
  });
}

/** A draft in review with a finished preview, which asks for the release. */
async function openPreviewedHandover(page: Page) {
  await openHandover(page, false);
  await serverRender(page, IN_REVIEW);
  const main = page.getByRole('main');
  const popup = page.waitForEvent('popup');
  await main.getByRole('button', { name: 'Vorschau öffnen' }).click();
  await popup;
  await expectHeldWrite(page, 'preview');
  await answerHeldWrite(page, null);
  const done = main.getByText('Vorschau erstellt.', { exact: false });
  const release = main.getByRole('button', { name: 'Freigeben und übergeben' });
  await expect(done).toBeVisible();
  await expect(release).toBeEnabled();
  return { main, done, release };
}

test('a finished preview stops asking for the release once someone else released the handover, also after its withdrawal', async ({
  page,
}) => {
  const { main, done, release } = await openPreviewedHandover(page);
  await serverRender(page, { ...RELEASED, packageVersion: 5 });
  await expect(main.getByRole('button', { name: 'Übergabe zurücknehmen' })).toBeVisible();
  await expect(done).toHaveCount(0);
  await serverRender(page, { ...WITHDRAWN, packageVersion: 6 });
  await expect(release).toBeDisabled();
  await expect(done).toHaveCount(0);
});

test('a preview ends when the customer data it shows changes, because the server refuses its release', async ({
  page,
}) => {
  const { main, done, release } = await openPreviewedHandover(page);
  const { targetSnapshot } = firstOpenWorkspace(true);
  await serverRender(page, { ...IN_REVIEW, targetSnapshot: { ...targetSnapshot } });
  await expect(release, 'a refresh that confirms the data keeps the preview').toBeEnabled();
  await serverRender(page, {
    ...IN_REVIEW,
    targetSnapshot: { ...targetSnapshot, customerName: 'Familie Neu' },
  });
  await expect(release).toBeDisabled();
  await expect(done).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Vorschau öffnen' })).toBeEnabled();
});

test('a failed refresh keeps the selection and the typed note, blocked until the retry succeeds', async ({
  page,
}) => {
  await openHandover(page, false);
  const main = page.getByRole('main');
  const source = main.getByLabel('Arbeitsbericht Thermostat');
  const note = main.getByLabel('Übergabevermerk');
  await source.check();
  await note.fill('Heizkreis entlüftet und geprüft.');
  await page.evaluate(() => window.uiContractHandoverReadFails?.());
  await expect(main.getByText('eventuell nicht mehr aktuell', { exact: false })).toBeVisible();
  await expect(main.locator('[data-slot="stale-content"]')).toHaveAttribute('inert', '');
  await expect(note).toHaveValue('Heizkreis entlüftet und geprüft.');
  await main.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(main.locator('[data-slot="stale-content"]')).toHaveCount(0);
  await expect(source).toBeChecked();
  await expect(note).toHaveValue('Heizkreis entlüftet und geprüft.');
  await expect(main.getByRole('button', { name: 'Vorschau öffnen' })).toBeEnabled();
});

test('a long filename wraps on the phone and its whole label toggles the source', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.uiContractHandoverWithoutSources = false;
  });
  await openContractFixture(page, 'work-handover', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractHandoverServerRender?.({
      availableSources: [
        {
          key: 'document:1',
          kind: 'document_version',
          label: `Druckprüfung_${'Rohinstallation'.repeat(8)}.pdf`,
          description: 'Dokument · Version 1',
          workArtifactRevisionId: null,
          documentId: '9a000000-0000-4000-8000-000000000300',
          documentVersionNumber: 1,
          documentStoragePath: null,
          childHandoverReleaseId: null,
        },
      ],
    });
  });
  const main = page.getByRole('main');
  const content = main.getByRole('checkbox', { name: /^Druckprüfung/ });
  const version = main.getByText('Dokument · Version 1');
  await version.click();
  await expect(content).toBeChecked();
  await version.click();
  await expect(content).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('keyboard selection enables preview and a running clock or changed selection blocks release', async ({
  page,
}) => {
  await openHandover(page, false);
  const main = page.getByRole('main');
  const work = main.getByRole('link', { name: 'Auftrag öffnen' });
  const save = main.getByRole('button', { name: 'Entwurf speichern' });
  const source = main.getByRole('checkbox', { name: /Arbeitsbericht Thermostat/ });
  const preview = main.getByRole('button', { name: 'Vorschau öffnen' });
  const release = main.getByRole('button', { name: 'Freigeben und übergeben' });
  await expect(preview).toBeDisabled();
  await work.focus();
  await page.keyboard.press('Tab');
  await expect(save, 'the blocked release and preview are no stops on the way').toBeFocused();
  await page.keyboard.press('Tab');
  await expect(source).toBeFocused();
  await page.keyboard.press('Space');
  await expect(source).toBeChecked();
  await page.keyboard.press('Shift+Tab');
  await expect(save).toBeFocused();
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'save-draft');
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(preview).toBeDisabled();
  await answerHeldWrite(page, null);
  const draft: HandoverPatch = { packageVersion: 1, packageState: 'draft', selectedSourceKeys: [SOURCE] };
  await serverRender(page, draft);
  await expect(save).toBeEnabled();
  await expect(preview).toBeEnabled();
  await expect(release).toBeDisabled();

  const popup = page.waitForEvent('popup');
  await preview.press('Enter');
  await popup;
  await expectHeldWrite(page, 'save-draft', 'preview');
  await answerHeldWrite(page, null);
  await expect(release).toBeEnabled();
  await serverRender(page, draft, { activeClocks: 1 });
  await expect(preview).toBeDisabled();
  await expect(release).toBeDisabled();
  await serverRender(page, draft, {});
  await expect(release).toBeEnabled();
  await source.press('Space');
  await expect(source).not.toBeChecked();
  await expect(preview).toBeDisabled();
  await source.press('Space');
  await expect(preview).toBeEnabled();
  await expect(release).toBeDisabled();
});

test('a refused keyboard download closes the popup and leaves withdrawal usable', async ({ page }) => {
  await openHandover(page, false);
  const documentId = '9a000000-0000-4000-8000-000000000300';
  await page.evaluate(
    (id) =>
      window.uiContractHandoverServerRender?.({
        packageVersion: 4,
        packageState: 'released',
        currentReleaseDocumentId: id,
        currentReleaseNumber: 2,
      }),
    documentId,
  );
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Freigabe 2', exact: true })).toBeVisible();
  const download = main.getByRole('button', { name: 'Dokument herunterladen' });
  const withdraw = main.getByRole('button', { name: 'Übergabe zurücknehmen' });
  await main.getByRole('link', { name: 'Auftrag öffnen' }).focus();
  await page.keyboard.press('Tab');
  await expect(download).toBeFocused();
  const popup = page.waitForEvent('popup');
  await page.keyboard.press('Enter');
  const opened = await popup;
  await expectHeldWrite(page, 'document');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toBe(documentId);
  await expect(download).toHaveAttribute('aria-busy', 'true');
  await expect(withdraw).toBeDisabled();
  await answerHeldWrite(page, 'document_not_found');
  await expect(main.getByRole('alert')).toBeVisible();
  await expect.poll(() => opened.isClosed()).toBe(true);
  await expect(withdraw).toBeEnabled();
});
