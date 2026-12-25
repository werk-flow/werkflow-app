import { expect, test, type Locator, type Page } from '@playwright/test';
import type {
  PersonnelLifecycleRequirement,
  ProtectedPersonnelDocument,
} from '@/lib/personnel/lifecycle-rows';
import { settleTransitions } from '../../lib/testing/scheme';
import { openContractFixture } from './open-fixture';

/** One open acknowledgement of the person, as their own read answers it. */
function ownRequirement(id: string, title: string): PersonnelLifecycleRequirement {
  return {
    id,
    planId: 'contract-plan',
    requirementType: 'acknowledgement',
    title,
    description: null,
    isRequired: true,
    blocksAccess: true,
    ownerEmployeeRecordId: null,
    dueDate: null,
    state: 'missing',
    blockerReason: null,
    version: 1,
  };
}

/** One document released to the person, as their own read answers it. */
function ownDocument(id: string, displayName: string): ProtectedPersonnelDocument {
  return {
    id,
    documentId: id,
    displayName,
    documentType: 'Arbeitsvertrag',
    accessClass: 'personnel_standard',
    evidenceState: 'valid',
    validUntil: null,
    currentVersionNumber: 1,
    releasedToEmployee: true,
    deletedAt: null,
    version: 1,
  };
}

const CONFIRM_FAILED = 'Die Bestätigung konnte nicht gespeichert werden.';

/** The person confirms „Aufgabe eins“, which someone else completed: the refresh leaves only „Drei.pdf“. */
async function confirmTaskThatIsGone(page: Page): Promise<Locator> {
  const section = page.getByTestId('personnel-own-actions');
  await page.evaluate(
    (left) => {
      window.uiContractPersonnel.rejectAcknowledgement = true;
      window.uiContractOwnPersonnel = { rejectRead: false, data: { documents: [left] } };
    },
    ownDocument('c', 'Drei.pdf'),
  );
  await section.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expect(section.getByText('Aufgabe eins')).toHaveCount(0);
  return section;
}

async function openOwnRows(page: Page): Promise<void> {
  const data = {
    requirements: [ownRequirement('a', 'Aufgabe eins')],
    documents: [ownDocument('b', 'Zwei.pdf'), ownDocument('c', 'Drei.pdf')],
  };
  await page.addInitScript((data) => {
    window.uiContractOwnPersonnel = { rejectRead: false, data };
  }, data);
  await openContractFixture(page, 'own-personnel');
  await expect(page.getByTestId('personnel-own-actions').getByText('Aufgabe eins')).toBeVisible();
}

test('the own personnel actions keep their section and their one read while the overview loads', async ({
  page,
}) => {
  await openContractFixture(page, 'aufgaben');
  const section = page.getByTestId('personnel-own-actions');
  await expect(section).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.uiContractAufgaben.releaseOverview !== null)).toBe(true);
  // The task list is still loading: the loaded content and its marker do not exist yet.
  await expect(page.getByTestId('aufgaben-content')).toHaveCount(0);
  // A remount replaces this node; the same section keeps it.
  await section.evaluate((element) => element.setAttribute('data-contract-first-mount', ''));

  await page.evaluate(() => window.uiContractAufgaben.releaseOverview?.());
  await expect(page.getByTestId('aufgaben-content')).toHaveAttribute('data-loaded', 'true');
  await expect(section).toHaveAttribute('data-contract-first-mount');
  // The loaded marker still spans the personnel section.
  await expect(page.getByTestId('aufgaben-content').getByTestId('personnel-own-actions')).toBeVisible();
  expect(await page.evaluate(() => window.uiContractAufgaben.ownActionReads)).toBe(1);
});

