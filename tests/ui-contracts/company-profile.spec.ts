import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The company details form starts anew when the active organization changes,
// also when both profiles have the same version: the other organization's
// draft never shows and never saves there (werk-flow/werkflow-planning#378).
// The server refuses a save for an organization no longer active as well
// (lib/testing/fixtures/company-profile-boundaries.ts). Stationery margins
// that each fit but leave the page too little room together mark the sides
// at fault and focus the first, instead of a refusal without a marked field.
test('another organization with the same version shows its own details and saves only them', async ({
  page,
}) => {
  await openContractFixture(page, 'company-profile');
  const companyName = page.getByLabel('Firma mit Rechtsform');
  await expect(companyName).toHaveValue('Haustechnik Sonnenberg GmbH');
  await companyName.fill('Entwurf der ersten Organisation');

  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  await expect(companyName).toHaveValue('Haustechnik Lindenhof GmbH');

  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expectHeldWrite(page, 'save-company-profile');
  const sent = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
  expect(sent).toMatchObject({
    organizationId: 'contract-organization-b',
    expectedVersion: 3,
    details: { companyName: 'Haustechnik Lindenhof GmbH' },
  });
  await answerHeldWrite(page, null);
});

test('margins too wide together mark both sides of their page, focus the first and send nothing', async ({
  page,
}) => {
  await openContractFixture(page, 'company-profile');
  const right = page.getByLabel('Rechts (mm)');
  const left = page.getByLabel('Links (mm)');
  await right.fill('60');
  await left.fill('70');

  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  const tooWide = 'Links und rechts lassen zusammen zu wenig Platz für das Angebot.';
  await expect(right).toHaveAccessibleDescription(tooWide);
  await expect(left).toHaveAccessibleDescription(tooWide);
  await expect(page.getByLabel('Oben (mm)')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(right).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('removed stationery returns its hidden margins to the saved ones, so the save still goes through', async ({
  page,
}) => {
  await openContractFixture(page, 'company-profile');
  await page.getByLabel('Rechts (mm)').fill('abc');
  await page.getByRole('button', { name: 'Erste Seite weg' }).click();
  await expect(page.getByLabel('Rechts (mm)')).toHaveCount(0);

  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expectHeldWrite(page, 'save-company-profile');
  const sent = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
  expect(sent).toMatchObject({
    details: { firstPageMargins: { topMm: 45, rightMm: 20, bottomMm: 25, leftMm: 25 } },
  });
  await answerHeldWrite(page, null);
});

test('a save that answers after a switch shows no banner on the other organization', async ({ page }) => {
  // A paused clock keeps any banner from dismissing itself before the check.
  await page.clock.install({ time: new Date('2026-11-13T09:00:00Z') });
  await openContractFixture(page, 'company-profile');
  await page.clock.pauseAt(new Date('2026-11-13T09:01:00Z'));
  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expectHeldWrite(page, 'save-company-profile');
  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  await expect(page.getByLabel('Firma mit Rechtsform')).toHaveValue('Haustechnik Lindenhof GmbH');
  await answerHeldWrite(page, null);
  // The other organization's own refused save renders after anything the late
  // answer set, so once its reason shows, a banner of the late answer would too.
  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => window.uiContractWrites.calls.length > 1 && window.uiContractWrites.answer !== null,
      ),
    )
    .toBe(true);
  await answerHeldWrite(page, 'profile_changed');
  await expect(page.getByRole('main').getByText(/Jemand hat die Angaben inzwischen geändert/)).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Die Firmenangaben wurden gespeichert.' }),
  ).toHaveCount(0);
});

test('a save that answers on the same organization says it was saved', async ({ page }) => {
  await openContractFixture(page, 'company-profile');
  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expectHeldWrite(page, 'save-company-profile');
  await answerHeldWrite(page, null);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Die Firmenangaben wurden gespeichert.' }),
  ).toBeVisible();
});

