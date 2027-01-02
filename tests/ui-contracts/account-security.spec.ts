import { expect, test, type Page } from '@playwright/test';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { filledPrimaryActions } from '@/lib/testing/primary-actions';
import { openContractFixture, answerHeldWrite, expectHeldWrite } from './open-fixture';

async function openAccount(page: Page, mail?: Window['accountMail']) {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript((status) => {
    window.sidebarFitRole = 'employee';
    window.sidebarSettings = 'section';
    if (status) window.accountMail = status;
    if (location.pathname === '/ui-contracts')
      history.replaceState(null, '', '/einstellungen/konto-sicherheit');
  }, mail);
  await openContractFixture(page, 'sidebar-fit', { stylesheet: true, heading: 'Konto & Sicherheit' });
}
const primary = (page: Page) =>
  page.evaluate(filledPrimaryActions, null).then((regions) => regions[0]?.actions);

test('the idle account has two outlined starters and only the active password step leads', async ({
  page,
}) => {
  await openAccount(page);
  const facts = page.getByRole('main').locator('dl');
  await expect(facts.getByRole('term')).toHaveText(['Wer entscheidet', 'Was endet', 'Was bleibt']);
  await expect(facts.getByRole('definition')).toContainText([
    'Der Admin von',
    'Dein Zugang zu',
    'Arbeitszeiten, Arbeitsnachweise und Rechnungen',
  ]);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('E-Mail-Adresse ändern')).toBeEnabled();
  expect(await primary(page)).toEqual([]);
  await button('Passwort ändern').click();
  expect(await primary(page)).toEqual(['Weiter']);
  const password = page.getByPlaceholder('Aktuelles Passwort', { exact: true });
  await expect(password).toHaveAttribute('autocomplete', 'current-password');
  await password.fill('Nur im Test');
  await password.press('Enter');
  await expectHeldWrite(page, 'verify-password');
  await answerHeldWrite(page, 'wrong');
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await password.fill('Anderer Testwert');
  await button('Weiter').click();
  await expectHeldWrite(page, 'verify-password', 'verify-password');
  await answerHeldWrite(page, null);
  const next = page.getByPlaceholder('Neues Passwort', { exact: true });
  await expect(next).toHaveAttribute('autocomplete', 'new-password');
  expect(await primary(page)).toEqual(['Passwort aktualisieren']);
  await expect(button('Passwort aktualisieren')).toHaveCSS('height', '52px');
  expect(
    await button('Passwort aktualisieren').evaluate((node) => node.getBoundingClientRect().bottom),
  ).toBeLessThanOrEqual(await button('Zurück').evaluate((node) => node.getBoundingClientRect().top));
  await button('Zurück').click();
  await expect(password).toHaveValue('');
  await button('Abbrechen').click();
  expect(await primary(page)).toEqual([]);
});