test('a failed first read of the own personnel actions shows in its place and retries only itself', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOwnPersonnel = { rejectRead: true };
  });
  await openContractFixture(page, 'own-personnel');
  const failed = page.getByRole('region', { name: 'Meine Personalaufgaben' });
  await expect(failed.getByRole('alert')).toContainText(
    'Deine persönlichen Aufgaben konnten nicht geladen werden',
  );
  await page.evaluate(() => {
    window.uiContractOwnPersonnel = { rejectRead: false };
  });
  await failed.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByTestId('personnel-own-actions').getByText('Willkommen.txt')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a long own requirement shows its whole name above its controls on the phone, without a filled button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const requirement = ownRequirement(
    'contract-requirement',
    'Sicherheitsunterweisung für Arbeiten an Gas-Brennwertanlagen und Druckbehältern bestätigen',
  );
  await page.addInitScript(
    (requirements) => {
      window.uiContractOwnPersonnel = { rejectRead: false, data: { prestart: true, requirements } };
    },
    [requirement],
  );
  await openContractFixture(page, 'own-personnel', { stylesheet: true });
  const section = page.getByTestId('personnel-own-actions');
  const title = section.getByText(/^Sicherheitsunterweisung/);
  const confirm = section.getByRole('button', { name: 'Bestätigen', exact: true });
  const [titleBox, confirmBox] = [await title.boundingBox(), await confirm.boundingBox()];
  if (!titleBox || !confirmBox) throw new Error('The requirement row is not laid out.');
  expect(confirmBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
  expect(await title.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expect(section.locator('button.bg-primary')).toHaveCount(0);
});

test('the evidence upload drops a field error once the person corrects that field', async ({ page }) => {
  await openContractFixture(page, 'own-personnel');
  await page.getByRole('button', { name: 'Nachweis hochladen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' });
  await dialog.getByLabel('Dokumentart').fill('');
  await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText([
    'Bitte wähle eine Datei aus.',
    'Bitte gib die Dokumentart an.',
  ]);
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'nachweis.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Contract evidence'),
  });
  await expect(dialog.getByRole('alert')).toHaveText(['Bitte gib die Dokumentart an.']);
  await dialog.getByLabel('Dokumentart').fill('Krankheitsnachweis');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('a failed row action shows its error in its own row until that row acts again', async ({ page }) => {
  const documents = [
    ownDocument('a', 'Eins.pdf'),
    ownDocument('b', 'Zwei.pdf'),
    ownDocument('c', 'Drei.pdf'),
  ];
  await page.addInitScript((documents) => {
    window.uiContractOwnPersonnel = { rejectRead: false, data: { documents } };
  }, documents);
  await openContractFixture(page, 'own-personnel');
  const section = page.getByTestId('personnel-own-actions');
  const second = section.getByRole('listitem').filter({ hasText: 'Zwei.pdf' });
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectAcknowledgement = true;
  });
  await second.getByRole('button', { name: 'Erhalt bestätigen' }).click();
  await expect(second.getByRole('alert')).toHaveText(
    'Die Empfangsbestätigung konnte nicht gespeichert werden.',
  );
  await expect(section.getByRole('alert')).toHaveCount(1);
  // Opening the document fails too: the row then names only its newest failure.
  await second.getByRole('button', { name: 'Öffnen' }).click();
  await expect(second.getByRole('alert')).toHaveText('Das Dokument konnte nicht geöffnet werden.');
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectAcknowledgement = false;
  });
  await second.getByRole('button', { name: 'Erhalt bestätigen' }).click();
  await expect(section.getByRole('alert')).toHaveCount(0);
});

test('the newest refusal still shows when the refresh takes its row away', async ({ page }) => {
  await openOwnRows(page);
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectAcknowledgement = true;
  });
  await row('Aufgabe eins').getByRole('button', { name: 'Bestätigen' }).click();
  await expect(row('Aufgabe eins').getByRole('alert')).toBeVisible();
  await row('Zwei.pdf').getByRole('button', { name: 'Öffnen' }).click();
  await expect(row('Zwei.pdf').getByRole('alert')).toBeVisible();

  const section = await confirmTaskThatIsGone(page);
  await expect(section.getByRole('alert')).toHaveText([CONFIRM_FAILED]);
  await expect(section.getByRole('listitem').getByRole('alert')).toHaveCount(0);
  // The next action replaces it.
  await row('Drei.pdf').getByRole('button', { name: 'Öffnen' }).click();
  await expect(row('Drei.pdf').getByRole('alert')).toBeVisible();
  await expect(section.getByRole('alert')).toHaveCount(1);
});