test('a repeated draft reuses its attempt key, and a changed draft takes a new one', async ({ page }) => {
  await openContractFixture(page, 'company-profile');
  const save = page.getByRole('button', { name: 'Angaben speichern' });
  const answerNext = async (count: number, refusal: string | null) => {
    await expect
      .poll(() =>
        page.evaluate(
          (expected) =>
            window.uiContractWrites.calls.length === expected && window.uiContractWrites.answer !== null,
          count,
        ),
      )
      .toBe(true);
    await answerHeldWrite(page, refusal);
  };
  // A lost answer looks like a failed save: the same draft again is the same attempt.
  await save.click();
  await answerNext(1, 'save_failed');
  await save.click();
  await answerNext(2, 'save_failed');
  // A changed draft must not take the first draft's save for its own.
  await page.getByLabel('Ort').fill('Sonnenstadt');
  await save.click();
  await answerNext(3, null);
  const keys = await page.evaluate(() =>
    window.uiContractWrites.calls.map((call) =>
      typeof call.input === 'object' && call.input !== null && 'attemptKey' in call.input
        ? String(call.input.attemptKey)
        : null,
    ),
  );
  expect(keys[0]).toEqual(expect.any(String));
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

test('a saved version starts the form anew, and a refusal about the version before says nothing there', async ({
  page,
}) => {
  await openContractFixture(page, 'company-profile');
  const city = page.getByLabel('Ort');
  await city.fill('Sonnenstadt');
  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expectHeldWrite(page, 'save-company-profile');
  await expect(city).toHaveJSProperty('readOnly', true);
  await page.getByRole('button', { name: 'Neue Version' }).click();
  await expect(city).toHaveValue('');
  await answerHeldWrite(page, 'profile_changed');
  await expect(page.getByRole('button', { name: 'Angaben speichern' })).toBeEnabled();
  await expect(page.getByRole('main').getByText(/Jemand hat die Angaben inzwischen geändert/)).toHaveCount(0);
});

test('a refused save answers above its button and keeps the draft', async ({ page }) => {
  await openContractFixture(page, 'company-profile');
  await page.getByLabel('Ort').fill('Sonnenstadt');
  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expectHeldWrite(page, 'save-company-profile');
  await page.getByRole('form', { name: 'Firmenangaben' }).dispatchEvent('submit');
  await expectHeldWrite(page, 'save-company-profile');
  await answerHeldWrite(page, 'save_failed');
  await expect(page.getByRole('form', { name: 'Firmenangaben' }).getByRole('alert')).toHaveText(
    'Die Firmenangaben konnten nicht gespeichert werden. Versuch es noch einmal.',
  );
  await expect(page.getByLabel('Ort')).toHaveValue('Sonnenstadt');
});

test('a refusal that arrives while away stays with the draft on return', async ({ page }) => {
  await openContractFixture(page, 'company-profile');
  const navigate = page.getByRole('button', { name: 'Seite wechseln' });
  await page.getByLabel('Ort').fill('Sonnenstadt');
  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expectHeldWrite(page, 'save-company-profile');
  await navigate.click();
  await expect(page.getByRole('main')).toBeHidden();
  await answerHeldWrite(page, 'save_failed');
  await navigate.click();
  await expect(page.getByLabel('Ort')).toHaveValue('Sonnenstadt');
  await expect(page.getByRole('form', { name: 'Firmenangaben' }).getByRole('alert')).toHaveText(
    'Die Firmenangaben konnten nicht gespeichert werden. Versuch es noch einmal.',
  );
});

test('a failed refresh holds the details with their draft and the files, and leaves the sample alone', async ({
  page,
}) => {
  await openContractFixture(page, 'company-profile');
  const main = page.getByRole('main');
  await page.getByLabel('Ort').fill('Sonnenstadt');
  await page.getByRole('button', { name: 'Lesen scheitert' }).click();
  await expect(main.getByRole('status').getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
  await expect(main.locator('[inert]').getByLabel('Ort')).toHaveValue('Sonnenstadt');
  await expect(main.locator('[inert]').getByText('Entfernen')).toHaveCount(1);
  await expect(main.locator('[inert]').getByText('Muster-E-Rechnung (ZUGFeRD-PDF)')).toHaveCount(0);
  await page.getByRole('button', { name: 'Lesen scheitert' }).click();
  await expect(main.locator('[inert]')).toHaveCount(0);
  await expect(page.getByLabel('Ort')).toHaveValue('Sonnenstadt');
});

test('a read that failed from the start offers neither the form nor a file, and the sample stays', async ({
  page,
}) => {
  await openContractFixture(page, 'company-profile');
  await page.getByRole('button', { name: 'Lesen scheitert' }).click();
  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  const main = page.getByRole('main');
  await expect(main.getByText('Die Firmenangaben konnten nicht geladen werden')).toBeVisible();
  await expect(main.getByText('Logo und Briefpapier konnten nicht geladen werden')).toBeVisible();
  await expect(main.getByRole('textbox')).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Hochladen' })).toHaveCount(0);
  await expect(main.getByRole('link', { name: 'Muster-E-Rechnung (ZUGFeRD-PDF)' })).toBeVisible();
});

test('a malformed letterhead email stays at its field without saving and can be cleared', async ({
  page,
}) => {
  await openContractFixture(page, 'company-profile');
  const email = page.getByLabel('E-Mail', { exact: true });
  const save = page.getByRole('button', { name: 'Angaben speichern' });
  await email.fill('falsch');
  await save.click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription(
    'Bitte gib eine gültige E-Mail-Adresse ein oder lass das Feld leer.',
  );
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  await email.fill(' ');
  await save.click();
  await expectHeldWrite(page, 'save-company-profile');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    details: { email: '' },
  });
  await answerHeldWrite(page, null);
});
