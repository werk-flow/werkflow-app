import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const RETRY = { name: 'Erneut versuchen' };

/** The crop area lies over the whole page without the stylesheet, so a test of the crop dialog loads it. */
const openProfile = (page: Page, options: { stylesheet?: boolean } = {}) =>
  openContractFixture(page, 'profile-settings', { ...options, heading: 'Anzeigename' });

const firstName = (page: Page) => page.getByRole('textbox', { name: 'Vorname' });
const saveNames = (page: Page) => page.getByRole('button', { name: 'Profil speichern' });
const cropDialog = (page: Page) => page.getByRole('dialog', { name: 'Profilbild anpassen' });
const banner = (page: Page, message: string) => page.getByRole('alert').filter({ hasText: message });
const main = (page: Page) => page.getByRole('main');

type Dropped = { name: string; type: string };

/** Drops files, or a dragged text when there are none, on the person's picture. Returns whether the page took it. */
async function dropOnPicture(page: Page, files: Dropped[]): Promise<boolean> {
  return main(page)
    .locator('[data-slot="avatar"]')
    .evaluate(
      (avatar, { files, png }) => {
        const dataTransfer = new DataTransfer();
        const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
        for (const { name, type } of files) dataTransfer.items.add(new File([bytes], name, { type }));
        if (files.length === 0) dataTransfer.setData('text/plain', 'Heizung');
        const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });
        return !avatar.dispatchEvent(drop);
      },
      { files, png: PNG },
    );
}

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

test('a refused name save answers above its button and keeps the draft, and a saved one is trimmed', async ({
  page,
}) => {
  await openProfile(page);
  await firstName(page).fill('');
  await saveNames(page).click();
  await expect(firstName(page)).toBeFocused();
  await expect(firstName(page)).toHaveAccessibleDescription('Bitte gib einen Vornamen ein.');
  await firstName(page).fill(' Marie ');
  await saveNames(page).click();
  await expectHeldWrite(page, 'profile-names');
  await expect(page.getByRole('button', { name: 'Speichert…' })).toBeDisabled();
  await page.getByRole('form', { name: 'Anzeigename' }).dispatchEvent('submit');
  await expectHeldWrite(page, 'profile-names');
  await answerHeldWrite(page, 'update_failed');
  await expect(page.getByRole('form', { name: 'Anzeigename' }).getByRole('alert')).toHaveText(
    'Dein Profil konnte nicht gespeichert werden.',
  );
  await expect(firstName(page)).toHaveValue(' Marie ');
  await saveNames(page).click();
  await expectHeldWrite(page, 'profile-names', 'profile-names');
  await answerHeldWrite(page, null);
  await expect(banner(page, 'Dein Profil wurde gespeichert.')).toBeVisible();
  await expect(firstName(page)).toHaveValue('Marie');
  await saveNames(page).click();
  await expect(banner(page, 'Es gibt keine Änderungen zu speichern.')).toBeVisible();
});

test('a profile that could not be read offers its retry and no empty name to save', async ({ page }) => {
  await page.addInitScript(() => {
    window.profileWithoutServerRead = true;
  });
  await openProfile(page);
  const retry = page.getByRole('button', RETRY);
  await expect(retry).toHaveCount(2);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.evaluate(() => {
    window.profileWorld.read = 'row-failed';
  });
  const nameRetry = page
    .getByRole('alert')
    .filter({ hasText: 'Dein Name konnte nicht geladen werden' })
    .getByRole('button', RETRY);
  await nameRetry.click();
  await expect(nameRetry).toBeEnabled();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.evaluate(() => {
    window.profileWorld.read = 'row';
  });
  await nameRetry.click();
  await expect(firstName(page)).toHaveValue('Mara');
  await expect(retry).toHaveCount(0);
});

