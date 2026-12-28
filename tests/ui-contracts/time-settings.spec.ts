import { expect, test, type Page } from '@playwright/test';
import { datePickerDigits, textInDom, typeIntoDatePicker, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// Einstellungen → Zeiterfassung ("Time settings"): what each form sends, and what stays after a refusal or a
// newer read. These values feed recorded time and pay; the server checks the same. The standby rule's own
// save: time-standby-rule.spec.ts.
const ORGANIZATION_ID = '00000000-0000-4000-8000-0000000000a1';
const FUTURE_DAY = '00000000-0000-4000-8000-0000000000c2';
const NOTHING_TO_SAVE = 'Es gibt keine Änderungen zu speichern.';
const BREAK_SAVE_FAILED = 'Die Zeiterfassungsregeln konnten nicht gespeichert werden.';

type Change = Parameters<NonNullable<Window['uiContractTimeSettings']>>[0];
const show = (page: Page, change: Change) =>
  page.evaluate((next) => window.uiContractTimeSettings?.(next), change);
const inputs = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));

const breakRule = (page: Page) => ({
  mode: page.getByRole('combobox', { name: 'Art der Pausenbuchung' }),
  threshold: page.getByRole('textbox', { name: 'Automatische Schwelle (Minuten)' }),
  duration: page.getByRole('textbox', { name: 'Automatische Pausendauer (Minuten)' }),
  secondStep: page.getByRole('checkbox', { name: /Zweite Stufe für lange Tage/ }),
  secondThreshold: page.getByRole('textbox', { name: 'Zweite Schwelle (Minuten)' }),
  total: page.getByRole('textbox', { name: 'Pause gesamt ab der zweiten Schwelle (Minuten)' }),
  save: page.getByRole('button', { name: 'Zeiterfassung speichern' }),
});
async function choose(page: Page, field: string, option: string): Promise<void> {
  await page.getByRole('combobox', { name: field, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

const SAVED_RULE = {
  breakMode: 'manual',
  autoBreakThresholdMinutes: 360,
  autoBreakDurationMinutes: 30,
  secondStepEnabled: false,
  secondStepThresholdMinutes: 540,
  secondStepDurationMinutes: 45,
} as const;

test('the break rule marks what cannot be, sends every value of the rule and keeps a refused draft', async ({
  page,
}) => {
  await openContractFixture(page, 'time-settings');
  const rule = breakRule(page);
  await expect(rule.threshold).toBeDisabled();
  await rule.save.click();
  await expect(visibleText(page, NOTHING_TO_SAVE)).toBeVisible();

  await rule.mode.click();
  await page.getByRole('option', { name: 'Pause automatisch abziehen' }).click();
  await expect(page.getByRole('main')).toContainText('wird die feste Pausenzeit automatisch abgezogen');
  await rule.threshold.fill('300 Min');
  await expect(rule.threshold).toHaveValue('300');
  await rule.duration.fill('301');
  await rule.duration.press('Enter');
  await expect(rule.duration).toBeFocused();
  await expect(rule.duration).toHaveAccessibleDescription(
    /Die Pause darf nicht länger als die Schwelle sein\./,
  );
  expect(await inputs(page)).toEqual([]);

  await rule.duration.fill('20');
  await rule.duration.press('Enter');
  await expectHeldWrite(page, 'updateTimeTrackingSettings');
  const sent = {
    ...SAVED_RULE,
    breakMode: 'automatic',
    autoBreakThresholdMinutes: 300,
    autoBreakDurationMinutes: 20,
  };
  expect(await inputs(page)).toEqual([sent]);
  await answerHeldWrite(page, 'update_failed');
  await expect(visibleText(page, BREAK_SAVE_FAILED)).toBeVisible();
  await expect(rule.duration).toHaveValue('20');

  await rule.save.click();
  await expectHeldWrite(page, 'updateTimeTrackingSettings', 'updateTimeTrackingSettings');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Die Regeln für die Zeiterfassung wurden gespeichert.')).toBeVisible();
  await show(page, { breakRule: { ...sent, breakMode: 'automatic' } });
  await expect(rule.duration).toHaveValue('20');
  await rule.save.click();
  await expect(visibleText(page, NOTHING_TO_SAVE)).toBeVisible();
});

test('the second step is checked only while it is on, and its switch works in manual mode', async ({
  page,
}) => {
  await openContractFixture(page, 'time-settings');
  await show(page, {
    breakRule: {
      ...SAVED_RULE,
      breakMode: 'automatic',
      secondStepEnabled: true,
      secondStepThresholdMinutes: 200,
    },
  });
  const rule = breakRule(page);
  await rule.total.fill('50');
  await rule.save.click();
  await expect(rule.secondThreshold).toHaveAccessibleDescription(
    /Die zweite Schwelle muss nach der ersten liegen\./,
  );
  expect(await inputs(page)).toEqual([]);

  await choose(page, 'Art der Pausenbuchung', 'Pause manuell stempeln');
  await expect(rule.secondThreshold).toBeDisabled();
  await rule.secondStep.click();
  await rule.save.click();
  await expectHeldWrite(page, 'updateTimeTrackingSettings');
  expect(await inputs(page)).toEqual([
    { ...SAVED_RULE, secondStepThresholdMinutes: 200, secondStepDurationMinutes: 50 },
  ]);
});

test('a refresh keeps the break draft until saved values change and a late refusal stays visible', async ({
  page,
}) => {
  await openContractFixture(page, 'time-settings');
  const rule = breakRule(page);
  await choose(page, 'Art der Pausenbuchung', 'Pause automatisch abziehen');
  await rule.duration.fill('35');
  await show(page, { breakRule: { ...SAVED_RULE } });
  await expect(rule.duration).toHaveValue('35');
  await rule.save.click();
  await expectHeldWrite(page, 'updateTimeTrackingSettings');
  await show(page, { breakRule: { ...SAVED_RULE, autoBreakDurationMinutes: 25 } });
  await expect(rule.duration).toHaveValue('25');
  await answerHeldWrite(page, 'update_failed');
  await expect(visibleText(page, BREAK_SAVE_FAILED)).toBeVisible();
  await expect(rule.duration).toHaveValue('25');
  await expect(rule.mode).toContainText('Pause manuell stempeln');
});

test('a saved break duration stays visible until the next read', async ({ page }) => {
  await openContractFixture(page, 'time-settings');
  const rule = breakRule(page);
  const original = { ...SAVED_RULE, breakMode: 'automatic' } as const;
  await show(page, { breakRule: original });
  await rule.duration.fill('35');
  await rule.save.click();
  await expectHeldWrite(page, 'updateTimeTrackingSettings');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Die Regeln für die Zeiterfassung wurden gespeichert.')).toBeVisible();
  await expect(rule.duration).toHaveValue('35');
  await rule.save.click();
  await expect(visibleText(page, NOTHING_TO_SAVE)).toBeVisible();
  expect(await inputs(page)).toHaveLength(1);
  await show(page, { breakRule: { ...original, autoBreakDurationMinutes: 25 } });
  await expect(rule.duration).toHaveValue('25');
});

test('a successful break save cannot overwrite a rule restored before the next read', async ({ page }) => {
  await openContractFixture(page, 'time-settings');
  const rule = breakRule(page);
  const original = { ...SAVED_RULE, breakMode: 'automatic' } as const;
  await show(page, { breakRule: original });
  await rule.duration.fill('35');
  await rule.save.click();
  await expectHeldWrite(page, 'updateTimeTrackingSettings');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Die Regeln für die Zeiterfassung wurden gespeichert.')).toBeVisible();
  await show(page, { breakRule: { ...original } });
  await rule.save.click();
  expect(await inputs(page)).toEqual([{ ...original, autoBreakDurationMinutes: 35 }]);
  await expect(rule.duration).toHaveValue('30');
  await expect(visibleText(page, NOTHING_TO_SAVE)).toBeVisible();
});

test('saving the original break rule clears the previous refusal without another write', async ({ page }) => {
  await openContractFixture(page, 'time-settings');
  const rule = breakRule(page);
  await rule.secondStep.click();
  await rule.save.click();
  await expectHeldWrite(page, 'updateTimeTrackingSettings');
  await answerHeldWrite(page, 'update_failed');
  await expect(visibleText(page, BREAK_SAVE_FAILED)).toBeVisible();
  await rule.secondStep.click();
  await rule.save.click();
  await expect(visibleText(page, NOTHING_TO_SAVE)).toBeVisible();
  await expect(textInDom(page, BREAK_SAVE_FAILED)).toHaveCount(0);
  expect(await inputs(page)).toHaveLength(1);
});

test('the allowance sends cents, unit, date and the history it read, and keeps a refused draft', async ({
  page,
}) => {
  await openContractFixture(page, 'time-settings');
  const form = page.getByRole('form', { name: 'Bereitschaftspauschale ändern' });
  const amount = form.getByRole('textbox', { name: 'Betrag in Euro' });
  const save = form.getByRole('button', { name: 'Pauschale speichern' });
  await expect(amount).toHaveValue('150,00');
  await amount.fill('10.000,01');
  await save.click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAccessibleDescription(/höchstens 10\.000,00/);
  expect(await inputs(page)).toEqual([]);

  await choose(page, 'Pauschale', 'Pro Schicht');
  await amount.fill('80,50');
  await typeIntoDatePicker(form, 'Gilt ab', datePickerDigits('2037-04-01'));
  await save.click();
  await expectHeldWrite(page, 'saveStandbyAllowance');
  expect(await inputs(page)).toEqual([
    {
      organizationId: ORGANIZATION_ID,
      amountCents: 8050,
      unit: 'shift',
      effectiveFrom: '2037-04-01',
      expectedRuleCount: 1,
    },
  ]);
  await answerHeldWrite(page, 'period_closed');
  await expect(visibleText(page, 'Wähle ein Datum nach dem letzten abgeschlossenen Monat.')).toBeVisible();
  await expect(amount).toHaveValue('80,50');
  await expect(form).toContainText('01.04.2037');
});

for (const [name, button, action] of [
  ['Bereitschaftsregel ändern', 'Regel speichern', 'save-standby-rule'],
  ['Bereitschaftspauschale ändern', 'Pauschale speichern', 'saveStandbyAllowance'],
] as const)
  test(`${name}: a late refusal names the submitted date and leaves the new date alone`, async ({ page }) => {
    await openContractFixture(page, 'time-settings');
    const form = page.getByRole('form', { name });
    await typeIntoDatePicker(form, 'Gilt ab', datePickerDigits('2037-01-15'));
    await form.getByRole('button', { name: button }).click();
    await expectHeldWrite(page, action);
    await typeIntoDatePicker(form, 'Gilt ab', datePickerDigits('2037-03-15'));
    const region = page.getByRole('combobox', { name: 'Bundesland' });
    await region.focus();
    await answerHeldWrite(page, 'period_closed');
    await expect(form.getByRole('alert')).toContainText('15.01.2037');
    await expect(region).toBeFocused();
    const date = form.getByRole('group', { name: 'Gilt ab' });
    await expect(date).toContainText('15.03.2037');
    await expect(date).not.toHaveAttribute('data-invalid', 'true');
  });

const refreshAllowance = (page: Page) =>
  show(page, {
    standbyAllowance: {
      lines: [],
      ruleCount: 2,
      today: { amountCents: 9000, unit: 'shift' },
      todayDate: '2037-03-03',
    },
  });

test('a newer allowance history keeps a pending save and its refusal visible', async ({ page }) => {
  await openContractFixture(page, 'time-settings');
  const form = page.getByRole('form', { name: 'Bereitschaftspauschale ändern' });
  const amount = form.getByRole('textbox', { name: 'Betrag in Euro' });
  await amount.fill('80,50');
  await form.getByRole('button', { name: 'Pauschale speichern' }).click();
  await expectHeldWrite(page, 'saveStandbyAllowance');
  await refreshAllowance(page);
  await expect(amount).toHaveValue('90,00');
  await expect(form.getByRole('button', { name: 'Speichert…' })).toBeDisabled();
  await answerHeldWrite(page, 'settings_changed');
  await expect(form.getByRole('alert')).toContainText('Die Pauschale wurde gerade woanders geändert.');
  await expect(amount).toHaveValue('90,00');
  await expect(form.getByRole('button', { name: 'Pauschale speichern' })).toBeEnabled();
});

test('a switched-off allowance sends no amount, and a newer history starts a new draft', async ({ page }) => {
  await openContractFixture(page, 'time-settings');
  const form = page.getByRole('form', { name: 'Bereitschaftspauschale ändern' });
  await choose(page, 'Pauschale', 'Aus');
  await expect(form.getByRole('textbox', { name: 'Betrag in Euro' })).toHaveCount(0);
  await form.getByRole('button', { name: 'Pauschale speichern' }).click();
  await expectHeldWrite(page, 'saveStandbyAllowance');
  expect(await inputs(page)).toEqual([
    {
      organizationId: ORGANIZATION_ID,
      amountCents: null,
      unit: null,
      effectiveFrom: '2037-03-02',
      expectedRuleCount: 1,
    },
  ]);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Ab 02.03.2037: Bereitschaftspauschale aus.')).toBeVisible();

  await refreshAllowance(page);
  await expect(form.getByRole('textbox', { name: 'Betrag in Euro' })).toHaveValue('90,00');
  await expect(form).toContainText('03.03.2037');
});

test('a newer standby history keeps the choice, and the save names that history', async ({ page }) => {
  await openContractFixture(page, 'time-settings');
  const form = page.getByRole('form', { name: 'Bereitschaftsregel ändern' });
  await expect(form.getByRole('combobox')).toContainText('Zählt als Arbeitszeit');
  await show(page, {
    standbyRule: {
      lines: [],
      ruleCount: 3,
      countsToday: true,
      zeitkontoFollowsRule: true,
      today: '2037-03-05',
    },
  });
  await expect(form.getByRole('combobox')).toContainText('Zählt als Arbeitszeit');
  await form.getByRole('button', { name: 'Regel speichern' }).click();
  await expectHeldWrite(page, 'save-standby-rule');
  expect(await inputs(page)).toEqual([
    {
      organizationId: ORGANIZATION_ID,
      countsAsWorkingTime: true,
      effectiveFrom: '2037-03-05',
      expectedRuleCount: 3,
    },
  ]);
});

test('the holiday calendar sends the region or none, and a refusal keeps the choice', async ({ page }) => {
  await openContractFixture(page, 'time-settings');
  const region = page.getByRole('combobox', { name: 'Bundesland' });
  const save = page.getByRole('button', { name: 'Feiertagskalender speichern' });
  await expect(region).toContainText('Nordrhein-Westfalen');
  await save.click();
  await expect(visibleText(page, NOTHING_TO_SAVE)).toBeVisible();
  expect(await inputs(page)).toEqual([]);

  await region.click();
  await page.getByRole('option', { name: 'Kein Feiertagskalender' }).click();
  await save.click();
  await expectHeldWrite(page, 'setHolidayRegion');
  expect(await inputs(page)).toEqual([{ region: null }]);
  await answerHeldWrite(page, 'update_failed');
  await expect(visibleText(page, 'Der Feiertagskalender konnte nicht gespeichert werden.')).toBeVisible();
  await expect(region).toContainText('Kein Feiertagskalender');
  await region.click();
  await page.getByPlaceholder('Bundesland suchen …').fill('Nordrhein');
  await page.getByRole('option', { name: 'Nordrhein-Westfalen' }).click();
  await save.click();
  await expect(textInDom(page, 'Der Feiertagskalender konnte nicht gespeichert werden.')).toHaveCount(0);
  expect(await inputs(page)).toEqual([{ region: null }]);
});

test('a saved holiday region stays visible until the next read restores the original region', async ({
  page,
}) => {
  await openContractFixture(page, 'time-settings');
  const region = page.getByRole('combobox', { name: 'Bundesland' });
  const save = page.getByRole('button', { name: 'Feiertagskalender speichern' });
  await region.click();
  await page.getByRole('option', { name: 'Kein Feiertagskalender' }).click();
  await save.click();
  await expectHeldWrite(page, 'setHolidayRegion');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Der Feiertagskalender wurde gespeichert.')).toBeVisible();
  await expect(region).toContainText('Kein Feiertagskalender');
  await save.click();
  await expect(visibleText(page, NOTHING_TO_SAVE)).toBeVisible();
  expect(await inputs(page)).toEqual([{ region: null }]);
  await show(page, { holidayRegion: 'NW' });
  await expect(region).toContainText('Nordrhein-Westfalen');
});

test('an untouched region follows another admin, and a chosen one stays', async ({ page }) => {
  await openContractFixture(page, 'time-settings');
  const region = page.getByRole('combobox', { name: 'Bundesland' });
  const save = page.getByRole('button', { name: 'Feiertagskalender speichern' });
  await expect(region).toContainText('Nordrhein-Westfalen');
  await show(page, { holidayRegion: 'BY' });
  await expect(region).toContainText('Bayern');
  await save.click();
  await expect(visibleText(page, NOTHING_TO_SAVE)).toBeVisible();
  expect(await inputs(page)).toEqual([]);

  await region.click();
  await page.getByPlaceholder('Bundesland suchen …').fill('Hessen');
  await page.getByRole('option', { name: 'Hessen' }).click();
  await show(page, { holidayRegion: 'BE' });
  await expect(region).toContainText('Hessen');
  await save.click();
  await expectHeldWrite(page, 'setHolidayRegion');
  expect(await inputs(page)).toEqual([{ region: 'HE' }]);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Der Feiertagskalender wurde gespeichert.')).toBeVisible();
  // Another save overtook ours before the first refreshed read.
  await show(page, { holidayRegion: 'HH' });
  await expect(region).toContainText('Hamburg');
  await save.click();
  expect(await inputs(page)).toEqual([{ region: 'HE' }]);
});

for (const role of ['admin', 'buero'] as const)
  test(`${role} adds a closure day and removes only one that is not past`, async ({ page }) => {
    await openContractFixture(page, 'time-settings');
    await show(page, { role });
    const main = page.getByRole('main');
    const label = main.getByRole('textbox', { name: 'Bezeichnung (optional)' });
    const add = main.getByRole('button', { name: 'Eintragen' });
    await label.fill('Inventur');
    await add.click();
    await expect(visibleText(page, 'Bitte gib ein gültiges Datum an.')).toBeVisible();
    expect(await inputs(page)).toEqual([]);

    await typeIntoDatePicker(main, 'Datum der Betriebsruhe', datePickerDigits('2099-12-24'));
    await label.press('Enter');
    await expectHeldWrite(page, 'addClosureDay');
    expect(await inputs(page)).toEqual([{ closureDate: '2099-12-24', label: 'Inventur' }]);
    await answerHeldWrite(page, 'duplicate_date');
    await expect(visibleText(page, 'Für dieses Datum ist bereits Betriebsruhe eingetragen.')).toBeVisible();
    await expect(main.getByRole('group', { name: 'Datum der Betriebsruhe' })).toBeFocused();
    await expect(label).toHaveValue('Inventur');
    await add.click();
    await expectHeldWrite(page, 'addClosureDay', 'addClosureDay');
    await answerHeldWrite(page, null);
    await expect(label).toHaveValue('');

    await expect(main).toContainText('Betriebsruhe · vergangen');
    const remove = main.getByRole('button', { name: /^Betriebsruhe am .* entfernen$/ });
    await expect(remove).toHaveCount(1);
    await remove.click();
    await expectHeldWrite(page, 'addClosureDay', 'addClosureDay', 'removeClosureDay');
    expect((await inputs(page))[2]).toEqual({ closureDayId: FUTURE_DAY });
    await expect(remove).toBeDisabled();
    await answerHeldWrite(page, 'delete_failed');
    await expect(visibleText(page, 'Der Betriebsruhe-Tag konnte nicht entfernt werden.')).toBeVisible();
    await expect(remove).toBeEnabled();
  });

test('Büro reads every rule, is offered no save but the closure days, and keeps the way to the time rules', async ({
  page,
}) => {
  await openContractFixture(page, 'time-settings');
  await show(page, { role: 'buero' });
  const main = page.getByRole('main');
  const { mode, threshold, duration, secondStep, secondThreshold, total } = breakRule(page);
  for (const control of [mode, threshold, duration, secondStep, secondThreshold, total])
    await expect(control).toBeDisabled();
  await expect(main.getByRole('combobox', { name: 'Bundesland' })).toBeDisabled();
  await expect(main.getByRole('button', { name: /speichern/ })).toHaveCount(0);
  await expect(main.getByRole('form')).toHaveCount(1);
  await expect(main.getByRole('form', { name: 'Betriebsruhe' })).toBeVisible();
  for (const reader of [
    'Du kannst diese Regeln einsehen, aber nur der Admin kann sie ändern.',
    'Du kannst die Regel einsehen, aber nur der Admin kann sie ändern.',
    'Du kannst die Pauschale einsehen, aber nur der Admin kann sie ändern.',
    'Du kannst den Feiertagskalender einsehen, aber nur der Admin kann ihn ändern.',
  ])
    await expect(main).toContainText(reader);
  await expect(main).toContainText('Heute: 150,00 € pro Woche');
  await expect(main.getByRole('link', { name: 'Zu den Zeitkonto-Regeln' })).toHaveAttribute(
    'href',
    '/zeiterfassung/einstellungen',
  );
});

test('a failed standby read holds its own group with the draft, and the other forms still save', async ({
  page,
}) => {
  await openContractFixture(page, 'time-settings');
  const form = page.getByRole('form', { name: 'Bereitschaftspauschale ändern' });
  await form.getByRole('textbox', { name: 'Betrag in Euro' }).fill('80,50');
  await show(page, { standbyAllowance: null });
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
  const main = page.getByRole('main');
  await expect(main.locator('[inert]')).toHaveCount(1);
  await expect(main.locator('#bereitschaftspauschale [inert]')).toHaveCount(1);
  await expect(form.getByRole('textbox', { name: 'Betrag in Euro' })).toHaveValue('80,50');

  // Opened with the failure, as another organization's page.
  await show(page, { organizationId: '00000000-0000-4000-8000-0000000000a2', standbyRule: null });
  await expect(visibleText(page, 'Die Bereitschaftsregel konnte nicht geladen werden')).toBeVisible();
  await expect(visibleText(page, 'Die Bereitschaftspauschale konnte nicht geladen werden')).toBeVisible();
  await expect(page.getByRole('form', { name: /^Bereitschaft/ })).toHaveCount(0);
  await breakRule(page).secondStep.click();
  await breakRule(page).save.click();
  await expectHeldWrite(page, 'updateTimeTrackingSettings');
  expect(await inputs(page)).toEqual([{ ...SAVED_RULE, secondStepEnabled: true }]);
});
