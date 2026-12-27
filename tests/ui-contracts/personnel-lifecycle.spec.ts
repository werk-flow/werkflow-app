import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectDefined } from '@/lib/testing/spec-support/expect-defined';
import { openContractFixture } from './open-fixture';
import { chooseFileInGerman, uploadPersonnelContractFile } from './personnel-support';

// The personnel process of one staff record. Each case sets its record and viewer before the one load.

const pageErrors: string[] = [];

test.beforeEach(({ page }) => {
  pageErrors.length = 0;
  page.on('pageerror', (error) => pageErrors.push(error.message));
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test('a personnel step on a view that failed to refresh is saved after the retry in its dialog', async ({
  page,
}) => {
  await openContractFixture(page, 'personnel');
  await page.evaluate(() => {
    window.uiContractPersonnel.refuseEmploymentStep = true;
    window.uiContractPersonnel.rejectRead = true;
  });
  const section = page.getByRole('main').getByTestId('personnel-lifecycle');
  await section.getByRole('button', { name: 'Übergang erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Beschäftigungsübergang erfassen', exact: true });
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toHaveCount(0);
  const reason = dialog.getByLabel('Grund');
  await reason.fill('Kündigung liegt vor');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(dialog.getByText('Der Personalprozess konnte nicht aktualisiert werden.')).toBeVisible();
  await expect(save).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractPersonnel.employmentSteps)).toEqual(['record_notice']);
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectRead = false;
  });
  await retry.click();
  await expect(save).toBeEnabled();
  await expect(retry).toHaveCount(0);
  await expect(reason).toHaveValue('Kündigung liegt vor');
  // The person has exited meanwhile, so the retried view offers other steps.
  await dialog.getByRole('combobox', { name: 'Übergang' }).click();
  await page.getByRole('option', { name: /^Beschäftigung reaktivieren/ }).click();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractPersonnel.employmentSteps)).toEqual([
    'record_notice',
    'reactivate',
  ]);
});

test('the retry in a personnel dialog is busy while it reads, and a second failure offers it again', async ({
  page,
}) => {
  await openContractFixture(page, 'personnel');
  await page.evaluate(() => {
    window.uiContractPersonnel.refuseEmploymentStep = true;
    window.uiContractPersonnel.rejectRead = true;
  });
  const section = page.getByRole('main').getByTestId('personnel-lifecycle');
  await section.getByRole('button', { name: 'Übergang erfassen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Beschäftigungsübergang erfassen', exact: true });
  await dialog.getByLabel('Grund').fill('Kündigung liegt vor');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeEnabled();
  await page.evaluate(() => {
    window.uiContractPersonnel.holdRead = true;
  });
  await retry.click();
  await expect(retry).toHaveAttribute('aria-busy', 'true');
  await expect(retry).toBeDisabled();
  // The person can still leave the dialog while the read runs.
  await expect(dialog.getByRole('button', { name: 'Abbrechen', exact: true })).toBeEnabled();
  await page.evaluate(() => window.uiContractPersonnel.releaseRead?.());
  await expect(retry).toBeEnabled();
  await expect(retry).not.toHaveAttribute('aria-busy');
  await expect(dialog.getByText('Der Personalprozess konnte nicht aktualisiert werden.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
});

test('a refused handover keeps its chosen people through the retry in its dialog', async ({ page }) => {
  const jobs = {
    boiler: '00000000-0000-4000-8000-0000000000a1',
    bath: '00000000-0000-4000-8000-0000000000a2',
    pump: '00000000-0000-4000-8000-0000000000a3',
  };
  const people = {
    eva: '00000000-0000-4000-8000-0000000000b1',
    jonas: '00000000-0000-4000-8000-0000000000b2',
  };
  await page.addInitScript(({ boiler, bath, pump }) => {
    const job = (jobId: string, label: string) => ({ jobId, label, parked: false, visits: [] });
    window.uiContractPersonnelSetup = {
      snapshot: {
        employeeRecordId: '00000000-0000-4000-8000-0000000000c1',
        transitionInventory: {
          openWork: [job(boiler, 'Kessel tauschen'), job(bath, 'Bad sanieren'), job(pump, 'Pumpe prüfen')],
          strandedResponsibilities: [],
        },
      },
    };
  }, jobs);
  await openContractFixture(page, 'personnel');
  await page.evaluate(({ eva, jonas }) => {
    const person = (value: string, label: string) => ({
      value,
      label,
      description: undefined,
      userId: value,
    });
    window.planningOptionContract.answer = [person(eva, 'Eva Muster'), person(jonas, 'Jonas Beispiel')];
    window.uiContractPersonnel.refuseHandover = true;
    window.uiContractPersonnel.rejectRead = true;
  }, people);
  const section = page.getByRole('main').getByTestId('personnel-lifecycle');
  await section.getByRole('button', { name: 'Arbeit übergeben', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Offene Arbeit übergeben', exact: true });
  const picker = (label: string) => dialog.getByRole('combobox', { name: `Wer übernimmt ${label}` });
  for (const [label, name] of [
    ['Kessel tauschen', 'Eva Muster'],
    ['Bad sanieren', 'Jonas Beispiel'],
    ['Pumpe prüfen', 'Eva Muster'],
  ] as const) {
    await picker(label).click();
    await page.getByRole('option', { name }).click();
    await expect(picker(label)).toContainText(name);
  }
  const submit = dialog.getByRole('button', { name: 'Übergeben', exact: true });
  await submit.click();
  await expect(dialog.getByText('Der Personalprozess konnte nicht aktualisiert werden.')).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectRead = false;
  });
  await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(submit).toBeEnabled();
  // Only the job that went to someone else is gone.
  await expect(picker('Pumpe prüfen')).toHaveCount(0);
  await expect(picker('Kessel tauschen')).toContainText('Eva Muster');
  await expect(picker('Bad sanieren')).toContainText('Jonas Beispiel');
  await submit.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractPersonnel.handovers)).toEqual([
    { [jobs.boiler]: people.eva, [jobs.bath]: people.jonas, [jobs.pump]: people.eva },
    { [jobs.boiler]: people.eva, [jobs.bath]: people.jonas },
  ]);
});