test('a failed refresh after a new picture holds both groups, keeps the name draft and offers the retry', async ({
  page,
}) => {
  await openProfile(page, { stylesheet: true });
  await firstName(page).fill('Marlene');
  await dropOnPicture(page, [{ name: 'ich.png', type: 'image/png' }]);
  await cropDialog(page).getByRole('button', { name: 'Profilbild speichern' }).click();
  await expectHeldWrite(page, 'profile-picture');
  await page.evaluate(() => {
    window.profileWorld.read = 'row-failed';
  });
  await answerHeldWrite(page, null);
  await expect(cropDialog(page)).toHaveCount(0);
  const retry = page.getByRole('button', RETRY);
  await expect(retry).toHaveCount(1);
  await expect(
    main(page).locator('[inert]').getByRole('button', { name: 'Profilbild hochladen' }),
  ).toHaveCount(1);
  await expect(firstName(page)).toHaveValue('Marlene');
  await page.evaluate(() => {
    window.profileWorld.read = 'row';
  });
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(firstName(page)).toHaveValue('Marlene');
  await expect(page.getByRole('button', { name: 'Profilbild ändern' })).toBeVisible();
});

test('one image dropped on the picture opens the crop, and anything else is refused or passes', async ({
  page,
}) => {
  await openProfile(page, { stylesheet: true });
  const refusal = main(page).getByRole('alert');
  expect(await dropOnPicture(page, [])).toBe(false);
  await expect(refusal).toHaveCount(0);
  const image = { name: 'ich.png', type: 'image/png' };
  expect(await dropOnPicture(page, [image, image])).toBe(true);
  await expect(refusal).toHaveText('Bitte wähle nur ein Bild aus.');
  await dropOnPicture(page, [{ name: 'angebot.pdf', type: 'application/pdf' }]);
  await expect(refusal).toHaveText('Bitte wähle eine gültige Bilddatei aus.');
  await expect(cropDialog(page)).toHaveCount(0);
  await dropOnPicture(page, [image]);
  await expect(cropDialog(page)).toBeVisible();
  await expect(refusal).toHaveCount(0);
  await cropDialog(page).getByRole('button', { name: 'Abbrechen' }).click();
  await expect(cropDialog(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.profileWorld.storage)).toEqual([]);
});

test('a refused picture save answers in the crop dialog and drops the upload; a refused removal beside its button', async ({
  page,
}) => {
  await openProfile(page, { stylesheet: true });
  await dropOnPicture(page, [{ name: 'ich.png', type: 'image/png' }]);
  const save = cropDialog(page).getByRole('button', { name: 'Profilbild speichern' });
  await save.click();
  await expectHeldWrite(page, 'profile-picture');
  await answerHeldWrite(page, 'update_failed');
  await expect(cropDialog(page).getByRole('alert')).toHaveText(
    'Das Profilbild konnte nicht gespeichert werden.',
  );
  const person = await page.evaluate(() => window.profileWorld.row.id);
  expect(await page.evaluate(() => window.profileWorld.storage)).toEqual([
    `upload ${person}`,
    `remove ${person}`,
  ]);
  await save.click();
  await expectHeldWrite(page, 'profile-picture', 'profile-picture');
  await answerHeldWrite(page, null);
  await expect(banner(page, 'Dein Profilbild wurde aktualisiert.')).toBeVisible();
  await page.getByRole('button', { name: 'Profilbild entfernen' }).click();
  await expectHeldWrite(page, 'profile-picture', 'profile-picture', 'profile-picture-removal');
  await answerHeldWrite(page, 'update_failed');
  await expect(main(page).getByRole('alert')).toHaveText('Das Profilbild konnte nicht entfernt werden.');
});

test('the drop target is for the mouse on a wide screen; the keyboard has the button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openProfile(page, { stylesheet: true });
  const target = main(page).locator('[data-slot="file-drop-target"]');
  await expect(target).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await target.click();
  expect((await chooser).isMultiple()).toBe(false);
  await page.getByRole('button', { name: 'Profilbild hochladen' }).focus();
  await page.keyboard.press('Tab');
  await expect(firstName(page)).toBeFocused();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(target).toBeHidden();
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
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', RETRY)).toHaveCount(2);
});

async function holdPictureRetry(page: Page) {
  await page.addInitScript(() => {
    window.profileWithoutServerRead = true;
  });
  await openProfile(page);
  const retry = page.getByRole('button', RETRY);
  await expect(retry).toHaveCount(2);
  await page.evaluate(() => {
    window.profileWorld.read = 'row';
    window.profileWorld.holdRead = true;
  });
  const picture = page.getByRole('alert').filter({ hasText: 'Dein Profilbild' }).getByRole('button', RETRY);
  const name = page.getByRole('alert').filter({ hasText: 'Dein Name' }).getByRole('button', RETRY);
  await picture.click();
  await page.waitForFunction(() => window.profileWorld.releaseReads.length === 1);
  return { picture, name };
}