test('both steps stay open and a failed mail read keeps the code and leaves the password available', async ({
  page,
}) => {
  await openAccount(page, 'verify_current');
  const code = page.getByRole('textbox', { name: 'Bestätigungscode', exact: true });
  await code.fill('123');
  await page.getByRole('button', { name: 'Passwort ändern' }).click();
  const next = page.getByRole('button', { name: 'Weiter', exact: true });
  await expect(next).toBeEnabled();
  expect(await primary(page)).toEqual(['Code bestätigen']);
  await page
    .getByRole('navigation', { name: 'Einstellungsbereiche' })
    .getByRole('link', { name: 'Profil' })
    .click();
  await expect(page.getByRole('heading', { name: 'Profil', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(code).toHaveValue('123');
  await page.evaluate(() => window.readAccountMail?.(null));
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
  await expect(page.getByRole('main').locator('[data-stale]')).toHaveCount(1);
  await next.click();
  await expect(page.getByRole('main').getByText('Bitte gib dein aktuelles Passwort ein.')).toBeVisible();
  await page.evaluate(() => window.readAccountMail?.({}));
  await expect(page.getByRole('main').locator('[data-stale]')).toHaveCount(0);
  await expect(code).toHaveValue('123');
});

test('a different recipient after a failed read starts without the previous code or error', async ({
  page,
}) => {
  await openAccount(page, 'verify_new');
  const code = page.getByRole('textbox', { name: 'Bestätigungscode', exact: true });
  await code.fill('123');
  await code.press('Enter');
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await page.evaluate(() => window.readAccountMail?.(null));
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await page.evaluate(() => window.readAccountMail?.({ newEmail: 'anders@example.test' }));
  await expect(
    page.getByRole('main').getByText('Wir haben einen sechsstelligen Code an anders@example.test'),
  ).toBeVisible();
  await expect(code).toHaveValue('');
  await expect(code).not.toHaveAttribute('aria-invalid');
});

test('a replacement code for the same inbox clears the previous input', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-04-15T10:00:00Z'));
  await openAccount(page, 'verify_current');
  const code = page.getByRole('textbox', { name: 'Bestätigungscode', exact: true });
  await code.fill('123456');
  await page.evaluate(() => window.readAccountMail?.({ currentOtpExpiresAt: '2026-04-15T10:11:00Z' }));
  await expect(code).toHaveValue('');
  await page.evaluate(() => {
    window.allowEmailRestart = true;
  });
  const cancel = page.getByRole('button', { name: 'E-Mail-Änderung abbrechen', exact: true });
  await expect(cancel).toBeEnabled();
  await cancel.click();
  await expectHeldWrite(page, 'cancel');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('button', { name: 'E-Mail-Adresse ändern', exact: true })).toBeEnabled();
});

test('a refusal that already reports a different recipient leaves the new code field clean', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-04-15T10:00:00Z'));
  await openAccount(page, 'verify_new');
  const main = page.getByRole('main');
  const code = main.getByRole('textbox', { name: 'Bestätigungscode', exact: true });
  await page.evaluate(() => window.readAccountMail?.({ newEmail: 'anders@example.test' }));
  await expect(main.getByText('Wir haben einen sechsstelligen Code an anders@example.test')).toBeVisible();
  await code.fill('123456');
  await code.press('Enter');
  await expectHeldWrite(page, 'verify_new');
  await page.evaluate(() => window.readAccountMail?.(null));
  await expect(main.locator('[data-stale]')).toHaveCount(1);
  await answerHeldWrite(page, 'code');
  await expect(main.getByText('Wir haben einen sechsstelligen Code an neu@example.test')).toBeVisible();
  await expect(code).toHaveValue('');
  await expect(code).not.toHaveAttribute('aria-invalid');
  await page.evaluate(() => window.readAccountMail?.({ newEmail: 'neu@example.test' }));
  await expect(main.locator('[data-stale]')).toHaveCount(0);
  await expect(code).toHaveValue('');
  await expect(code).not.toHaveAttribute('aria-invalid');
});

test('a late refusal cannot reopen a verification cancelled elsewhere', async ({ page }) => {
  await openAccount(page, 'verify_new');
  const code = page.getByRole('textbox', { name: 'Bestätigungscode', exact: true });
  await code.fill('123456');
  await code.press('Enter');
  await expectHeldWrite(page, 'verify_new');
  await page.evaluate(() => window.readAccountMail?.(null));
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await page.evaluate(() => window.readAccountMail?.({ step: 'idle' }));
  const start = page.getByRole('button', { name: 'E-Mail-Adresse ändern' });
  await expect(start).toBeEnabled();
  await answerHeldWrite(page, 'code');
  await start.click();
  await expectHeldWrite(page, 'verify_new', 'start');
  await answerHeldWrite(page, 'cooldown');
  await expect(start).toBeEnabled();
  await expect(code).toHaveCount(0);
});

test('a failed initial mail read offers a retry without a restart or blocking the password', async ({
  page,
}) => {
  await openAccount(page, 'failed');
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'E-Mail-Adresse ändern' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Passwort ändern' }).click();
  await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeEnabled();
});

