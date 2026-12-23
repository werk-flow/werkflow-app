import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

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
  await page.addInitScript(() => {
    window.uiContractOwnPersonnel = {
      rejectRead: false,
      data: {
        prestart: true,
        requirements: [
          {
            id: 'contract-requirement',
            planId: 'contract-plan',
            requirementType: 'acknowledgement',
            title:
              'Sicherheitsunterweisung für Arbeiten an Gas-Brennwertanlagen und Druckbehältern bestätigen',
            description: null,
            isRequired: true,
            blocksAccess: true,
            ownerEmployeeRecordId: null,
            dueDate: null,
            state: 'missing',
            blockerReason: null,
            version: 1,
          },
        ],
      },
    };
  });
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
