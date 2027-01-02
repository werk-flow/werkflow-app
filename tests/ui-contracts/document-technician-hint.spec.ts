import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

// The office learns where it links or uploads that technicians can open the files. Only a job or
// project link opens a document through an assignment (lib/documents/access.ts).

const JOB = (files: string) =>
  `Zugewiesene Monteure können die ${files} öffnen. Ausgenommen sind Rechnungen, Angebote und Verträge.`;
const PROJECT = (files: string) =>
  `Monteure mit einem Auftrag im Projekt können die ${files} öffnen. Ausgenommen sind Rechnungen, Angebote und Verträge.`;

/** Any wording of the hint, so a changed sentence cannot pass for a missing one. */
const ANY_HINT = /Monteure/;

async function openFiles(page: Page, fixture: string, heading = 'Dokumente & Bilder') {
  await page.addInitScript(() => {
    window.uiContractDocumentUpload = {
      loseFinalizeAnswer: [],
      failFinalize: [],
      tickets: [],
      registered: [],
      completions: [],
      versions: [],
      filed: false,
    };
  });
  // Storage never answers, so the upload dialog stays open.
  await page.route('http://localhost/storage/**', () => undefined);
  await openContractFixture(page, fixture, { stylesheet: true, heading });
}

async function openLinkDialog(page: Page) {
  await page.getByRole('button', { name: 'Verknüpfen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vorhandenes Dokument verknüpfen' });
  await expect(dialog.getByRole('button', { name: /^Plan\.pdf/ })).toBeVisible();
  return dialog;
}

async function openUploadDialog(page: Page) {
  await page.getByTestId('document-upload-input').setInputFiles({
    name: 'Bericht.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('Bericht'),
  });
  const dialog = page.getByRole('dialog', { name: 'Dateien hochladen' });
  await expect(dialog.getByText('Bericht.pdf', { exact: true })).toBeVisible();
  return dialog;
}

for (const [fixture, hint] of [
  ['office-files', JOB],
  ['project-files', PROJECT],
] as const) {
  for (const width of [375, 1280]) {
    test(`${fixture} at ${width} px tell the office before it chooses that technicians can open them`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 680 });
      await openFiles(page, fixture);
      const linking = await openLinkDialog(page);
      await expect(linking.getByText(hint('Dokumente'))).toBeInViewport({ ratio: 1 });
      await expect(linking.getByRole('button', { name: /^Plan\.pdf/ })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('link.png') });
      await linking.getByRole('button', { name: 'Abbrechen' }).click();
      const upload = await openUploadDialog(page);
      await expect(upload.getByText(hint('Dateien'))).toBeInViewport({ ratio: 1 });
      await expect(upload.getByText('Bericht.pdf', { exact: true })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('upload.png') });
    });
  }
}

test('files of a customer name no technician', async ({ page }) => {
  await openFiles(page, 'client-files');
  const linking = await openLinkDialog(page);
  await expect(linking.getByText(ANY_HINT)).toHaveCount(0);
  await linking.getByRole('button', { name: 'Abbrechen' }).click();
  const upload = await openUploadDialog(page);
  await expect(upload.getByText('Die Dateien werden automatisch hochgeladen.')).toBeVisible();
  await expect(upload.getByText(ANY_HINT)).toHaveCount(0);
});

test('the own upload of a technician names no technician', async ({ page }) => {
  await openFiles(page, 'job-files', 'Fotos');
  const upload = await openUploadDialog(page);
  await expect(upload.getByText('Die Dateien werden automatisch hochgeladen.')).toBeVisible();
  await expect(upload.getByText(ANY_HINT)).toHaveCount(0);
});
