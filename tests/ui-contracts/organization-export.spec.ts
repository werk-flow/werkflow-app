import { expect, test, type Page } from '@playwright/test';
import type { OrganizationExportView } from '@/lib/org-export/view';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The organization export acknowledges each step in its first frame: the
// start button says „Export wird erstellt“ while the export runs, and the part
// being built shows its spinner while its build is open. A refused part keeps
// its reason on its row, which announces it, and the next part still builds.
// No banner repeats it. A part whose failure a new build cannot fix, such as a missing
// original, says why and is not offered again (werk-flow/werkflow-planning#287).
test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'organization-export', { heading: 'Datenexport' });
});

const PARTS = {
  data: { id: 'contract-part-data', partNumber: 1, kind: 'data', fileCount: 0, fileBytes: 0 },
  files: { id: 'contract-part-files', partNumber: 2, kind: 'files', fileCount: 1, fileBytes: 2048 },
} as const;
const EXPORT = {
  id: 'contract-export',
  requestedAt: '2026-11-08T09:00:00.000Z',
  fileCount: 1,
  fileBytes: 2048,
} as const;
const READY = { state: 'ready', expiresAt: '2099-11-15T09:00:00.000Z', failureReason: null } as const;

/** Renders another read, as the route's refresh or an organization switch would; null is a failed one. */
const renderRead = (page: Page, exports: OrganizationExportView[] | null, organizationId?: string) =>
  page.evaluate((change) => window.uiContractOrganizationExports?.(change), {
    exports,
    ...(organizationId && { organizationId }),
  });

/** Waits until the surface has issued these writes, in order, and holds the last open. */
async function expectHeldWrites(page: Page, writes: readonly (readonly [string, unknown])[]): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        calls: window.uiContractWrites.calls.map((call) => [call.kind, call.input]),
        open: window.uiContractWrites.answer !== null,
      })),
    )
    .toEqual({ calls: writes, open: true });
}

/** From here on the spec renders the page that a write's answer brings along. */
const holdAnswers = (page: Page) =>
  page.evaluate(() => {
    window.uiContractHeldExportAnswers = 0;
  });
const expectAnswers = (page: Page, count: number) =>
  expect.poll(() => page.evaluate(() => window.uiContractHeldExportAnswers)).toBe(count);
const writeCount = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.length);

test('a refused part says so on its row alone, while the next part builds', async ({ page }) => {
  const start = page.getByRole('button', { name: /Export starten/ });
  await start.click();
  // The start waits through all the parts, so its button names the run until the last one answered.
  const running = page.getByRole('button', { name: 'Export wird erstellt', exact: true });
  await expect(running).toBeDisabled();
  await expectHeldWrite(page, 'start-export');
  await answerHeldWrite(page, null);

  const rows = page.getByTestId('organization-export').getByRole('listitem');
  const dataRow = rows.filter({ hasText: 'Teil 1: Daten und Dokumentenverzeichnis' });
  const fileRow = rows.filter({ hasText: 'Teil 2: 2 Dateien' });
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
  ]);
  await expect(dataRow.getByRole('status', { name: 'Teil 1 wird erstellt', exact: true })).toBeVisible();
  await expect(dataRow).toContainText('Wird erstellt');
  await expect(fileRow).toContainText('Ausstehend');
  await answerHeldWrite(page, 'export_part_failed');

  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
    ['build-part', 'contract-part-files'],
  ]);
  await expect(dataRow.getByRole('status')).toHaveCount(0);
  await expect(dataRow).toContainText('Der Teil konnte nicht erstellt werden. Versuche es erneut.');
  await expect(fileRow.getByRole('status', { name: 'Teil 2 wird erstellt', exact: true })).toBeVisible();
  await expect(running).toBeDisabled();
  await answerHeldWrite(page, null);

  await expect(start).toBeEnabled();
  // One alert, the row's own: it reaches screen readers and covers nothing.
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(dataRow.getByRole('alert')).toHaveText(
    'Der Teil konnte nicht erstellt werden. Versuche es erneut.',
  );
});

