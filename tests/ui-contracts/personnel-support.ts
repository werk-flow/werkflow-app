import { expect, type Locator, type Page } from '@playwright/test';

/**
 * werk-flow/werkflow-planning#309: the field „Datei“ is a German button that
 * opens the file chooser and shows the chosen file's name, never the browser's
 * own „Choose File No file chosen“ in the browser's language.
 */
export async function chooseFileInGerman(
  page: Page,
  dialog: Locator,
  buttonText: string,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<void> {
  const button = dialog.getByRole('button', { name: `Datei ${buttonText}`, exact: true });
  await expect(button).toHaveText(buttonText);
  const chooser = page.waitForEvent('filechooser');
  await button.click();
  await (await chooser).setFiles(file);
  await expect(dialog.getByText(file.name, { exact: true })).toBeVisible();
}

/** Uploads one ordinary file through the open record's upload dialog. */
export async function uploadPersonnelContractFile(page: Page): Promise<void> {
  const section = page.getByRole('main').getByTestId('personnel-lifecycle');
  await section.getByRole('button', { name: 'Datei', exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Geschützte Personalunterlage',
    exact: true,
  });
  await chooseFileInGerman(page, dialog, 'Datei auswählen', {
    name: 'willkommen-contract.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Protected contract fixture'),
  });
  await dialog.getByRole('textbox', { name: 'Dokumentart', exact: true }).fill('Willkommensunterlage');
  await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
}
