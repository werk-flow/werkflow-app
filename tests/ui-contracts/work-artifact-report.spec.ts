import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

// An Arbeitsbericht marks the fields its submit needs. A submit with an empty
// Beginn keeps the button enabled, sends nothing, names the missing Beginn and
// Ende at their fields and focuses the first. A worker who recorded time on
// the job today finds Beginn and Ende prefilled from it, and the submitted
// report shows them (werk-flow/werkflow-planning#67).

async function openNewReport(page: Page, options: Parameters<typeof openContractFixture>[2] = {}) {
  await openContractFixture(page, 'work-artifact-report', options);
  await page.getByRole('button', { name: 'Neu', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Arbeitsnachweis erstellen', exact: true });
  await dialog.getByRole('textbox', { name: 'Titel', exact: true }).fill('Wartung Heizung');
  await dialog.getByRole('textbox', { name: 'Ausgeführte Arbeiten', exact: true }).fill('Brenner gereinigt');
  return dialog;
}

test('a submit with an empty Beginn marks Beginn and Ende and focuses Beginn', async ({ page }) => {
  const dialog = await openNewReport(page);
  const start = dialog.getByRole('group', { name: 'Datum des Beginns', exact: true });
  const end = dialog.getByRole('group', { name: 'Datum des Endes', exact: true });
  await expect(dialog.getByRole('textbox', { name: 'Titel', exact: true })).toHaveAttribute(
    'aria-required',
    'true',
  );
  await expect(start).toHaveAccessibleDescription('Pflichtfeld');
  await expect(end).toHaveAccessibleDescription('Pflichtfeld');

  const submit = page.getByRole('button', { name: 'Zur Prüfung einreichen', exact: true });
  await submit.click();

  await expect(start).toBeFocused();
  await expect(start).toHaveAccessibleDescription(/Bitte gib den Beginn an\./);
  await expect(end).toHaveAccessibleDescription(/Bitte gib das Ende an\./);
  await expect(
    dialog.getByRole('textbox', { name: 'Ausgeführte Arbeiten', exact: true }),
  ).not.toHaveAttribute('aria-invalid', 'true');
  await expect(submit).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractWorkArtifacts.saves)).toEqual([]);
});

test("Beginn and Ende come from today's recorded time and show on the submitted report", async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractRecordedVisit = {
      startedAt: '2026-11-02T06:00:00.000Z',
      endedAt: '2026-11-02T11:15:00.000Z',
    };
  });
  await openNewReport(page);
  await page.getByRole('button', { name: 'Zur Prüfung einreichen', exact: true }).click();

  // The saved report's dialog carries its title.
  const report = page.getByRole('dialog', { name: 'Wartung Heizung', exact: true });
  await expect(report.getByText('Beginn', { exact: true })).toBeVisible();
  await expect(report.getByText(/02\.11\.2026.*07:00/)).toBeVisible();
  await expect(report.getByText(/02\.11\.2026.*12:15/)).toBeVisible();
  await expect(report.getByRole('button', { name: 'Verlauf (1 Version, 1 Aktion)' })).toBeVisible();
  const saves = await page.evaluate(() => window.uiContractWorkArtifacts.saves);
  expect(saves.map((save) => [save.submit, save.content.visitStartedAt, save.content.visitEndedAt])).toEqual([
    [true, '2026-11-02T06:00:00.000Z', '2026-11-02T11:15:00.000Z'],
  ]);
});

test('an empty Aufmaß position left behind by a kind switch never blocks the Arbeitsbericht', async ({
  page,
}) => {
  const dialog = await openNewReport(page);
  const kind = dialog.getByRole('combobox', { name: 'Art des Arbeitsnachweises', exact: true });
  await kind.click();
  await page.getByRole('option', { name: 'Aufmaß', exact: true }).click();
  await dialog.getByRole('button', { name: 'Position ergänzen', exact: true }).click();
  await kind.click();
  await page.getByRole('option', { name: 'Arbeitsbericht', exact: true }).click();

  await page.getByRole('button', { name: 'Als Entwurf speichern', exact: true }).click();

  await expect(page.getByRole('dialog', { name: 'Wartung Heizung', exact: true })).toBeVisible();
  const saves = await page.evaluate(() => window.uiContractWorkArtifacts.saves);
  expect(saves.map((save) => [save.kind, save.content.measurementLines])).toEqual([
    ['work_report', undefined],
  ]);
});

// The line „Arbeitsnachweise werden aktualisiert…“ stood below the list during each read. It pushed every
// later section down and up again, so a tap on „Hochladen“ below could miss.
for (const width of [375, 1024])
  test(`the list reads again without moving the sections below it at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 });
    await openNewReport(page, { stylesheet: true });
    await page.getByRole('button', { name: 'Als Entwurf speichern', exact: true }).click();
    const report = page.getByRole('dialog', { name: 'Wartung Heizung', exact: true });
    await expect(report).toBeVisible();
    const section = page.getByTestId('work-artifacts-section');
    const height = () => section.evaluate((element) => element.getBoundingClientRect().height);
    const settledHeight = await height();

    await page.evaluate(() => {
      window.uiContractWorkArtifacts.holdList = true;
    });
    const footer = report.locator('[data-slot="dialog-footer"]');
    await footer.getByRole('button', { name: 'Schließen', exact: true }).click();
    await expect(report).toHaveCount(0);
    const refreshing = section.getByRole('status', { name: 'Arbeitsnachweise werden aktualisiert' });
    await page.waitForFunction(() => window.uiContractWorkArtifacts.releaseList !== undefined);
    expect(await height(), 'the section keeps its height while its list reads again').toBe(settledHeight);
    await expect(refreshing).toBeVisible();

    await page.evaluate(() => window.uiContractWorkArtifacts.releaseList?.());
    await expect(refreshing).toHaveCount(0);
    expect(await height(), 'the section keeps its height once the list has answered').toBe(settledHeight);
  });
