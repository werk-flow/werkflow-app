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

test('draft guidance precedes save on phones and sits below the heading and save on desktop', async ({
  page,
}) => {
  await openContractFixture(page, 'work-handover', { stylesheet: true });
  const title = 'Inhalte der nächsten Freigabe';
  const section = page.getByRole('region', { name: title, exact: true });
  const heading = section.getByRole('heading', { name: title, exact: true });
  const guidance = section.getByText(/^Arbeitsnachweise sind intern/);
  const save = section.getByRole('button', { name: 'Entwurf speichern', exact: true });
  await expect(section).toHaveText(/Inhalte der nächsten Freigabe1Arbeitsnachweise .*Entwurf speichern/);
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 812 });
    const [label, note, button] = await Promise.all([
      heading.boundingBox(),
      guidance.boundingBox(),
      save.boundingBox(),
    ]);
    if (!label || !note || !button) throw new Error(`Incomplete source heading at ${width}px`);
    expect(note.x).toBe(label.x);
    if (width < 768) {
      expect(note.y - label.y - label.height).toBeGreaterThanOrEqual(4);
      expect(button.y - note.y - note.height).toBe(6);
      expect(button.x).toBe(label.x);
    } else {
      expect(button.x).toBeGreaterThan(label.x + label.width);
      expect(button.y).toBeLessThanOrEqual(label.y);
      expect(note.y).toBe(button.y + button.height);
    }
  }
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
  const save = main.getByRole('button', { name: 'Entwurf speichern' });
  const source = main.getByRole('checkbox', { name: /Arbeitsbericht Thermostat/ });
  const preview = main.getByRole('button', { name: 'Vorschau öffnen' });
  const release = main.getByRole('button', { name: 'Freigeben und übergeben' });
  await expect(preview).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(save).toBeFocused();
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
  const region = page.getByRole('region', { name: 'Freigabe 2', exact: true });
  const download = region.getByRole('button', { name: 'Dokument herunterladen' });
  const withdraw = region.getByRole('button', { name: 'Übergabe zurücknehmen' });
  await expect(download).toBeVisible();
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
  await expect(region.getByRole('alert')).toBeVisible();
  await expect.poll(() => opened.isClosed()).toBe(true);
  await expect(withdraw).toBeEnabled();
});