test('a fresh read keeps the typed address until the saved pending address changes', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-04-15T10:00:00Z'));
  await openAccount(page);
  await page.evaluate(() => {
    window.allowEmailRestart = true;
    window.readAccountMail?.({ step: 'enter_new', currentEmailVerifiedExpiresAt: '2026-04-15T10:10:00Z' });
  });
  const email = page.getByRole('textbox', { name: 'Neue E-Mail-Adresse', exact: true });
  await email.fill('entwurf@example.test');
  await page.evaluate(() =>
    window.readAccountMail?.({ currentEmailVerifiedExpiresAt: '2026-04-15T10:09:00Z' }),
  );
  await expect(page.getByRole('main').getByText('09:00', { exact: true })).toBeVisible();
  await expect(email).toHaveValue('entwurf@example.test');
  await page
    .getByRole('navigation', { name: 'Einstellungsbereiche' })
    .getByRole('link', { name: 'Profil', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Profil', level: 1, exact: true })).toBeVisible();
  await page.goBack();
  await expect(email).toHaveValue('entwurf@example.test');
  await email.press('Enter');
  await expectHeldWrite(page, 'save');
  await answerHeldWrite(page, 'fault');
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    SHARED_FAILURE_MESSAGES.unexpected_error,
  );
  await expect(email).toHaveValue('entwurf@example.test');
  await email.press('Enter');
  await expectHeldWrite(page, 'save', 'save');
  await answerHeldWrite(page, null);
  await expect(
    page.getByRole('main').getByText('Wir haben einen sechsstelligen Code an entwurf@example.test'),
  ).toBeVisible();
  await expect(email).toHaveCount(0);
  await page.evaluate(() =>
    window.readAccountMail?.({
      step: 'verify_new',
      newEmail: 'gespeichert@example.test',
      newEmailOtpExpiresAt: '2026-04-15T10:10:00Z',
    }),
  );
  await expect(
    page.getByRole('main').getByText('Wir haben einen sechsstelligen Code an gespeichert@example.test'),
  ).toBeVisible();
});

for (const [end, first, refusal] of [
  ['cancellation', 'cancel', null],
  ['too many wrong codes', 'verify_new', 'attempts'],
  ['expiry during submission', 'save', 'expired'],
  ['cancellation during delivery', 'save', null],
] as const) {
  test(`a new change starts blank and keeps its draft after ${end}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-04-15T10:00:00Z'));
    await page.addInitScript(
      (cancelDuringDelivery) => {
        window.allowEmailRestart = true;
        window.cancelDuringEmailDelivery = cancelDuringDelivery;
      },
      first === 'save' && refusal === null,
    );
    await openAccount(page, first === 'save' ? undefined : 'verify_new');
    const code = page.getByRole('textbox', { name: 'Bestätigungscode', exact: true });
    const email = page.getByRole('textbox', { name: 'Neue E-Mail-Adresse', exact: true });
    const start = page.getByRole('button', { name: 'E-Mail-Adresse ändern', exact: true });
    if (first === 'cancel') {
      await page.getByRole('button', { name: 'E-Mail-Änderung abbrechen', exact: true }).click();
    } else if (first === 'verify_new') {
      await code.fill('123456');
      await code.press('Enter');
    } else {
      await page.evaluate(() =>
        window.readAccountMail?.({
          step: 'enter_new',
          currentEmailVerifiedExpiresAt: '2026-04-15T10:10:00Z',
        }),
      );
      await email.fill('altentwurf@example.test');
      await email.press('Enter');
    }
    await expectHeldWrite(page, first);
    await answerHeldWrite(page, refusal);
    await expect(start).toBeEnabled();
    // After a local cancellation the page read catches up only after the next verification.
    if (first !== 'cancel') await page.evaluate(() => window.readAccountMail?.({ step: 'idle' }));
    if (refusal) await expect(page.getByRole('main').getByRole('alert')).toHaveText(/\S/);
    await start.click();
    await expectHeldWrite(page, first, 'start');
    await answerHeldWrite(page, null);
    await code.fill('123456');
    await code.press('Enter');
    await expectHeldWrite(page, first, 'start', 'verify_current');
    await answerHeldWrite(page, null);
    await expect(email).toHaveValue('');
    await email.fill('entwurf@example.test');
    await page.evaluate(() =>
      window.readAccountMail?.({
        step: 'enter_new',
        newEmail: null,
        currentOtpExpiresAt: null,
        currentOtpResendAvailableAt: null,
        newEmailOtpExpiresAt: null,
        newEmailResendAvailableAt: null,
        currentEmailVerifiedExpiresAt: '2026-04-15T10:09:00Z',
      }),
    );
    await expect(page.getByRole('main').getByText('09:00', { exact: true })).toBeVisible();
    await expect(email).toHaveValue('entwurf@example.test');
  });
}
