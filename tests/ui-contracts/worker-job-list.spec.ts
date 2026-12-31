import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

async function openAssigned(page: Page, project = false) {
  await page.addInitScript((value) => {
    window.workerListContract = true;
    window.projectListContract = value;
  }, project);
  await openContractFixture(page, 'job-list-filters', { stylesheet: true, heading: 'Meine Aufträge' });
}

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`assigned figures lead to the interrupted list and own calendar at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openAssigned(page);
    const main = page.getByRole('main');
    await expect(main).toContainText('2 Einträge');
    const interrupted = main.getByRole('link', { name: '1 unterbrochen Ansehen' });
    const calendar = main.getByRole('link', { name: '1 in Ausführung Im Kalender' });
    await expect(interrupted).toHaveAttribute('href', '/auftraege?active_status=interrupted');
    await expect(calendar).toHaveAttribute('href', '/kalender');
    for (const link of [interrupted, calendar]) {
      const box = await link.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await expect(main).not.toContainText('Planen');
    await expect(main.locator('[data-pattern-region="primary"]').getByRole('button')).toHaveCount(0);
    await expect(main.getByRole('button', { name: /Erstellen|Bearbeiten|Löschen|Aktionen/ })).toHaveCount(0);
    await expect(main.getByRole('link', { name: 'Heizkörper entlüften', exact: true })).toHaveAttribute(
      'href',
      '/auftraege/AUF-2026-155',
    );
    await expect(main.getByRole('complementary')).toHaveCount(width === 1920 ? 1 : 0);
  });
}

test('the preview keeps a direct link, returns focus on close and drops reassigned work in the next read', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openAssigned(page);
  const pane = page.getByRole('complementary');
  await expect(pane).toContainText('Hafenweg 12');
  await expect(pane).toContainText('Gärtnerei');
  await expect(pane).not.toContainText('Interne Notiz');
  await expect(pane.getByRole('link')).toHaveCount(1);
  const open = pane.getByRole('link', { name: 'Öffnen', exact: true });
  await expect(open).toHaveAttribute('href', '/auftraege/AUF-2026-155');
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Heizkörper entlüften' })).toBeFocused();
  const first = page.getByRole('row').filter({ hasText: 'Heizkörper entlüften' });
  await first.getByRole('cell').filter({ hasText: 'Unterbrochen' }).click();
  await expect(pane).toContainText('Hafenweg 12');
  await page.getByRole('button', { name: 'Neu zugeteilt' }).click();
  await expect(open).toHaveAttribute('href', '/auftraege/AUF-2026-156');
  await expect(pane).not.toContainText('Hafenweg 12');
  await expect(page.getByRole('main')).toContainText('1 Eintrag');
});

test('a failed refresh holds assigned work inert and a failed organization change clears it', async ({
  page,
}) => {
  await openAssigned(page);
  const main = page.getByRole('main');
  await page.evaluate(() => window.failWorkRead());
  await expect(main).toContainText('Heizkörper entlüften');
  const stale = main.locator('[data-slot="stale-content"]');
  await expect(stale).toHaveJSProperty('inert', true);
  await expect(stale.getByRole('link', { includeHidden: true, name: 'Heizkörper entlüften' })).toHaveCount(2);
  const retry = main.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await retry.click();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
  await page.getByRole('button', { name: 'Betrieb wechseln' }).click();
  await expect(main.getByRole('alert')).toBeVisible();
  await expect(main).not.toContainText('Heizkörper entlüften');
  await expect(main).not.toContainText('2 Einträge');
  await expect(retry).toBeVisible();
  await expect(main.getByRole('textbox', { name: 'Aufträge durchsuchen' })).toHaveValue('');
  await expect(main.getByRole('tab', { name: 'Alle', exact: true })).toBeVisible();
});

for (const width of [375, 768]) {
  test(`a project keeps its dates and team in the list and aligns with jobs at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    await openAssigned(page, true);
    const main = page.getByRole('main');
    const project = main.getByRole('link', { name: 'Heizzentrale erneuern', exact: true });
    const job = main.getByRole('link', { name: 'Heizkörper entlüften', exact: true });
    const toggle = main.getByRole('button', { name: 'Projekt aufklappen', exact: true });
    await expect(project).toBeVisible();
    await expect(project).toContainText('28.12.2026');
    await expect(project).toContainText('08.01.2027');
    await expect(project.getByRole('img', { name: 'Lara Stein' })).toBeInViewport({ ratio: 1 });
    await expect(project.getByText('28.12.2026 – 08.01.2027', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(toggle).toHaveCSS('width', '44px');
    await expect(toggle).toHaveCSS('height', '44px');
    const first = await project.getByText('Heizzentrale erneuern', { exact: true }).boundingBox();
    const second = await job.getByText('Heizkörper entlüften', { exact: true }).boundingBox();
    expect(first?.x).toBe(second?.x);
    const box = await toggle.boundingBox();
    expect(box?.x).toBeGreaterThan(width - 90);
    expect(box?.y).toBeGreaterThan((first?.y ?? 0) + 30);
    expect(await project.evaluate((link) => link.scrollWidth - link.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test('project dates and names share the regular 14 px table type', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 950 });
  await openAssigned(page, true);
  const row = page.getByRole('row').filter({ hasText: 'Heizzentrale erneuern' });
  for (const text of ['Lara', '28.12.2026 – 08.01.2027']) {
    const value = row.getByText(text, { exact: true });
    await expect(value).toHaveCSS('font-size', '14px');
    await expect(value).toHaveCSS('font-weight', '400');
  }
});

const sectionLabels = { active: 'Aufträge', parked: 'Parkplatz', archived: 'Archiv' };
for (const section of ['active', 'parked', 'archived'] as const) {
  test(`a failed ${section} search keeps the new query usable and drops the previous results`, async ({
    page,
  }) => {
    await openAssigned(page);
    const main = page.getByRole('main');
    await expect(main).toContainText('Heizkörper entlüften');
    await page.evaluate((key) => window.failWorkRead(key), section);
    const search = main.getByRole('textbox', { name: `${sectionLabels[section]} durchsuchen` });
    await expect(search).toHaveValue('Pumpe');
    await search.focus();
    await expect(search).toBeFocused();
    await expect(main).not.toContainText('Heizkörper entlüften');
    await expect(main.getByRole('alert')).toBeVisible();
  });
}

test('keyboard focus reopens the preview after close without following the title link', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 950 });
  await openAssigned(page, true);
  const pane = page.getByRole('complementary');
  const close = pane.getByRole('button', { name: 'Vorschau schließen' });
  await close.focus();
  await page.keyboard.press('Enter');
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Heizzentrale erneuern' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(pane).toContainText('Heizkörper entlüften');
  await page.keyboard.press('Shift+Tab');
  await expect(pane).toContainText('Heizzentrale erneuern');
});

