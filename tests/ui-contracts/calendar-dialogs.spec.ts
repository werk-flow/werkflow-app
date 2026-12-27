import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-01T10:00:00Z'));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.calendarOfficeRole = 'buero';
  });
  await openContractFixture(page, 'planning-options', { stylesheet: true });
});

test('the three entry tabs fit the phone and arrow keys switch the only submitting form', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.holdCalendarMembers = true;
  });
  await button(page, 'Eintrag').click();
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText([/Termin/, /Auftrag/, /Arbeitszeit/]);
  await expect(page.getByRole('tab', { name: 'Arbeitszeit' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('tab', { name: 'Termin' }).press('ArrowRight');
  await expect(page.getByRole('dialog').getByText(/Referenzdaten werden geladen/)).toBeVisible();
  await page.evaluate(() => window.answerCalendarMembers?.(false));
  await expect(
    page.getByRole('dialog').getByText('Die Mitarbeiter konnten nicht geladen werden'),
  ).toBeVisible();
  await page.evaluate(() => {
    window.holdCalendarMembers = false;
  });
  await page.getByRole('button', { name: /Erneut versuchen/ }).click();
  await expect(
    page.getByRole('dialog').getByText('Die Mitarbeiter konnten nicht geladen werden'),
  ).toHaveCount(0);
  await page.getByRole('tab', { name: 'Auftrag' }).press('ArrowRight');
  await expect(button(page, 'Speichern')).toBeVisible();
  await expect(page.getByRole('dialog').locator('form')).toHaveCount(1);
});

test('a refused series keeps the active draft, the shown conflict and its justification', async ({
  page,
}) => {
  await button(page, 'Eintrag').click();
  await button(page, 'Interner Termin').click();
  await page.getByLabel('Titel').fill('Schulung');
  await page.getByRole('dialog').getByText('Wiederholen', { exact: true }).click();
  await expect(button(page, 'Di')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Planung prüfen und speichern').click();
  await page.getByRole('tab', { name: 'Auftrag' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: 'Termin' })).toHaveAttribute('aria-selected', 'true');
  await page.evaluate(() => window.calendarWriteContract.warn(0, 'planning_warning', 'Überschneidung'));
  const save = button(page, 'Mit Begründung planen');
  await save.click();
  const reason = page.getByLabel('Begründung der Abweichung');
  await expect(reason).toBeFocused();
  await reason.fill('Mit dem Team abgestimmt');
  await save.click();
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'failure'));
  await expect(save).toBeEnabled();
  await expect(page.getByRole('dialog').getByText('Überschneidung')).toBeVisible();
  await expect(reason).toHaveValue('Mit dem Team abgestimmt');
  await expect(page.getByLabel('Titel')).toHaveValue('Schulung');
  await expect(save).toBeInViewport();
});

test('series extension wraps below its explanation, skip leads back to the same visit and warning', async ({
  page,
}) => {
  await button(page, 'Serie').click();
  const explanation = page.getByRole('dialog').getByText(/Die Serie ist zunächst/);
  const extend = button(page, 'Serie um sechs Monate verlängern');
  expect(await extend.evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
    await explanation.evaluate((e) => e.getBoundingClientRect().bottom),
  );
  await button(page, 'Auslassen').click();
  await button(page, 'Status speichern').click();
  await expect(page.getByRole('textbox', { name: 'Begründung' })).toBeFocused();
  await button(page, 'Zurück zum Bearbeiten').click();
  await button(page, 'Änderung speichern').click();
  await page.evaluate(() => window.calendarWriteContract.warn(0, 'planning_warning', 'Überschneidung'));
  await expect(page.getByRole('dialog').getByText('Überschneidung')).toBeVisible();
  const reason = page.getByLabel('Begründung');
  await reason.fill('Mit dem Team abgestimmt');
  await button(page, 'Änderung speichern').click();
  await page.evaluate(() =>
    window.calendarWriteContract.warn(1, 'stale_assessment', 'Geänderte Verfügbarkeit'),
  );
  await expect(page.getByRole('dialog').getByText('Geänderte Verfügbarkeit')).toBeVisible();
  await expect(reason).toHaveValue('Mit dem Team abgestimmt');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Serie')).toBeFocused();
  await button(page, 'Einzeltermin').click();
  await expect(button(page, 'Auslassen')).toHaveCount(0);
  await expect(page.getByRole('dialog').getByText('Beginn')).toHaveCount(0);
  await button(page, 'Termin absagen').click();
  await expect(page.getByRole('dialog').getByText('Diesen Termin absagen')).toBeVisible();
});

test('a planning exception shows who and when, and only explicit confirmation accepts a reason', async ({
  page,
}) => {
  await button(page, 'Hinweise').click();
  await expect(page.getByRole('listitem')).toContainText(/Alex Test.*08.09.2026/);
  const confirm = button(page, 'Mit Begründung speichern');
  await confirm.click();
  const field = page.getByLabel('Kurze Begründung');
  await expect(field).toBeFocused();
  await field.fill('Mit dem Team abgestimmt');
  await field.press('Enter');
  await confirm.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const [open, save, kind] of [
  ['Zusage', 'Zusage erfassen', 'commitment'],
  ['Rückfrage', 'Beibehalten', 'resolve'],
  ['Einsatz zurücknehmen', 'Einsatz zurückziehen', 'cancel'],
  ['Zusage zurücknehmen', 'Zusage zurückziehen', 'withdraw'],
] as const) {
  test(open + ' keeps the row dialog and draft until the answer', async ({ page }) => {
    await button(page, open).click();
    const submit = button(page, save);
    const day = page.getByRole('group', { name: 'Zugesagter Tag' });
    if (kind === 'commitment') {
      await expect(day).toHaveText('08.09.2026');
      await day.press('ArrowUp');
    } else {
      await submit.click();
      const reason = page.getByLabel('Begründung');
      await expect(reason).toBeFocused();
      await reason.fill('Abgestimmt');
    }
    await submit.click();
    await expectHeldWrite(page, kind);
    await page.keyboard.press('Escape');
    await expect(submit).toBeDisabled();
    await answerHeldWrite(page, 'unexpected_error');
    await expect(submit).toBeEnabled();
    await expect(page.getByRole('alert')).toBeVisible();
    if (kind !== 'commitment') await expect(page.getByLabel('Begründung')).toHaveValue('Abgestimmt');
    else await expect(day).toHaveText('09.09.2026');
  });
}