test('both retries of a failed profile share one browser read', async ({ page }) => {
  const { picture, name } = await holdPictureRetry(page);
  await name.click();
  await expect(picture).toBeDisabled();
  await expect(name).toBeDisabled();
  expect(await page.evaluate(() => window.profileWorld.releaseReads.length)).toBe(1);
  await page.evaluate(() => window.profileWorld.releaseReads[0]?.());
  await expect(firstName(page)).toHaveValue('Mara');
});

test('a new shell failure lets the other group retry before the obsolete read settles', async ({ page }) => {
  const { picture, name } = await holdPictureRetry(page);
  await page.getByRole('button', { name: 'Profil nicht verfügbar' }).click();
  await expect(picture).toBeEnabled();
  await page.evaluate(() => {
    window.profileWorld.holdRead = false;
  });
  await name.click();
  await expect(firstName(page)).toHaveValue('Mara');
  await page.evaluate(() => {
    window.profileWorld.row.first_name = 'Alt';
    window.profileWorld.releaseReads[0]?.();
  });
  await firstName(page).focus();
  await expect(firstName(page)).toHaveValue('Mara');
});

test('a failed shell refresh keeps the draft inert even after an older browser read succeeds', async ({
  page,
}) => {
  await openProfile(page);
  await firstName(page).fill('Marlene');
  await saveNames(page).click();
  await expectHeldWrite(page, 'profile-names');
  await page.evaluate(() => {
    window.profileWorld.holdRead = true;
  });
  await answerHeldWrite(page, null);
  await page.waitForFunction(() => window.profileWorld.releaseReads.length === 1);
  await page.getByRole('button', { name: 'Profil nicht verfügbar' }).click();
  const retry = page.getByRole('button', RETRY);
  await expect(retry).toBeVisible();
  await page.evaluate(() => {
    window.profileWorld.holdRead = false;
    window.profileWorld.releaseReads[0]?.();
  });
  await expect(banner(page, 'Dein Profil wurde gespeichert.')).toBeVisible();
  await expect(main(page).locator('[inert]').getByLabel('Vorname')).toHaveValue('Marlene');
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(firstName(page)).toHaveValue('Marlene');
  await page.getByRole('button', { name: 'Profil nicht verfügbar' }).click();
  await expect(retry).toBeVisible();
  await expect(main(page).locator('[inert]').getByLabel('Vorname')).toHaveValue('Marlene');
});

test('a failed refresh holds an open crop until the profile is current again', async ({ page }) => {
  await openProfile(page, { stylesheet: true });
  await firstName(page).fill('Marie');
  await saveNames(page).click();
  await expectHeldWrite(page, 'profile-names');
  await dropOnPicture(page, [{ name: 'ich.png', type: 'image/png' }]);
  const save = cropDialog(page).getByRole('button', { name: 'Profilbild speichern' });
  await expect(save).toBeEnabled();
  await page.evaluate(() => {
    window.profileWorld.read = 'row-failed';
  });
  await answerHeldWrite(page, null);
  await expect(save).toBeDisabled();
  expect(await page.evaluate(() => window.profileWorld.storage)).toEqual([]);
  await page.evaluate(() => {
    window.profileWorld.read = 'row';
  });
  await cropDialog(page).getByRole('button', RETRY).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expectHeldWrite(page, 'profile-names', 'profile-picture');
  await answerHeldWrite(page, null);
  await expect(cropDialog(page)).toHaveCount(0);
});