test('a part with a missing original says why and is not built again, while a failed part is', async ({
  page,
}) => {
  const start = page.getByRole('button', { name: /Export starten/ });
  await start.click();
  await expectHeldWrite(page, 'start-export');
  await answerHeldWrite(page, null);

  const card = page.getByTestId('organization-export');
  const dataRow = card.getByRole('listitem').filter({ hasText: 'Teil 1: Daten und Dokumentenverzeichnis' });
  const fileRow = card.getByRole('listitem').filter({ hasText: 'Teil 2: 2 Dateien' });
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
  ]);
  await answerHeldWrite(page, 'export_part_failed');
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
    ['build-part', 'contract-part-files'],
  ]);
  await answerHeldWrite(page, 'storage_object_missing');

  await expect(fileRow).toContainText('Eine Originaldatei fehlt im Speicher. Starte einen neuen Export.');
  await expect(dataRow).toContainText('Der Teil konnte nicht erstellt werden. Versuche es erneut.');
  await expect(page.getByRole('alert')).toHaveCount(2);
  await expect(card).toContainText('Ein Teil fehlt noch.');

  await card.getByRole('button', { name: 'Fehlende Teile erstellen' }).click();
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
    ['build-part', 'contract-part-files'],
    ['build-part', 'contract-part-data'],
  ]);
  await answerHeldWrite(page, null);
  await expect(start).toBeEnabled();
});

test('a refused start keeps the reason at the button', async ({ page }) => {
  const start = page.getByRole('button', { name: /Export starten/ });
  await start.click();
  await expectHeldWrite(page, 'start-export');
  await answerHeldWrite(page, 'export_plan_stale');
  await expect(
    page.getByRole('alert').filter({
      hasText: 'Während des Starts haben sich Dokumente geändert. Starte den Export noch einmal.',
    }),
  ).toBeVisible();
  await expect(start).toBeEnabled();
});

test('each part shows its state and offers only the step that state allows', async ({ page }) => {
  await renderRead(page, [
    {
      ...EXPORT,
      parts: [
        { ...PARTS.data, ...READY },
        { ...PARTS.files, state: 'failed', expiresAt: null, failureReason: 'build_failed' },
      ],
    },
    {
      ...EXPORT,
      id: 'older-export',
      requestedAt: '2026-10-01T07:30:00.000Z',
      parts: [{ ...PARTS.data, id: 'older-part', state: 'expired', expiresAt: null, failureReason: null }],
    },
  ]);
  await expect(page.getByRole('heading', { name: 'Export vom 08.11.2026, 10:00' })).toBeVisible();
  await expect(page.getByRole('main').getByText('1 Datei, 2,0 KB · 1 von 2 Teilen fertig')).toBeVisible();
  const exports = page.getByTestId('organization-export');
  const latest = exports.filter({ hasText: 'Teil 2' });
  const older = exports.filter({ hasText: 'Gelöscht' });

  const ready = latest.getByRole('listitem').filter({ hasText: 'Teil 1: Daten und Dokumentenverzeichnis' });
  await expect(ready).toContainText('Bereit bis 15.11.2099');
  await ready.getByRole('button', { name: 'Herunterladen' }).click();
  await expect(ready).toContainText('Der Download konnte nicht vorbereitet werden. Versuche es erneut.');

  const failed = latest.getByRole('listitem').filter({ hasText: 'Teil 2: 1 Datei, 2,0 KB' });
  await expect(failed).toContainText('Fehlgeschlagen');
  await expect(older.getByRole('button')).toHaveCount(0);
  await expect(older).toContainText('Starte dafür einen neuen Export.');
  await failed.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expectHeldWrite(page, 'build-part');
  await answerHeldWrite(page, null);
});

test('without an export the page says why and points to the start above', async ({ page }) => {
  await renderRead(page, []);
  await expect(page.getByRole('heading', { name: 'Exporte' })).toBeVisible();
  await expect(
    page.getByRole('main').getByText('Starte oben einen Export, um alles herunterzuladen.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export starten' })).toBeEnabled();
});

test('a failed refresh keeps the running export and holds the page until a read works again', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Export starten' }).click();
  await expectHeldWrite(page, 'start-export');
  await answerHeldWrite(page, null);
  const row = page
    .getByTestId('organization-export')
    .getByRole('listitem')
    .filter({ hasText: 'Teil 1: Daten und Dokumentenverzeichnis' });
  await expect(row).toContainText('Wird erstellt');

  await renderRead(page, null);
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(row).toContainText('Wird erstellt');

  await renderRead(page, [{ ...EXPORT, parts: [{ ...PARTS.data, ...READY }] }]);
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export wird erstellt' })).toBeDisabled();
});