test('starting an upload drops the refusal of a row that is gone', async ({ page }) => {
  await openOwnRows(page);
  const section = await confirmTaskThatIsGone(page);
  await expect(section.getByText(CONFIRM_FAILED)).toBeVisible();
  await section.getByRole('button', { name: 'Nachweis hochladen' }).click();
  await expect(page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' })).toBeVisible();
  await expect(section.getByText(CONFIRM_FAILED)).toHaveCount(0);
});

test('an empty section stays only to show a refusal or an open upload', async ({ page }) => {
  await page.addInitScript(
    (requirement) => {
      window.uiContractOwnPersonnel = {
        rejectRead: false,
        data: { requirements: [requirement], documents: [] },
      };
    },
    ownRequirement('a', 'Aufgabe eins'),
  );
  await openContractFixture(page, 'own-personnel');
  const section = page.getByTestId('personnel-own-actions');
  await expect(section.getByText('Aufgabe eins')).toBeVisible();
  // Someone else completes the last task before this person confirms it.
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectAcknowledgement = true;
    window.uiContractOwnPersonnel = { rejectRead: false, data: { documents: [] } };
  });
  await section.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(section.getByText('Aufgabe eins')).toHaveCount(0);
  await expect(section.getByRole('alert')).toHaveText([CONFIRM_FAILED]);
  await expect(section.getByText(/^Keine offenen Personalaufgaben/)).toBeVisible();

  await section.getByRole('button', { name: 'Nachweis hochladen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' });
  await expect(dialog).toBeVisible();
  await expect(section.getByText(CONFIRM_FAILED)).toHaveCount(0);
  // Without the refusal and the dialog, an empty section is hidden.
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(section).toHaveCount(0);
});

test('a long file name wraps in the evidence upload on the phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'own-personnel', { stylesheet: true });
  await page.getByRole('button', { name: 'Nachweis hochladen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' });
  const fileName = 'Arbeitsunfaehigkeitsbescheinigung_Dezember_2026_Seite_1_von_2_eingescannt.pdf';
  await dialog
    .locator('input[type="file"]')
    .setInputFiles({ name: fileName, mimeType: 'application/pdf', buffer: Buffer.from('Contract evidence') });
  const shown = dialog.getByText(fileName);
  await expect(shown).toBeVisible();
  expect(await shown.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("a field worker's phone reaches each label of the evidence upload as a 44 px target", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'own-personnel', { stylesheet: true });
  await page
    .getByTestId('personnel-own-actions')
    .evaluate((node) => node.setAttribute('data-field-worker', ''));
  await page.getByRole('button', { name: 'Nachweis hochladen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' });
  await settleTransitions(page);
  const targets = await dialog.locator('[data-slot="field"] > label').evaluateAll((labels) =>
    labels.map((label) => {
      const { x, top, bottom, width, height } = label.getBoundingClientRect();
      const at = (y: number) => document.elementFromPoint(x + width / 2, y);
      return {
        name: label.textContent,
        large: width >= 44 && height >= 44,
        top: label.contains(at(top + 0.5)),
        // The lower edge lies under the label's own control, which takes the tap itself.
        bottom: label.parentElement?.contains(at(bottom - 0.5)),
      };
    }),
  );
  const reached = { large: true, top: true, bottom: true };
  expect(targets).toEqual([
    { name: 'Datei *', ...reached },
    { name: 'Dokumentart *', ...reached },
  ]);
});