test('a refused picture with a failed cleanup can be deleted after closing the crop', async ({ page }) => {
  await openProfile(page, { stylesheet: true });
  await dropOnPicture(page, [{ name: 'ich.png', type: 'image/png' }]);
  const save = cropDialog(page).getByRole('button', { name: 'Profilbild speichern' });
  await save.click();
  await expectHeldWrite(page, 'profile-picture');
  await page.evaluate(() => {
    window.profileWorld.refuseCleanup = true;
  });
  await answerHeldWrite(page, 'update_failed');
  await expect(
    cropDialog(page).getByText('Das ungespeicherte Bild konnte nicht gelöscht werden'),
  ).toBeVisible();
  await expect(save).toBeDisabled();
  await page.evaluate(() => {
    window.profileWorld.holdCleanup = true;
  });
  const retry = cropDialog(page).getByRole('button', RETRY);
  await retry.click();
  await page.waitForFunction(() => !!window.profileWorld.releaseCleanup);
  await expect(retry).toBeDisabled();
  const cancel = cropDialog(page).getByRole('button', { name: 'Abbrechen' });
  await expect(cancel).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(cropDialog(page)).toBeVisible();
  await page.evaluate(() => {
    window.profileWorld.holdCleanup = false;
    window.profileWorld.releaseCleanup?.();
  });
  await cancel.click();
  const person = await page.evaluate(() => {
    window.profileWorld.refuseCleanup = false;
    return window.profileWorld.row.id;
  });
  await main(page).getByRole('button', RETRY).click();
  await expect(main(page).getByRole('button', { name: 'Profilbild hochladen' })).toBeVisible();
  expect(await page.evaluate(() => window.profileWorld.storage)).toEqual([
    `upload ${person}`,
    `remove ${person}`,
    `remove ${person}`,
    `remove ${person}`,
  ]);
});

test('returning to an open crop keeps the picture usable', async ({ page }) => {
  await openProfile(page, { stylesheet: true });
  await dropOnPicture(page, [{ name: 'ich.png', type: 'image/png' }]);
  const save = cropDialog(page).getByRole('button', { name: 'Profilbild speichern' });
  await expect(save).toBeEnabled();
  const navigate = page.getByRole('button', { name: 'Seite wechseln', includeHidden: true });
  await navigate.dispatchEvent('click');
  await expect(page.getByRole('main', { includeHidden: true })).toBeHidden();
  await navigate.dispatchEvent('click');
  await expect(page.getByRole('main', { includeHidden: true })).toBeVisible();
  await save.click();
  await expectHeldWrite(page, 'profile-picture');
  await answerHeldWrite(page, null);
  await expect(banner(page, 'Dein Profilbild wurde aktualisiert.')).toBeVisible();
});

for (const source of ['browser', 'browser failure', 'shell failure'] as const)
  test(`an account switch discards the previous crop and draft (${source})`, async ({ page }) => {
    await openProfile(page, { stylesheet: true });
    await firstName(page).fill('Marlene');
    await dropOnPicture(page, [{ name: 'ich.png', type: 'image/png' }]);
    await expect(cropDialog(page).getByRole('button', { name: 'Profilbild speichern' })).toBeEnabled();
    const failShell = () =>
      page
        .getByRole('button', { name: 'Profil nicht verfügbar', includeHidden: true })
        .dispatchEvent('click');
    if (source !== 'shell failure') await failShell();
    await page.evaluate((hold) => {
      // Even two people with the same name must never share a draft.
      window.profileWorld.row.id = '20000000-0000-4000-8000-0000000000c2';
      window.profileWorld.holdRead = hold;
      if (hold) window.profileWorld.read = 'row-failed';
    }, source === 'browser failure');
    if (source === 'shell failure') await failShell();
    else await cropDialog(page).getByRole('button', RETRY).click();
    await expect(cropDialog(page)).toHaveCount(0);
    if (source !== 'browser') {
      await expect(main(page).getByRole('textbox')).toHaveCount(0);
      if (source === 'browser failure') {
        await page.waitForFunction(() => window.profileWorld.releaseReads.length === 1);
        await page.evaluate(() => window.profileWorld.releaseReads[0]?.());
      }
      await expect(main(page).getByRole('button', RETRY)).toHaveCount(2);
      await expect(main(page).getByRole('textbox')).toHaveCount(0);
      await page.evaluate(() => {
        window.profileWorld.holdRead = false;
        window.profileWorld.read = 'row';
      });
      await main(page).getByRole('alert').filter({ hasText: 'Dein Name' }).getByRole('button', RETRY).click();
    }
    await expect(firstName(page)).toHaveValue('Mara');
    expect(await page.evaluate(() => window.profileWorld.storage)).toEqual([]);
  });