async function openOffice(page: Page) {
  await page.setViewportSize({ width: 1280, height: 950 });
  await page.addInitScript(() => {
    window.officeListContract = true;
    window.workerListContract = true;
    window.projectListContract = true;
  });
  await openContractFixture(page, 'job-list-filters', {
    stylesheet: true,
    heading: 'Aktuelle Aufträge und Projekte',
  });
  await expect(page.getByRole('heading', { name: 'Aufträge', exact: true })).toBeVisible();
}
async function openOfficeMenu(page: Page, title: string) {
  await openOffice(page);
  const row = page.getByRole('row').filter({ hasText: title });
  await row.getByRole('button', { name: 'Aktionen öffnen' }).click();
}

for (const confirmation of [false, true]) {
  test(`a failed refresh disables portaled office actions with a confirmation ${confirmation ? 'open' : 'closed'}`, async ({
    page,
  }) => {
    await openOfficeMenu(page, confirmation ? 'Heizzentrale erneuern' : 'Heizkörper entlüften');
    const remove = page.getByRole('menuitem', { name: 'Löschen' });
    await expect(remove).toBeVisible();
    if (confirmation) await remove.click();
    await page.evaluate(() => window.failWorkRead());
    await expect(page.getByRole('menu')).toHaveCount(0);
    if (confirmation) {
      const alert = page.getByRole('alertdialog');
      await expect(alert.getByRole('button', { name: 'Löschen', exact: true })).toBeDisabled();
      await alert.getByRole('button', { name: 'Abbrechen' }).click();
    }
    await expect(page.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
  });
}

for (const title of ['Heizzentrale erneuern', 'Heizkörper entlüften']) {
  test(`a failed refresh blocks saving the draft for ${title} but keeps it cancellable`, async ({ page }) => {
    await page.addInitScript(() => {
      window.uiContractSavedRelations = true;
    });
    await openOfficeMenu(page, title);
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
    const dialog = page.getByRole('dialog');
    const field = dialog.getByRole('textbox', { name: 'Titel', exact: true });
    await field.fill('Pumpe');
    const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
    await expect(save).toBeEnabled();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await page.evaluate(() => window.failWorkRead());
    await expect(save).toBeDisabled();
    await expect(field).toHaveValue('Pumpe');
    await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
}

for (const kind of ['Auftrag', 'Projekt']) {
  test(`stale creation preserves the ${kind} draft and blocks submission`, async ({ page }) => {
    await openOffice(page);
    await page
      .getByRole('main')
      .locator('[data-pattern-region="primary"]')
      .getByRole('button', { name: 'Auftrag', exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: kind + ' anlegen' });
    if (kind === 'Projekt') {
      await page.getByRole('tab', { name: 'Projekt', exact: true }).click();
      await expect(dialog.getByRole('textbox', { name: 'Projektnummer' })).toHaveValue('P1');
      await dialog.getByRole('combobox', { name: 'Aufträge zuweisen' }).click();
      await expect
        .poll(() => page.evaluate(() => window.optionContract.requests.findIndex((r) => r.kind === 'jobs')))
        .toBeGreaterThanOrEqual(0);
      await page.evaluate(() =>
        window.optionContract.resolve(
          window.optionContract.requests.findIndex((r) => r.kind === 'jobs'),
          [{ value: 'other', label: 'Pumpe prüfen' }],
        ),
      );
      await page.getByRole('option', { name: /Pumpe prüfen/ }).click();
      await dialog.getByRole('heading', { name: 'Projekt anlegen' }).click();
    }
    const field = dialog.getByRole('textbox', { name: 'Titel', exact: true });
    await field.fill('Heizung');
    const save = dialog.getByRole('button', { name: kind + ' anlegen', exact: true });
    await expect(save).toBeEnabled();
    await page.evaluate(() => window.failWorkRead());
    await expect(save).toBeDisabled();
    await field.press('Enter');
    await expect(field).toHaveValue('Heizung');
    await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
    await page.evaluate(() => window.restoreWorkRead());
    await expect(save).toBeEnabled();
    await expect(field).toHaveValue('Heizung');
    if (kind === 'Projekt')
      await expect(dialog.getByRole('combobox', { name: 'Aufträge zuweisen' })).toContainText('1 Auftrag');
  });
}

async function editWork(page: Page) {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
  });
  await openOfficeMenu(page, 'Heizkörper entlüften');
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  return page.getByRole('dialog', { name: 'Auftrag bearbeiten' });
}

for (const source of ['create', 'edit'])
  for (const warning of ['qualification', 'planning'] as const) {
    test(`stale ${source} ${warning} warning keeps its reason through retry`, async ({ page }) => {
      await page.addInitScript((value) => {
        window.uiContractWarnings = { warning: value, downloads: 'work', reasons: [], createdNumbers: [] };
      }, warning);
      if (source === 'create') {
        await openOffice(page);
        await page
          .getByRole('main')
          .locator('[data-pattern-region="primary"]')
          .getByRole('button', { name: 'Auftrag', exact: true })
          .click();
      } else await editWork(page);
      const form = page.getByRole('dialog');
      await form.getByRole('textbox', { name: 'Titel', exact: true }).fill('Pumpe');
      await form
        .getByRole('button', { name: source === 'create' ? 'Auftrag anlegen' : 'Speichern', exact: true })
        .click();
      const plan = warning === 'planning';
      const dialog = page.getByRole('dialog', {
        name: plan ? 'Planungshinweise prüfen' : 'Zuweisung prüfen',
      });
      const field = dialog.getByRole('textbox', { name: 'Kurze Begründung' });
      const confirm = dialog.getByRole('button', {
        name: plan ? 'Mit Begründung speichern' : 'Trotz Hinweis zuweisen',
      });
      await field.fill('Mit dem Team abgestimmt');
      await expect(confirm).toBeEnabled();
      await page.evaluate(() => window.failWorkRead());
      if (plan) await expect(dialog).toBeHidden();
      else await expect(confirm).toBeDisabled();
      await page.getByRole('button', { name: 'Erneut versuchen' }).click();
      await page.evaluate(() => window.restoreWorkRead());
      await expect(field).toHaveValue('Mit dem Team abgestimmt');
      await expect(confirm).toBeEnabled();
      expect(await page.evaluate(() => window.uiContractWarnings?.reasons)).toEqual([null]);
    });
  }

test('stale site creation keeps the draft for the selected customer', async ({ page }) => {
  const edit = await editWork(page);
  await edit.getByRole('button', { name: 'Einsatzort anlegen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Einsatzort anlegen' });
  const field = dialog.getByRole('textbox', { name: 'Ort', exact: true });
  await field.fill('Berlin');
  await page.evaluate(() => window.failWorkRead());
  await expect(dialog.getByRole('button', { name: 'Einsatzort anlegen' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(field).toHaveValue('Berlin');
});
test('stale date removal stays cancellable', async ({ page }) => {
  const edit = await editWork(page);
  await edit
    .getByRole('group', { name: 'Geplantes Datum' })
    .getByRole('button', { name: 'Kalender öffnen' })
    .click();
  await page.getByRole('gridcell', { selected: true }).getByRole('button').click();
  await edit.getByRole('button', { name: 'Speichern', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Datum entfernen?' });
  const confirm = dialog.getByRole('button', { name: 'Datum entfernen' });
  await expect(confirm).toBeEnabled();
  await page.evaluate(() => window.failWorkRead());
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(edit).toBeVisible();
});
for (const width of [375, 1280]) {
  test(`stale filters close their portal at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openAssigned(page);
    await page.getByRole('button', { name: width === 375 ? /^Filter$/ : /^Termin:/ }).click();
    const dialog = page.getByRole('dialog', { name: width === 375 ? 'Filter' : 'Termin' });
    await expect(dialog).toBeVisible();
    await page.evaluate(() => window.failWorkRead());
    await expect(dialog).toHaveCount(0);
  });
}
