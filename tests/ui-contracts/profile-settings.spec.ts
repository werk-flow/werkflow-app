import { expect, test, type Page } from '@playwright/test';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import { readSkeletonGeometry, startSkeletonGeometry } from '@/lib/testing/skeleton-geometry/recorder';
import { appFonts } from './app-fonts';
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

/** Drops files on the person's picture. */
async function dropOnPicture(page: Page, files: Dropped[]): Promise<void> {
  await main(page)
    .locator('[data-slot="avatar"]')
    .evaluate(
      (avatar, { files, png }) => {
        const dataTransfer = new DataTransfer();
        const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
        for (const { name, type } of files) dataTransfer.items.add(new File([bytes], name, { type }));
        avatar.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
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
  // A second tap would start the running read again.
  await expect(picture).toBeDisabled();
  return { picture, name };
}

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
});

test('a failed refresh holds an open crop, and its retry keeps the chosen picture', async ({ page }) => {
  await openProfile(page, { stylesheet: true });
  await dropOnPicture(page, [{ name: 'ich.png', type: 'image/png' }]);
  const save = cropDialog(page).getByRole('button', { name: 'Profilbild speichern' });
  await expect(save).toBeEnabled();
  await page
    .getByRole('button', { name: 'Profil nicht verfügbar', includeHidden: true })
    .dispatchEvent('click');
  // The dialog lies outside the page's inert groups, so it holds its own save.
  await expect(save).toBeDisabled();
  await cropDialog(page).getByRole('button', RETRY).click();
  await expect(save).toBeEnabled();
});

test('an open crop keeps its picture when the retry brings the name saved meanwhile', async ({ page }) => {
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
  await page.evaluate(() => {
    window.profileWorld.read = 'row';
  });
  await cropDialog(page).getByRole('button', RETRY).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expectHeldWrite(page, 'profile-names', 'profile-picture');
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

// The settings keep their navigation beside the page from 1024 px, so the column is narrower there than its window.
for (const width of [320, 375, 768, 1024, 1280, 1920]) {
  test(`the member's own qualifications load in place and fit below the form at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      window.sidebarFitRole = 'employee';
      window.sidebarSettings = 'section';
      if (location.pathname === '/ui-contracts')
        history.replaceState(null, '', '/einstellungen/konto-sicherheit');
    });
    await openContractFixture(page, 'sidebar-fit', {
      stylesheet: true,
      heading: 'Konto & Sicherheit',
      extraCss: appFonts(),
    });
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('link', { name: 'Profil', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Meine Qualifikationen' })).toBeVisible();
    await expect(page.getByTestId('own-qualification-card')).toHaveCount(0);
    await startSkeletonGeometry(page);
    const loading = await readSkeletonGeometry(page);
    await page.evaluate(() => window.sidebarSettingsLoaded?.());
    await expect(firstName(page)).toBeVisible();
    const ready = await readSkeletonGeometry(page);
    expect(frameBreaches(loading, ready)).toEqual([]);
    const qualifications = page.getByRole('region', { name: 'Meine Qualifikationen' });
    await expect(qualifications.getByTestId('own-qualification-card').filter({ visible: true })).toHaveCount(
      3,
    );
    const hidden = await qualifications
      .locator('div')
      .evaluateAll((boxes) => Math.max(...boxes.map((box) => box.scrollWidth - box.clientWidth)));
    expect(hidden, 'no part scrolls sideways').toBeLessThanOrEqual(1);
  });
}