/** Opens the record again as the given role sees it, with one long requirement and one long file name. */
async function openLongPersonnelRecord(
  page: Page,
  role: { canManage: boolean; canAdministerAccess: boolean },
  width = 'auto',
): Promise<Locator> {
  await page.addInitScript((access) => {
    window.uiContractPersonnelSetup = {
      ...access,
      snapshot: {
        plans: [
          {
            id: 'contract-plan',
            name: 'Einarbeitung',
            state: 'in_progress',
            targetStartDate: null,
            version: 1,
            requirements: [
              {
                id: 'contract-requirement',
                planId: 'contract-plan',
                requirementType: 'manual',
                title: 'Unterweisung für Arbeiten an gasführenden Leitungen und Druckbehältern bestätigen',
                description: null,
                state: 'pending',
                isRequired: true,
                blocksAccess: true,
                ownerEmployeeRecordId: null,
                dueDate: '2026-10-14',
                blockerReason: null,
                version: 1,
              },
            ],
          },
        ],
        documents: [
          {
            id: 'contract-document',
            documentId: 'contract-file',
            displayName: 'Arbeitsvertrag_unterschrieben_mit_Nachtrag_und_Zusatzvereinbarung_2026.pdf',
            documentType: 'Arbeitsvertrag',
            accessClass: 'personnel_standard',
            evidenceState: 'valid',
            validUntil: null,
            currentVersionNumber: 1,
            releasedToEmployee: false,
            deletedAt: null,
            version: 1,
          },
        ],
      },
    };
  }, role);
  // The page margin (PageBody), which the row's text actions may reach into.
  await openContractFixture(page, 'personnel', {
    stylesheet: true,
    extraCss: `body { padding: 1rem } main { width: ${width} }`,
  });
  return page.getByRole('main').getByTestId('personnel-lifecycle');
}

