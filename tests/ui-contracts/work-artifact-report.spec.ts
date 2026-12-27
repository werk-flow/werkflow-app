import { expect, test, type Page } from '@playwright/test';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { settleTransitions } from '../../lib/testing/scheme';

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

test('a draft refuses each date before 1900 at its field and sends nothing', async ({ page }) => {
  // Half past midnight in Berlin, still the day before in UTC.
  await page.clock.setFixedTime('2026-12-26T23:30:00Z');
  const dialog = await openNewReport(page);
  const draft = page.getByRole('button', { name: 'Als Entwurf speichern', exact: true });
  const saves = () => page.evaluate(() => window.uiContractWorkArtifacts.saves);
  const captured = dialog.getByRole('group', { name: 'Erfassungsdatum', exact: true });
  // „Nächster Besuch“ is the only date without a name of its own.
  const nextVisit = dialog.getByRole('group', { name: 'Datum', exact: true });
  for (const date of [captured, nextVisit]) {
    await date.focus();
    await page.keyboard.type('1511202');
  }
  await draft.click();
  await expect(captured).toBeFocused();
  await expect(captured).toHaveAccessibleDescription('Bitte wähle ein gültiges Datum.');
  await expect(nextVisit).toHaveAccessibleDescription('Bitte wähle ein gültiges Datum.');
  expect(await saves()).toEqual([]);

  await page.keyboard.type('15112026');
  await expect(captured).not.toHaveAccessibleDescription('Bitte wähle ein gültiges Datum.');
  await draft.click();
  await expect(nextVisit).toBeFocused();
  expect(await saves()).toEqual([]);

  await page.keyboard.type('20112026');
  await draft.click();
  await expect(page.getByRole('dialog', { name: 'Wartung Heizung', exact: true })).toBeVisible();
  expect((await saves()).map((save) => formatBerlinLocalDate(save.capturedAt))).toEqual(['2026-11-15']);
});

test('a refused draft focuses the first invalid field on the screen, a year before 1900 included', async ({
  page,
}) => {
  const dialog = await openNewReport(page);
  const kind = dialog.getByRole('combobox', { name: 'Art des Arbeitsnachweises', exact: true });
  await kind.click();
  await page.getByRole('option', { name: 'Aufmaß', exact: true }).click();
  // The closed list hands the focus back; keys typed before that would miss the date.
  await expect(kind).toBeFocused();
  const day = dialog.getByRole('group', { name: 'Aufmaßdatum', exact: true });
  const place = dialog.getByRole('textbox', { name: 'Aufmaßort', exact: true });
  await day.focus();
  await page.keyboard.type('1511202');
  await page.getByRole('button', { name: 'Als Entwurf speichern', exact: true }).click();
  await expect(place).toHaveAttribute('aria-invalid', 'true');
  await expect(day).toBeFocused();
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
// later section down and up again, so a tap on „Hochladen“ below could miss. A person can also enlarge
// the text, where a sign beside the title would push „Neu“ aside.
test('the list reads again without moving „Neu“ or the sections below', async ({ page }) => {
  // The page's own side padding: the section is as narrow as on the job page.
  const extraCss = `${appFonts()} main { padding-inline: 1rem; }`;
  await openNewReport(page, { stylesheet: true, extraCss });
  await page.getByRole('button', { name: 'Als Entwurf speichern', exact: true }).click();
  const report = page.getByRole('dialog', { name: 'Wartung Heizung', exact: true });
  await expect(report).toBeVisible();
  await page.evaluate(() => {
    window.uiContractWorkArtifacts.holdList = true;
  });
  const footer = report.locator('[data-slot="dialog-footer"]');
  await footer.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(report).toHaveCount(0);

  const section = page.getByTestId('work-artifacts-section');
  const layouts = async () => {
    const measured = [];
    for (const { width, text } of [
      { width: 375, text: 16 },
      { width: 375, text: 20 },
      { width: 1024, text: 16 },
    ]) {
      await page.setViewportSize({ width, height: 768 });
      await page.evaluate(async (size) => {
        document.documentElement.style.fontSize = `${size}px`;
        await document.fonts.ready;
      }, text);
      // A pressed „Neu“ glides back for 100 ms.
      await settleTransitions(page);
      const height = (await section.boundingBox())?.height;
      const create = await section.getByRole('button', { name: 'Neu', exact: true }).boundingBox();
      measured.push({ width, text, height, create });
    }
    return measured;
  };
  const refreshing = section.getByRole('status', { name: 'Arbeitsnachweise werden aktualisiert' });
  await page.waitForFunction(() => window.uiContractWorkArtifacts.releaseList !== undefined);
  await expect.soft(refreshing).toBeVisible();
  await expect(section.getByRole('heading', { name: 'Arbeitsnachweise', exact: true })).toBeVisible();
  const during = await layouts();

  await page.evaluate(() => window.uiContractWorkArtifacts.releaseList?.());
  await expect(refreshing).toHaveCount(0);
  expect(during, 'the layout during the read is the layout after it').toEqual(await layouts());
});

// The sign stays transparent for its first second. When it took the count's place, each short read made
// the number vanish and come back with nothing instead.
test('the count of a filled list stays visible while the list reads again', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 768 });
  await openContractFixture(page, 'work-artifact-customer-decision', { stylesheet: true });
  const section = page.getByTestId('work-artifacts-section');
  const create = section.getByRole('button', { name: 'Neu', exact: true });
  const place = await create.boundingBox();
  await section.getByRole('button', { name: /^Wartung Heizung/ }).click();
  const report = page.getByRole('dialog', { name: 'Wartung Heizung', exact: true });
  await expect(report).toBeVisible();
  await page.evaluate(() => {
    window.uiContractWorkArtifacts.holdList = true;
  });
  const footer = report.locator('[data-slot="dialog-footer"]');
  await footer.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(report).toHaveCount(0);
  await page.waitForFunction(() => window.uiContractWorkArtifacts.releaseList !== undefined);
  await expect(section.getByRole('status', { name: 'Arbeitsnachweise werden aktualisiert' })).toBeVisible();
  await expect(section.getByText('1', { exact: true })).toBeVisible();
  await settleTransitions(page);
  expect(await create.boundingBox()).toEqual(place);
});
