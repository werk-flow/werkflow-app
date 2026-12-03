import { expect, type Locator, type Page, test } from '@playwright/test';
import { datePickerDigits, typeIntoDatePicker } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Bereitschaft ohne Einsatz“ (docs/features/time-tracking.md, „Standby rule“):
// the card names the rule in force today and every switch with who made it and
// the value before. The Admin's save shows its pending state in the first frame,
// sends the choice, the start date and the history it read, and answers a refusal
// with the reason while the choice and the date stay. Büro reads the rule and saves nothing.

const form = (page: Page): Locator => page.getByRole('form', { name: 'Bereitschaftsregel ändern' });
const save = (page: Page): Locator => form(page).getByRole('button', { name: /Regel speichern|Speichert/ });

const choice = (page: Page): Locator =>
  form(page).getByRole('combobox', { name: 'Bereitschaft ohne Einsatz' });
const startDate = (page: Page): Locator =>
  form(page)
    .getByRole('group', { name: 'Gilt ab' })
    .filter({ has: page.getByRole('button', { name: 'Kalender öffnen' }) });

async function choose(page: Page, rule: string, dateIso: string): Promise<void> {
  await choice(page).click();
  await page.getByRole('option', { name: rule, exact: true }).click();
  await typeIntoDatePicker(form(page), 'Gilt ab', datePickerDigits(dateIso));
}

async function chooseCountsFromJanuary(page: Page): Promise<void> {
  await choose(page, 'Zählt als Arbeitszeit', '2027-01-01');
}

test('the Admin’s save is pending at once, sends the switch and confirms it', async ({ page }) => {
  await openContractFixture(page, 'time-standby-rule-admin');
  await chooseCountsFromJanuary(page);
  await save(page).click();

  await expect(page.getByRole('status', { name: 'Bereitschaftsregel wird gespeichert' })).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await expectHeldWrite(page, 'save-standby-rule');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    organizationId: '00000000-0000-4000-8000-0000000000a1',
    countsAsWorkingTime: true,
    effectiveFrom: '2027-01-01',
    expectedRuleCount: 2,
  });

  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText(
    'Ab 01.01.2027: Bereitschaft ohne Einsatz zählt als Arbeitszeit.',
  );
  await expect(save(page)).toBeEnabled();
});

test('a start in a closed month is refused with the reason, and the choice and date stay', async ({
  page,
}) => {
  await openContractFixture(page, 'time-standby-rule-admin');
  // Not the preselected choice, nor the suggested date: a reset to either would show.
  await expect(choice(page)).toContainText('Zählt als Arbeitszeit');
  await choose(page, 'Zählt nicht als Arbeitszeit', '2027-02-15');
  await save(page).click();
  await expectHeldWrite(page, 'save-standby-rule');
  await answerHeldWrite(page, 'period_closed');

  await expect(page.getByRole('alert')).toContainText(
    'Wähle ein Datum nach dem letzten abgeschlossenen Monat.',
  );
  await expect(choice(page)).toContainText('Zählt nicht als Arbeitszeit');
  await expect(startDate(page)).toContainText('15.02.2027');
  await expect(save(page)).toBeEnabled();
});

test('a full history is refused with its own reason, not as a failed save', async ({ page }) => {
  await openContractFixture(page, 'time-standby-rule-admin');
  await chooseCountsFromJanuary(page);
  await save(page).click();
  await expectHeldWrite(page, 'save-standby-rule');
  await answerHeldWrite(page, 'history_full');

  await expect(page.getByRole('alert')).toContainText('Der Verlauf hat schon 500 Umstellungen');
  await expect(page.getByRole('alert')).not.toContainText('konnte nicht gespeichert werden');
});

test('Büro reads the rule and every switch, and has nothing to save', async ({ page }) => {
  await openContractFixture(page, 'time-standby-rule-buero');
  const card = page.getByRole('main');
  await expect(card.getByText('Heute: Zählt nicht als Arbeitszeit')).toBeVisible();
  const history = page.getByRole('list', { name: 'Verlauf der Bereitschaftsregel' });
  await expect(history).toContainText('Ab 01.12.2026: Zählt nicht als Arbeitszeit');
  await expect(history).toContainText('Vorher: Zählt als Arbeitszeit. Geändert von Anna Admin am');
  await expect(history).toContainText('Seit Beginn: Zählt als Arbeitszeit');
  await expect(form(page)).toHaveCount(0);
  await expect(
    card.getByText('Du kannst die Regel einsehen, aber nur der Admin kann sie ändern.'),
  ).toBeVisible();
});