for (const { place, viewport, column, actionHeight } of [
  { place: 'on a phone', viewport: 375, column: 'auto', actionHeight: 44 },
  { place: 'in the narrow record column', viewport: 1280, column: '476px', actionHeight: 30 },
])
  test(`a long personnel requirement and file name stay whole, with their actions below, ${place}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport, height: 812 });
    const admin = { canManage: true, canAdministerAccess: true };
    const section = await openLongPersonnelRecord(page, admin, column);
    for (const { title, action } of [
      { title: /^Unterweisung für Arbeiten/, action: 'Erledigen' },
      { title: /^Arbeitsvertrag_unterschrieben/, action: 'Öffnen' },
    ]) {
      const row = section.getByRole('listitem').filter({ hasText: title });
      const words = row.getByText(title);
      expect(await words.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      const wordsBox = expectDefined(await words.boundingBox(), 'the title box');
      const actionBox = expectDefined(
        await row.getByRole('button', { name: action, exact: true }).boundingBox(),
        'the action box',
      );
      expect(actionBox.y).toBeGreaterThanOrEqual(wordsBox.y + wordsBox.height);
      expect(actionBox.height).toBeGreaterThanOrEqual(actionHeight);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport);
  });

for (const { role, access, offered } of [
  {
    role: 'Büro',
    access: { canManage: true, canAdministerAccess: false },
    offered: ['Anforderung', 'Erledigen', 'Erlassen', 'Abbrechen', 'Datei', 'Öffnen', 'Freigeben'],
  },
  { role: 'a reader', access: { canManage: false, canAdministerAccess: false }, offered: ['Öffnen'] },
])
  test(`the personnel process offers ${role} only the actions of that role`, async ({ page }) => {
    const section = await openLongPersonnelRecord(page, access);
    await expect(section.getByRole('button')).toHaveText(offered);
  });

test('a personnel upload offers an Admin every access class', async ({ page }) => {
  const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: true });
  await section.getByRole('button', { name: 'Datei', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
  await dialog.getByRole('combobox', { name: 'Zugriffsklasse' }).click();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText([
    /^Personalunterlage/,
    /^Nur Admin/,
    /^Gesundheitsnachweis/,
  ]);
});

test('a personnel upload shows Büro its one access class as a value and saves it', async ({ page }) => {
  const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: false });
  await section.getByRole('button', { name: 'Datei', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
  await expect(dialog.getByRole('group', { name: 'Zugriffsklasse' })).toHaveText('Personalunterlage');
  await expect(dialog.getByText('Admin und Büro; Freigabe an die betroffene Person möglich')).toBeVisible();
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await uploadPersonnelContractFile(page);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractPersonnel.uploads)).toBe(1);
  expect(await page.evaluate(() => window.uiContractPersonnel.snapshot.documents.at(-1))).toMatchObject({
    displayName: 'willkommen-contract.txt',
    accessClass: 'personnel_standard',
  });
});

/** Fills the open upload dialog with a file only Admins may see. */
async function fillAdminUpload(page: Page, dialog: Locator): Promise<void> {
  await chooseFileInGerman(page, dialog, 'Datei auswählen', {
    name: 'abmahnung-contract.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Protected contract fixture'),
  });
  await dialog.getByRole('textbox', { name: 'Dokumentart', exact: true }).fill('Abmahnung');
  await dialog.getByRole('combobox', { name: 'Zugriffsklasse' }).click();
  await page.getByRole('option', { name: /^Nur Admin/ }).click();
}

const becomeOffice = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('contract-personnel-becomes-office')));

const LOST_PERMISSION = 'Du hast keine Berechtigung für diese Aktion.';

test('a viewer who becomes Büro no longer sees an Admin file, and an Admin upload draft is dropped', async ({
  page,
}) => {
  const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: true });
  const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
  const add = section.getByRole('button', { name: 'Datei', exact: true });
  await add.click();
  await fillAdminUpload(page, dialog);
  await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
  await expect(section.getByText('abmahnung-contract.txt', { exact: true })).toBeVisible();
  await add.click();
  await fillAdminUpload(page, dialog);
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await becomeOffice(page);
  await expect(section.getByText('abmahnung-contract.txt', { exact: true })).toHaveCount(0);
  await expect(section.getByText(/^Arbeitsvertrag_unterschrieben/)).toBeVisible();
  await add.click();
  await expect(dialog.getByRole('group', { name: 'Zugriffsklasse' })).toHaveText('Personalunterlage');
  await expect(dialog.getByRole('textbox', { name: 'Dokumentart', exact: true })).toHaveValue('');
  await expect(dialog.getByText('abmahnung-contract.txt', { exact: true })).toHaveCount(0);
});

test('an upload that is refused because its viewer became Büro keeps its dialog and says so', async ({
  page,
}) => {
  const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: true });
  const dialog = page.getByRole('dialog', { name: 'Geschützte Personalunterlage', exact: true });
  await section.getByRole('button', { name: 'Datei', exact: true }).click();
  await fillAdminUpload(page, dialog);
  await page.evaluate(() => {
    window.uiContractPersonnel.holdUpload = true;
    window.uiContractPersonnel.rejectUpload = true;
  });
  await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractPersonnel.releaseUpload !== null)).toBe(true);
  await becomeOffice(page);
  await page.evaluate(() => window.uiContractPersonnel.releaseUpload?.());
  await expect(dialog.getByRole('button', { name: 'Hochladen', exact: true })).toBeDisabled();
  await expect(dialog.getByText(LOST_PERMISSION)).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Zugriffsklasse' })).toHaveText('Nur Admin');
});

for (const { opener, title } of [
  { opener: 'Zugang steuern', title: 'Organisationszugang steuern' },
  { opener: 'Übergang erfassen', title: 'Beschäftigungsübergang erfassen' },
])
  test(`${title} blocks its save once the viewer became Büro`, async ({ page }) => {
    const section = await openLongPersonnelRecord(page, { canManage: true, canAdministerAccess: true });
    await section.getByRole('button', { name: opener, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    await dialog.getByLabel('Grund').fill('Kündigung liegt vor');
    await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeEnabled();
    await becomeOffice(page);
    await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
    await expect(dialog.getByText(LOST_PERMISSION)).toBeVisible();
  });
