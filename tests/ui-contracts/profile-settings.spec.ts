import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

const RETRY = { name: 'Erneut versuchen' };

const openProfile = (page: Page) => openContractFixture(page, 'profile-settings');

const firstName = (page: Page) => page.getByRole('textbox', { name: 'Vorname' });

/** Saves a new first name while the profile's own read after it answers `read`. */
async function saveWhileReadAnswers(
  page: Page,
  read: 'identity-unavailable' | 'identity-rejected' | 'row-failed',
): Promise<void> {
  await firstName(page).fill('Marlene');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expectHeldWrite(page, 'profile-names');
  await page.evaluate((answer) => {
    window.profileWorld.read = answer;
  }, read);
  await answerHeldWrite(page, null);
}

test('a profile that could not be read offers its retry and no empty name to save', async ({ page }) => {
  await page.addInitScript(() => {
    window.profileWithoutServerRead = true;
  });
  await openProfile(page);
  const retry = page.getByRole('button', RETRY);
  await expect(retry).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.evaluate(() => {
    window.profileWorld.read = 'row-failed';
  });
  await retry.click();
  await expect(retry).toBeEnabled();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.evaluate(() => {
    window.profileWorld.read = 'row';
  });
  await retry.click();
  await expect(firstName(page)).toHaveValue('Mara');
  await expect(retry).toHaveCount(0);
});

for (const read of ['identity-unavailable', 'row-failed'] as const)
  test(`a refresh that answers ${read} keeps the profile`, async ({ page }) => {
    await openProfile(page);
    await saveWhileReadAnswers(page, read);
    await expect(page.getByRole('button', { name: 'Profil speichern' })).toBeEnabled();
    await expect(page.getByRole('textbox', { name: 'Nachname' })).toHaveValue('Muster');
  });

test('a refresh whose session was refused empties the profile', async ({ page }) => {
  await openProfile(page);
  await saveWhileReadAnswers(page, 'identity-rejected');
  await expect(page.getByRole('textbox', { name: 'Nachname' })).toHaveValue('');
});