test("a failed read offers its retry and no start, and never another organization's exports", async ({
  page,
}) => {
  await expect(page.getByTestId('organization-export')).toBeVisible();
  await renderRead(page, null, '00000000-0000-4000-8000-0000000000b2');
  await expect(page.getByRole('main').getByText('Datenexporte konnten nicht geladen werden')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(page.getByTestId('organization-export')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export starten' })).toHaveCount(0);
});

test('failed parts without a row say so beside the start', async ({ page }) => {
  await renderRead(page, []);
  await holdAnswers(page);
  await page.getByRole('button', { name: 'Export starten' }).click();
  await expectHeldWrite(page, 'start-export');
  await answerHeldWrite(page, null);
  // Its read failed, so the page never learns of the new export.
  await expectAnswers(page, 1);
  await renderRead(page, null);
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
  ]);
  await answerHeldWrite(page, 'export_part_failed');
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
    ['build-part', 'contract-part-files'],
  ]);
  await answerHeldWrite(page, 'export_part_failed');
  await expectAnswers(page, 3);
  await renderRead(page, []);
  const form = page.getByRole('form', { name: 'Organisation exportieren' });
  await expect(form.getByRole('alert')).toHaveText('2 Teile konnten nicht erstellt werden.');

  await renderRead(page, [
    {
      ...EXPORT,
      parts: [
        { ...PARTS.data, state: 'failed', expiresAt: null, failureReason: 'build_failed' },
        { ...PARTS.files, state: 'failed', expiresAt: null, failureReason: 'build_failed' },
      ],
    },
  ]);
  await expect(form.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('organization-export').getByRole('alert')).toHaveCount(2);
});

const NEW_EXPORT: OrganizationExportView = {
  ...EXPORT,
  parts: [{ ...PARTS.data, state: 'pending', expiresAt: null, failureReason: null }],
};

test('a new export is on the page before its first part is built, and a second tap starts none', async ({
  page,
}) => {
  await renderRead(page, []);
  await holdAnswers(page);
  await page.getByRole('button', { name: 'Export starten' }).dblclick();
  await expectHeldWrites(page, [['start-export', null]]);
  await answerHeldWrite(page, null);
  await expectAnswers(page, 1);
  await expect(page.getByRole('button', { name: 'Export wird erstellt' })).toBeDisabled();

  // A read from before the start still knows nothing of the export, so the build goes on waiting.
  await renderRead(page, []);
  await expect(page.getByRole('main').getByText('Noch keine Exporte.')).toBeVisible();
  expect(await writeCount(page)).toBe(1);

  await renderRead(page, [NEW_EXPORT]);
  const row = page.getByTestId('organization-export').getByRole('listitem');
  await expect(row).toContainText('Wird erstellt');
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
  ]);

  // The row keeps saying so until the page shows what became of the part.
  await answerHeldWrite(page, null);
  await expectAnswers(page, 2);
  await expect(row).toContainText('Wird erstellt');
  await renderRead(page, [{ ...EXPORT, parts: [{ ...PARTS.data, ...READY }] }]);
  await expect(row).toContainText('Bereit bis');
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
    ['build-part', 'contract-part-files'],
  ]);
});

test('a page that never shows the new export holds the first build back for ten seconds at most', async ({
  page,
}) => {
  await page.clock.install();
  await renderRead(page, []);
  await holdAnswers(page);
  await page.getByRole('button', { name: 'Export starten' }).click();
  await expectHeldWrite(page, 'start-export');
  await answerHeldWrite(page, null);
  await expectAnswers(page, 1);
  expect(await writeCount(page)).toBe(1);
  await page.clock.fastForward(10_000);
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
  ]);
});

test('a page that is gone does not hold back the parts still to build', async ({ page }) => {
  await page.getByRole('button', { name: 'Export starten' }).click();
  await expectHeldWrite(page, 'start-export');
  await answerHeldWrite(page, null);
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
  ]);
  await holdAnswers(page);
  await renderRead(page, [], '00000000-0000-4000-8000-0000000000b2');
  await expect(page.getByRole('main').getByText('Noch keine Exporte.')).toBeVisible();
  await answerHeldWrite(page, null);
  await expectHeldWrites(page, [
    ['start-export', null],
    ['build-part', 'contract-part-data'],
    ['build-part', 'contract-part-files'],
  ]);
});
