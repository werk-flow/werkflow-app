import { expect, test, type Locator, type Page } from '@playwright/test';
import { ERROR_MESSAGES } from '@/components/settings/responsibility-display';
import type { ResponsibilityDelegation } from '@/lib/responsibilities/resolution';
import type { OrgRole } from '@/lib/roles';
import {
  datePickerDigits,
  escapeRegExp,
  selectFromSearchable,
  textInDom,
  typeIntoDatePicker,
  visibleText,
} from '../golden/support/steps/shared';
import { recordRenders } from './render-recorder';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The page's own sentences, so that a new wording cannot leave a "no longer says" check without meaning.
const noHolder = new RegExp(escapeRegExp(ERROR_MESSAGES.responsibility_delegator_not_current_holder));
const noMember = new RegExp(escapeRegExp(ERROR_MESSAGES.responsibility_substitute_not_active_member));

// Einstellungen → Mitarbeiter ("Personnel settings"): what each dialog sends, what stays after a refusal, and
// which roles are offered a change. Who may approve times and absences depends on these values.
const id = (digits: string) => `00000000-0000-4000-8000-0000000000${digits}`;
const ADA = id('b1');
const BERTA = id('b2');
const EMIL = id('b3');

// With the stylesheet: „Vorlage“ stands in the header or below the page, never in both places.
const openPage = (page: Page) =>
  openContractFixture(page, 'personnel-settings', { heading: 'Mitarbeiter', stylesheet: true });
type Change = Parameters<NonNullable<Window['uiContractPersonnelSettings']>>[0];
const show = (page: Page, change: Change) =>
  page.evaluate((next) => window.uiContractPersonnelSettings?.(next), change);
const STALE = 'Diese Angaben konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell.';
const inputs = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
const rule = (page: Page, responsibility = 'time_approval') =>
  page.getByTestId(`responsibility-${responsibility}`);

const delegation = (change: Partial<ResponsibilityDelegation>): ResponsibilityDelegation => ({
  id: id('d1'),
  responsibility: 'time_approval',
  delegatorEmployeeRecordId: ADA,
  substituteEmployeeRecordId: EMIL,
  validFrom: '2037-03-01',
  validUntil: '2037-03-10',
  revokedFrom: null,
  revokedOn: null,
  ...change,
});

const person = (employeeRecordId: string, firstName: string, lastName: string, role: OrgRole) => ({
  employeeRecordId,
  userId: employeeRecordId,
  firstName,
  lastName,
  email: null,
  role,
});
const WITHOUT_EMIL = [person(ADA, 'Ada', 'Admin', 'admin'), person(BERTA, 'Berta', 'Büro', 'buero')];

const OUTDATED =
  'Die Verantwortlichkeit wurde zwischenzeitlich geändert. Bitte prüfe die aktuelle Wirkung erneut.';
/** Another admin names Berta alone: the next preview reads that version, and the page shows it. */
async function saveElsewhere(page: Page, configurationId: string, data: NonNullable<Change['data']> = {}) {
  await page.evaluate((next) => {
    window.uiContractConfigurationId = next;
  }, configurationId);
  await show(page, {
    data,
    rule: {
      responsibility: 'time_approval',
      configurationId,
      mode: 'selected',
      holders: [
        {
          employeeRecordId: BERTA,
          userId: BERTA,
          isLastingHolder: true,
          source: { kind: 'direct_assignment', assignmentId: id('ec'), configurationId },
        },
      ],
    },
  });
}

// WebKit reports each tap as a touch pointer followed by a single mouse click.
// Replay the event times so the test does not depend on how quickly the fixture answers.
async function tap(button: Locator, at: number) {
  await button.evaluate((element, timeStamp) => {
    for (const type of ['pointerdown', 'pointerup']) {
      const event = new PointerEvent(type, { bubbles: true, pointerType: 'touch' });
      Object.defineProperty(event, 'timeStamp', { value: timeStamp });
      element.dispatchEvent(event);
    }
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  }, at);
}

async function openHolderChecklist(page: Page) {
  await rule(page).getByRole('button', { name: 'Verantwortung ändern' }).click();
  const dialog = page.getByRole('dialog', { name: 'Zeitfreigaben ändern' });
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByRole('combobox', { name: 'Verantwortliche Personen' }).click();
  await page.getByRole('option', { name: 'Bestimmte Personen' }).click();
  return dialog;
}

for (const [root, limit] of [
  ['PersonnelSettingsSkeleton', 53],
  ['PersonnelSettings', 79],
] as const) {
  test(`opening Mitarbeiter as Admin keeps ${root} within its render limit`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript((loading) => {
      window.uiContractPersonnelLoading = loading;
    }, root === 'PersonnelSettingsSkeleton');
    await recordRenders(page, { root });
    await openPage(page);
    await expect(page.getByRole('heading', { level: 3, name: 'Zeitfreigaben' })).toBeVisible();
    const renders = await page.evaluate(() => window.uiContractRenders);
    expect(renders).toContain(root);
    expect(renders.length).toBeLessThanOrEqual(limit);
  });
}

test('a changed responsibility is previewed first, and only the confirmation saves it', async ({ page }) => {
  await openPage(page);
  const dialog = await openHolderChecklist(page);
  const preview = dialog.getByRole('button', { name: 'Wirkung prüfen' });
  const confirm = dialog.getByRole('button', { name: 'Änderung bestätigen' });
  await expect(dialog.getByRole('checkbox', { name: /Ada Admin/ })).toBeChecked();
  await dialog.getByRole('checkbox', { name: /Berta Büro/ }).uncheck();
  await dialog.getByRole('checkbox', { name: /Emil Einsatz/ }).check();
  await expect(confirm).toHaveCount(0);

  const chosen = { responsibility: 'time_approval', mode: 'selected', employeeRecordIds: [ADA, EMIL] };
  await preview.click();
  await expectHeldWrite(page, 'previewResponsibilityConfiguration');
  expect(await inputs(page)).toEqual([chosen]);
  await answerHeldWrite(page, 'responsibility_requires_active_holder');
  await expect(
    visibleText(dialog, 'Mindestens eine aktive Person muss verantwortlich bleiben.'),
  ).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: /Emil Einsatz/ })).toBeChecked();

  await preview.click();
  await answerHeldWrite(page, null);
  const effect = dialog.getByTestId('effective-access-preview');
  await expect(effect).toContainText('02.03.2037');
  await expect(effect.getByTestId('preview-gained')).toContainText('Emil Einsatz');
  await expect(effect.getByTestId('preview-lost')).toContainText('Niemand');
  await expect(effect.getByTestId('preview-effective')).toContainText('Ada Admin, Emil Einsatz');

  // Every further change needs a new preview.
  await dialog.getByRole('checkbox', { name: /Berta Büro/ }).check();
  await expect(effect).toHaveCount(0);
  await expect(confirm).toHaveCount(0);
  await dialog.getByRole('checkbox', { name: /Berta Büro/ }).uncheck();
  await preview.click();
  await answerHeldWrite(page, null);

  await confirm.dblclick();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeDisabled();
  const saved = { ...chosen, expectedConfigurationId: id('e9') };
  expect(await inputs(page)).toEqual([chosen, chosen, chosen, saved]);
  await answerHeldWrite(page, 'responsibility_configuration_changed');
  await expect(visibleText(dialog, OUTDATED)).toBeVisible();
  await expect(textInDom(page, OUTDATED)).toHaveCount(1);
  await expect(effect).toHaveCount(0);
  await expect(confirm).toHaveCount(0);
  await saveElsewhere(page, id('ea'));
  await expect(dialog.getByRole('checkbox', { name: /Emil Einsatz/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Berta Büro/ })).not.toBeChecked();
  await preview.click();
  expect((await inputs(page)).at(-1)).toEqual(chosen);
  await answerHeldWrite(page, null);
  await expect(effect).toBeVisible();
  await expect(textInDom(page, OUTDATED)).toHaveCount(0);
  await confirm.click();
  expect((await inputs(page)).at(-1)).toEqual({ ...chosen, expectedConfigurationId: id('ea') });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, 'Zeitfreigaben wurden gespeichert.')).toBeVisible();
});

test('a change in office membership invalidates the role preview even with the same rule', async ({
  page,
}) => {
  await openPage(page);
  await saveElsewhere(page, id('ea'));
  await rule(page).getByRole('button', { name: 'Verantwortung ändern' }).click();
  const dialog = page.getByRole('dialog', { name: 'Zeitfreigaben ändern' });
  const mode = dialog.getByRole('combobox', { name: 'Verantwortliche Personen' });
  await mode.click();
  await page.getByRole('option', { name: 'Standardrollen: Admin und Büro' }).click();
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  await answerHeldWrite(page, null);
  const confirm = dialog.getByRole('button', { name: 'Änderung bestätigen' });
  await expect(confirm).toBeVisible();
  await show(page, { data: { people: [...WITHOUT_EMIL, person(EMIL, 'Emil', 'Einsatz', 'buero')] } });
  await expect(visibleText(dialog, OUTDATED)).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(mode).toContainText('Standardrollen: Admin und Büro');
});

test('a refused holder stays explained through a failed refresh and the remaining choices survive', async ({
  page,
}) => {
  await openPage(page);
  const dialog = await openHolderChecklist(page);
  await dialog.getByRole('checkbox', { name: /Emil Einsatz/ }).check();
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  await answerHeldWrite(page, null);
  const confirm = dialog.getByRole('button', { name: 'Änderung bestätigen' });
  await confirm.click();
  await answerHeldWrite(page, 'responsibility_holder_not_active_member');
  const refusal = 'Eine ausgewählte Person ist kein aktives Organisationsmitglied mehr.';
  await expect(dialog).toContainText(refusal);
  await expect(confirm).toHaveCount(0);
  await show(page, { data: null });
  await expect(dialog).toContainText(STALE);
  await expect(visibleText(dialog, refusal)).toBeVisible();
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await show(page, { data: { people: WITHOUT_EMIL } });
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  expect((await inputs(page)).at(-1)).toMatchObject({ employeeRecordIds: [ADA, BERTA] });
});

test('a substitution error follows the submitted person and the current pair', async ({ page }) => {
  await openPage(page);
  await rule(page).getByRole('button', { name: 'Vertretung eintragen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Vertretung für Zeitfreigaben' });
  const delegator = dialog.getByRole('combobox', { name: 'Verantwortliche Person' });
  const substitute = dialog.getByRole('combobox', { name: 'Vertretung' });
  const save = dialog.getByRole('button', { name: 'Vertretung speichern' });
  await selectFromSearchable(page, substitute, 'Emil Einsatz');
  await save.click();
  await expectHeldWrite(page, 'createResponsibilityDelegation');
  await selectFromSearchable(page, substitute, 'Berta Büro');
  const note = dialog.getByRole('textbox', { name: 'Hinweis (optional)' });
  // The closed picker returns the focus to its field a timer later, which would take it from the note.
  await expect(substitute).toBeFocused();
  await note.focus();
  await answerHeldWrite(page, 'responsibility_substitute_not_active_member');
  await expect(save).toBeEnabled();
  await expect(note).toBeFocused();
  await expect(substitute).not.toHaveAccessibleDescription(noMember);
  await selectFromSearchable(page, delegator, 'Berta Büro');
  await save.click();
  await expect(substitute).toHaveAccessibleDescription(/müssen verschieden sein/);
  await selectFromSearchable(page, delegator, 'Ada Admin');
  await expect(substitute).not.toHaveAccessibleDescription(/müssen verschieden sein/);
});

test('a refreshed read invalidates a proposed holder’s delegation even when the saved holders look unchanged', async ({
  page,
}) => {
  await openPage(page);
  // Only Berta holds the saved rule. Ada regaining access would now pass approval to Emil
  // under the proposed rule. Neither Ada’s access nor this effect is part of the current rule.
  await saveElsewhere(page, id('ea'), { delegations: [delegation({})] });
  await rule(page).getByRole('button', { name: 'Verantwortung ändern' }).click();
  const dialog = page.getByRole('dialog', { name: 'Zeitfreigaben ändern' });
  const ada = dialog.getByRole('checkbox', { name: /Ada Admin/ });
  await ada.check();
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  await answerHeldWrite(page, null);
  const confirm = dialog.getByRole('button', { name: 'Änderung bestätigen' });
  await expect(confirm).toBeVisible();
  await show(page, { data: {} });
  await expect(confirm).toHaveCount(0);
  await expect(ada).toBeChecked();
  await expect(visibleText(dialog, OUTDATED)).toBeVisible();
});

test('a suspended holder who can no longer delegate invalidates an unchanged rule preview', async ({
  page,
}) => {
  await openPage(page);
  const configurationId = id('ea');
  const source = { kind: 'direct_assignment', assignmentId: id('ec'), configurationId } as const;
  const holder = { employeeRecordId: BERTA, userId: BERTA, isLastingHolder: true, source };
  const substitute = {
    employeeRecordId: EMIL,
    userId: EMIL,
    isLastingHolder: false,
    source: {
      kind: 'delegation',
      configurationId,
      delegationId: id('d1'),
      delegatedFromEmployeeRecordId: BERTA,
      validFrom: '2037-03-01',
      validUntil: '2037-03-10',
      inheritedSource: source,
    },
  } as const;
  const saved = { responsibility: 'time_approval', configurationId, mode: 'selected' } as const;
  await show(page, {
    data: { delegations: [delegation({ delegatorEmployeeRecordId: BERTA })] },
    rule: { ...saved, holders: [holder, substitute] },
  });
  await rule(page).getByRole('button', { name: 'Verantwortung ändern' }).click();
  const dialog = page.getByRole('dialog', { name: 'Zeitfreigaben ändern' });
  await dialog.getByRole('checkbox', { name: /Ada Admin/ }).check();
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  await answerHeldWrite(page, null);
  const confirm = dialog.getByRole('button', { name: 'Änderung bestätigen' });
  await expect(confirm).toBeVisible();
  await show(page, { rule: { ...saved, holders: [{ ...holder, isLastingHolder: false }] } });
  await expect(confirm).toHaveCount(0);
  await expect(dialog.getByRole('checkbox', { name: /Ada Admin/ })).toBeChecked();
});

test('a server refusal expires once the page confirms then restores eligibility', async ({ page }) => {
  await openPage(page);
  await rule(page).getByRole('button', { name: 'Vertretung eintragen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Vertretung für Zeitfreigaben' });
  const delegator = dialog.getByRole('combobox', { name: 'Verantwortliche Person' });
  const substitute = dialog.getByRole('combobox', { name: 'Vertretung' });
  const save = dialog.getByRole('button', { name: 'Vertretung speichern' });
  await selectFromSearchable(page, substitute, 'Emil Einsatz');
  await save.click();
  await answerHeldWrite(page, 'responsibility_substitute_not_active_member');
  await expect(substitute).toHaveAccessibleDescription(noMember);
  await show(page, { data: { people: WITHOUT_EMIL } });
  await expect(rule(page).getByText('Berta Büro', { exact: true })).toHaveCount(1);
  await show(page, { data: { people: [...WITHOUT_EMIL, person(EMIL, 'Emil', 'Einsatz', 'employee')] } });
  await expect(substitute).not.toHaveAccessibleDescription(noMember);
  await save.click();
  await answerHeldWrite(page, 'responsibility_delegator_not_current_holder');
  await expect(delegator).toHaveAccessibleDescription(noHolder);
  await saveElsewhere(page, id('eb'));
  await expect(rule(page).getByText('Ada Admin', { exact: true })).toHaveCount(0);
  await show(page, {
    rule: {
      responsibility: 'time_approval',
      configurationId: id('ec'),
      mode: 'selected',
      holders: [
        {
          employeeRecordId: ADA,
          userId: ADA,
          isLastingHolder: true,
          source: { kind: 'direct_assignment', configurationId: id('ec'), assignmentId: id('ed') },
        },
      ],
    },
  });
  await expect(delegator).not.toHaveAccessibleDescription(noHolder);
});

test('a rule saved elsewhere reaches an open dialog, and never a confirmation of the old effect', async ({
  page,
}) => {
  await openPage(page);
  const open = rule(page).getByRole('button', { name: 'Verantwortung ändern' });
  const dialog = page.getByRole('dialog', { name: 'Zeitfreigaben ändern' });
  const berta = dialog.getByRole('checkbox', { name: /Berta Büro/ });
  const ada = dialog.getByRole('checkbox', { name: /Ada Admin/ });
  await open.click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);

  // Untouched, the dialog follows the saved rule.
  await saveElsewhere(page, id('ea'));
  await expect(berta).toBeChecked();
  await expect(ada).not.toBeChecked();

  // With a choice and its effect on screen, the choice stays and the effect has to be seen again.
  await ada.check();
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  await answerHeldWrite(page, null);
  await expect(dialog.getByTestId('effective-access-preview')).toBeVisible();
  await saveElsewhere(page, id('eb'));
  await expect(visibleText(page, OUTDATED)).toBeVisible();
  await expect(dialog.getByTestId('effective-access-preview')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Änderung bestätigen' })).toHaveCount(0);
  await expect(ada).toBeChecked();
  await expect(berta).toBeChecked();

  // Somebody chosen who left meanwhile is no hidden part of the next preview.
  await dialog.getByRole('checkbox', { name: /Emil Einsatz/ }).check();
  await saveElsewhere(page, id('ed'), { people: WITHOUT_EMIL });
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  expect((await inputs(page)).at(-1)).toEqual({
    responsibility: 'time_approval',
    mode: 'selected',
    employeeRecordIds: [BERTA, ADA],
  });
  await answerHeldWrite(page, null);
  // The dialog stays open while an effect loads, so Escape counts only once it is there.
  await expect(dialog.getByTestId('effective-access-preview')).toBeVisible();

  // Left without a save, it starts from the rule as it is now.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(ada).not.toBeChecked();
  await expect(textInDom(page, OUTDATED)).toHaveCount(0);
});

test('a rule saved elsewhere leaves the entered substitution, and the person it no longer allows is marked', async ({
  page,
}) => {
  await openPage(page);
  await rule(page).getByRole('button', { name: 'Vertretung eintragen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Vertretung für Zeitfreigaben' });
  const delegator = dialog.getByRole('combobox', { name: 'Verantwortliche Person' });
  const substitute = dialog.getByRole('combobox', { name: 'Vertretung' });
  const note = dialog.getByRole('textbox', { name: 'Hinweis (optional)' });
  const save = dialog.getByRole('button', { name: 'Vertretung speichern' });
  await expect(delegator).toContainText('Ada Admin');
  await selectFromSearchable(page, substitute, 'Emil Einsatz');
  await typeIntoDatePicker(dialog, 'Gültig bis', datePickerDigits('2037-03-09'));
  await typeIntoDatePicker(dialog, 'Gültig ab', datePickerDigits('2037-03-05'));
  await note.fill('Urlaub');
  const entered = {
    responsibility: 'time_approval',
    delegatorEmployeeRecordId: ADA,
    substituteEmployeeRecordId: EMIL,
    validFrom: '2037-03-05',
    validUntil: '2037-03-09',
    note: 'Urlaub',
    acceptAbsentSubstitute: false,
  };

  // The server knows the newer rule first: its refusal stands at the person it is about.
  await save.click();
  expect(await inputs(page)).toEqual([entered]);
  await answerHeldWrite(page, 'responsibility_delegator_not_current_holder');
  await expect(delegator).toBeFocused();
  await expect(delegator).toHaveAccessibleDescription(noHolder);

  // The fresh rule empties nothing, and what it no longer allows is not sent again.
  await saveElsewhere(page, id('ea'));
  await expect(delegator).toContainText('Ada Admin');
  await expect(substitute).toContainText('Emil Einsatz');
  await expect(note).toHaveValue('Urlaub');
  await save.click();
  await expect(delegator).toBeFocused();
  await expect(delegator).toHaveAccessibleDescription(noHolder);
  expect(await inputs(page)).toHaveLength(1);
  await selectFromSearchable(page, delegator, 'Berta Büro');
  await expect(delegator).not.toHaveAccessibleDescription(noHolder);

  // A substitute who left meanwhile keeps the name in the field, with the reason below it.
  await show(page, { data: { people: WITHOUT_EMIL } });
  await expect(substitute).toContainText('Emil Einsatz');
  await expect(substitute).toHaveAccessibleDescription(noMember);
  await selectFromSearchable(page, substitute, 'Ada Admin');
  await expect(substitute).not.toHaveAccessibleDescription(noMember);
  await save.click();
  expect((await inputs(page)).at(-1)).toEqual({
    ...entered,
    delegatorEmployeeRecordId: BERTA,
    substituteEmployeeRecordId: ADA,
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await rule(page).getByRole('button', { name: 'Vertretung eintragen' }).click();
  await expect(delegator).toContainText('Berta Büro');
  await expect(note).toHaveValue('');
});

test('a refused save after the responsibility dialog unmounts still reaches the owner once', async ({
  page,
}) => {
  await openPage(page);
  const dialog = await openHolderChecklist(page);
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  await answerHeldWrite(page, null);
  await dialog.getByRole('button', { name: 'Änderung bestätigen' }).click();
  await expectHeldWrite(page, 'previewResponsibilityConfiguration', 'applyResponsibilityConfiguration');
  await show(page, { data: { currentUserRole: 'employee', isOwner: false } });
  await expect(dialog).toHaveCount(0);
  await expect(rule(page)).toHaveCount(0);
  await answerHeldWrite(page, 'save_failed');
  await expect(page.getByRole('alert')).toHaveText('Die Änderung konnte nicht gespeichert werden.');
});

test('a rule changed while the preview was loading cannot be confirmed from its late answer', async ({
  page,
}) => {
  await openPage(page);
  const dialog = await openHolderChecklist(page);
  const preview = dialog.getByRole('button', { name: 'Wirkung prüfen' });
  await preview.click();
  await expectHeldWrite(page, 'previewResponsibilityConfiguration');
  await saveElsewhere(page, id('ea'));
  await answerHeldWrite(page, null);
  await expect(visibleText(dialog, OUTDATED)).toBeVisible();
  await expect(preview).toBeEnabled();
  await expect(dialog.getByTestId('effective-access-preview')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Änderung bestätigen' })).toHaveCount(0);
});

test('a change during preview discards both the old effect and a late refusal', async ({ page }) => {
  await openPage(page);
  const dialog = await openHolderChecklist(page);
  const preview = dialog.getByRole('button', { name: 'Wirkung prüfen' });
  const emil = dialog.getByRole('checkbox', { name: /Emil Einsatz/ });
  await preview.click();
  await expectHeldWrite(page, 'previewResponsibilityConfiguration');
  await emil.check();
  await answerHeldWrite(page, null);
  await expect(preview).toBeEnabled();
  await expect(dialog.getByTestId('effective-access-preview')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Änderung bestätigen' })).toHaveCount(0);
  await expect(emil).toBeChecked();

  await preview.click();
  await emil.uncheck();
  await answerHeldWrite(page, 'responsibility_requires_active_holder');
  await expect(preview).toBeEnabled();
  await expect(textInDom(page, 'Mindestens eine aktive Person muss verantwortlich bleiben.')).toHaveCount(0);
});

test('an empty holder selection focuses the group and names the error until a person is chosen', async ({
  page,
}) => {
  await openPage(page);
  const dialog = await openHolderChecklist(page);
  const group = dialog.getByRole('group', { name: 'Personen auswählen' });
  await group.getByRole('checkbox', { name: /Ada Admin/ }).uncheck();
  await group.getByRole('checkbox', { name: /Berta Büro/ }).uncheck();
  await dialog.getByRole('button', { name: 'Wirkung prüfen' }).click();
  await expect(group).toBeFocused();
  await expect(group).toHaveAccessibleDescription(
    'Mindestens eine aktive Person muss verantwortlich bleiben.',
  );
  expect(await inputs(page)).toEqual([]);
  await group.getByRole('checkbox', { name: /Emil Einsatz/ }).check();
  await expect(group).toHaveAccessibleDescription('');
});

test('a phone shows the effect below a long list and a double click on preview cannot confirm it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openPage(page);
  await show(page, {
    data: {
      people: Array.from({ length: 24 }, (_, index) => ({
        employeeRecordId: index === 0 ? ADA : id(`1${String.fromCharCode(97 + (index % 6))}`) + index,
        userId: String(index),
        firstName: 'Kim',
        lastName: `Beispiel ${index + 1}`,
        email: null,
        role: 'employee' as const,
      })),
    },
  });
  const dialog = await openHolderChecklist(page);
  await tap(dialog.getByRole('button', { name: 'Wirkung prüfen' }), 1000);
  await answerHeldWrite(page, null);
  await expect(dialog.getByTestId('effective-access-preview')).toBeInViewport({ ratio: 1 });
  const confirm = dialog.getByRole('button', { name: 'Änderung bestätigen' });
  await expect(confirm).toBeInViewport({ ratio: 1 });
  // The preview resolved between clicks. The docked button is still under the pointer.
  await tap(confirm, 1185);
  expect(await inputs(page)).toHaveLength(1);
  await confirm.dispatchEvent('click', { detail: 2 });
  expect(await inputs(page)).toHaveLength(1);
  await confirm.press('Enter');
  await expectHeldWrite(page, 'previewResponsibilityConfiguration', 'applyResponsibilityConfiguration');
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, 'Zeitfreigaben wurden gespeichert.')).toBeVisible();
});

test('a dismissed change is forgotten, and focus returns to its button', async ({ page }) => {
  await openPage(page);
  const open = rule(page, 'leave_approval').getByRole('button', { name: 'Verantwortung ändern' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Urlaubsfreigaben ändern' });
  const mode = dialog.getByRole('combobox', { name: 'Verantwortliche Personen' });
  await mode.click();
  await page.getByRole('option', { name: 'Bestimmte Personen' }).click();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await expect(mode).toContainText('Standardrollen: Admin und Büro');
  expect(await inputs(page)).toEqual([]);
});

test('a substitute is entered for a holder, and an absent one only after the warning', async ({ page }) => {
  await openPage(page);
  await page.evaluate((employeeRecordId) => {
    window.uiContractSubstituteAbsences.spans = [
      { employeeRecordId, startDate: '2037-03-04', endDate: '2037-03-06' },
    ];
  }, EMIL);
  expect(await page.evaluate(() => window.uiContractSubstituteAbsences.reads)).toBe(0);
  await rule(page).getByRole('button', { name: 'Vertretung eintragen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Vertretung für Zeitfreigaben' });
  const substitute = dialog.getByRole('combobox', { name: 'Vertretung' });
  const save = dialog.getByRole('button', { name: 'Vertretung speichern' });
  await expect(dialog.getByRole('combobox', { name: 'Verantwortliche Person' })).toContainText('Ada Admin');
  await save.click();
  await expect(substitute).toBeFocused();
  await expect(substitute).toHaveAccessibleDescription(/Bitte wähle eine Vertretung aus\./);

  await dialog.getByRole('textbox', { name: 'Hinweis (optional)' }).fill('Verwerfen');
  await page.keyboard.press('Escape');
  const open = rule(page).getByRole('button', { name: 'Vertretung eintragen' });
  await expect(open).toBeFocused();
  await open.click();
  await expect(dialog.getByRole('textbox', { name: 'Hinweis (optional)' })).toHaveValue('');
  await substitute.click();
  await expect(page.getByRole('option', { name: /Ada Admin/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await selectFromSearchable(page, substitute, 'Emil Einsatz');
  await typeIntoDatePicker(dialog, 'Gültig ab', datePickerDigits('2037-03-05'));
  await save.click();
  await expect(visibleText(page, 'Das Enddatum darf nicht vor dem Startdatum liegen.')).toBeVisible();
  expect(await inputs(page)).toEqual([]);

  await typeIntoDatePicker(dialog, 'Gültig bis', datePickerDigits('2037-03-09'));
  await expect(dialog).toContainText('Die Vertretung gilt');
  await dialog.getByRole('textbox', { name: 'Hinweis (optional)' }).fill('Urlaub');
  await save.dblclick();
  await expectHeldWrite(page, 'createResponsibilityDelegation');
  const sent = {
    responsibility: 'time_approval',
    delegatorEmployeeRecordId: ADA,
    substituteEmployeeRecordId: EMIL,
    validFrom: '2037-03-05',
    validUntil: '2037-03-09',
    note: 'Urlaub',
    acceptAbsentSubstitute: false,
  };
  expect(await inputs(page)).toEqual([sent]);
  await answerHeldWrite(page, 'responsibility_delegation_overlap');
  await expect(dialog).toContainText('besteht in diesem Zeitraum bereits eine Überschneidung');
  await expect(dialog.getByRole('textbox', { name: 'Hinweis (optional)' })).toHaveValue('Urlaub');

  // Away on every day of the window: the dialog says so and names the step.
  await typeIntoDatePicker(dialog, 'Gültig bis', datePickerDigits('2037-03-06'));
  await expect(dialog.getByTestId('absent-substitute-warning')).toContainText(
    'Emil Einsatz ist im ganzen Zeitraum abwesend',
  );
  await dialog.getByRole('button', { name: 'Trotzdem speichern' }).click();
  expect((await inputs(page)).at(-1)).toEqual({
    ...sent,
    validUntil: '2037-03-06',
    acceptAbsentSubstitute: true,
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, 'Die Vertretung wurde eingetragen.')).toBeVisible();
});

test('a server warning about an absent substitute requires a separate click', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openPage(page);
  await page.evaluate(() => {
    window.uiContractSubstituteAbsences.spans = null;
  });
  await rule(page).getByRole('button', { name: 'Vertretung eintragen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Vertretung für Zeitfreigaben' });
  await selectFromSearchable(page, dialog.getByRole('combobox', { name: 'Vertretung' }), 'Berta Büro');
  await tap(dialog.getByRole('button', { name: 'Vertretung speichern' }), 1000);
  await expectHeldWrite(page, 'createResponsibilityDelegation');
  await answerHeldWrite(page, 'responsibility_substitute_absent');
  await expect(dialog.getByTestId('absent-substitute-warning')).toContainText('Berta Büro');
  const confirm = dialog.getByRole('button', { name: 'Trotzdem speichern' });
  await tap(confirm, 1160);
  expect(await inputs(page)).toMatchObject([{ acceptAbsentSubstitute: false }]);
  await confirm.dispatchEvent('click', { detail: 2 });
  expect(await inputs(page)).toMatchObject([{ acceptAbsentSubstitute: false }]);
  await tap(confirm, 2000);
  expect((await inputs(page)).at(-1)).toMatchObject({
    substituteEmployeeRecordId: BERTA,
    acceptAbsentSubstitute: true,
  });
});

test('a template needs its name and first point, and the next one starts with its kind', async ({ page }) => {
  await openPage(page);
  const open = page.getByRole('button', { name: 'Vorlage', exact: true });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Onboardingvorlage veröffentlichen' });
  const name = dialog.getByRole('textbox', { name: 'Name' });
  const item = dialog.getByRole('textbox', { name: 'Erster Punkt' });
  const publish = dialog.getByRole('button', { name: 'Veröffentlichen' });
  await expect(dialog.getByRole('checkbox', { name: 'Erforderlich' })).toBeChecked();
  await publish.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(/Bitte gib einen Namen an\./);
  await expect(item).toHaveAccessibleDescription(/Bitte gib den ersten Punkt an\./);
  expect(await inputs(page)).toEqual([]);

  await name.fill('Neu im Kundendienst');
  await expect(name).not.toHaveAccessibleDescription(/Bitte gib einen Namen an\./);
  await selectFromSearchable(page, dialog.getByRole('combobox', { name: 'Art des ersten Punkts' }), 'Team');
  await dialog.getByRole('checkbox', { name: 'Blockiert die Zugangsaktivierung' }).check();
  await item.fill('Team zuordnen');
  await item.press('Enter');
  await expectHeldWrite(page, 'publishPersonnelOnboardingTemplate');
  expect(await inputs(page)).toEqual([
    {
      templateId: null,
      expectedVersion: 0,
      name: 'Neu im Kundendienst',
      description: null,
      items: [
        {
          requirementType: 'team',
          title: 'Team zuordnen',
          description: null,
          isRequired: true,
          blocksAccess: true,
          dueOffsetDays: null,
        },
      ],
      operationId: expect.any(String),
    },
  ]);
  await answerHeldWrite(page, 'save_failed');
  await expect(dialog).toContainText('Die Vorlage konnte nicht veröffentlicht werden.');
  await expect(name).toHaveValue('Neu im Kundendienst');
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  await expect(name).toHaveValue('Neu im Kundendienst');
  await expect(item).toHaveValue('Team zuordnen');
  await expect(dialog).not.toContainText('Die Vorlage konnte nicht veröffentlicht werden.');
  await publish.dblclick();
  await expectHeldWrite(page, 'publishPersonnelOnboardingTemplate', 'publishPersonnelOnboardingTemplate');
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, 'Onboardingvorlage wurde veröffentlicht.')).toBeVisible();

  await open.click();
  await expect(name).toHaveValue('');
  await expect(item).toHaveValue('');
  await expect(dialog.getByRole('combobox', { name: 'Art des ersten Punkts' })).toContainText('Team');
  await expect(dialog.getByRole('checkbox', { name: 'Blockiert die Zugangsaktivierung' })).toBeChecked();
});

test('a planned substitution is removed, a running one ends today, a past one stays as history', async ({
  page,
}) => {
  await openPage(page);
  await show(page, {
    data: {
      delegations: [
        delegation({ id: id('d1') }),
        delegation({ id: id('d2'), validFrom: '2037-04-01', validUntil: '2037-04-03' }),
        delegation({ id: id('d3'), validFrom: '2037-01-01', validUntil: '2037-01-03' }),
        delegation({
          id: id('d4'),
          validFrom: '2037-04-05',
          validUntil: '2037-04-06',
          revokedFrom: '2037-04-05',
          revokedOn: '2037-03-01',
        }),
      ],
    },
  });
  const rows = rule(page).getByRole('listitem').filter({ hasText: 'Für Ada Admin' });
  // Newest window first.
  await expect(rows).toHaveText([/Entfernt/, /Geplant/, /Zeitlich begrenzt/, /Beendet/]);
  await expect(rows.getByRole('button')).toHaveCount(2);
  const end = rows.getByRole('button', { name: 'Heute beenden' });
  const remove = rows.getByRole('button', { name: 'Entfernen' });
  await end.click();
  await expectHeldWrite(page, 'endResponsibilityDelegation');
  await expect(rows).toHaveText([/Entfernt/, /Geplant/, /Wird beendet…/, /Beendet/]);
  await expect(remove).toBeDisabled();
  await answerHeldWrite(page, 'save_failed');
  await expect(visibleText(page, 'Die Änderung konnte nicht gespeichert werden.')).toBeVisible();
  await remove.click();
  await expect(rows).toHaveText([/Entfernt/, /Wird entfernt…/, /Zeitlich begrenzt/, /Beendet/]);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Die Vertretung wurde entfernt.')).toBeVisible();
  expect(await inputs(page)).toEqual([{ delegationId: id('d1') }, { delegationId: id('d2') }]);
});

test('Büro reads every rule and is offered no change', async ({ page }) => {
  await openPage(page);
  await show(page, {
    data: {
      currentUserRole: 'buero',
      currentUserId: BERTA,
      currentEmployeeRecordId: BERTA,
      isOwner: false,
      delegations: [delegation({})],
    },
  });
  const main = page.getByRole('main');
  await expect(main).toContainText('Ein Admin richtet die erste für neue Mitarbeiter ein.');
  for (const name of ['Vorlage', 'Verantwortung ändern', 'Vertretung eintragen', 'Heute beenden'])
    await expect(main.getByRole('button', { name, exact: true })).toHaveCount(0);
  for (const responsibility of [
    'time_approval',
    'leave_approval',
    'work_artifact_approval',
    'work_handover_review',
  ])
    await expect(rule(page, responsibility)).toContainText(
      'Du kannst die Regel einsehen. Nur der Admin kann sie ändern.',
    );
  await expect(rule(page)).toContainText('Emil Einsatz');
  await expect(rule(page, 'leave_approval')).toContainText('Keine Vertretung eingetragen.');
  await expect(rule(page, 'leave_approval')).toContainText('Vertretungen trägt der Admin ein.');
  await expect(main).toContainText('Meine Verantwortlichkeiten und Vertretungen');
});

test('an employee sees only what concerns them', async ({ page }) => {
  await openPage(page);
  const own = {
    currentUserRole: 'employee',
    currentUserId: EMIL,
    currentEmployeeRecordId: EMIL,
    isOwner: false,
  } as const;
  await show(page, { data: own });
  const main = page.getByRole('main');
  await expect(main).toContainText('Keine Verantwortlichkeit und keine Vertretung.');
  await expect(main).not.toContainText('Ada Admin');
  await expect(main).not.toContainText('Onboardingvorlagen');
  await expect(rule(page)).toHaveCount(0);
  const areas = page.getByRole('navigation', { name: 'Einstellungsbereiche' });
  await expect(areas.getByRole('link', { name: 'Mitarbeiter' })).toBeVisible();
  await expect(areas.getByRole('link', { name: 'Rechnungen' })).toHaveCount(0);

  await show(page, { data: { ...own, delegations: [delegation({})] } });
  await expect(main).toContainText('Vertretung für Ada Admin');
  await expect(main).toContainText('01.03.2037');
  await expect(main).not.toContainText('Berta Büro');
  await expect(main).not.toContainText('Beendet');
  await expect(main.getByRole('button', { name: /Vertretung|Verantwortung/ })).toHaveCount(0);

  // The dates stay the agreed ones, so an early end has to be said.
  await show(page, {
    data: { ...own, delegations: [delegation({ revokedFrom: '2037-03-01', revokedOn: '2037-03-01' })] },
  });
  await expect(main.getByText(/^Vertretung für Ada Admin vom .* · Beendet$/)).toBeVisible();
});

test('failed templates leave the responsibilities usable, and every table of the page refreshes it', async ({
  page,
}) => {
  await openPage(page);
  const create = page.getByRole('button', { name: 'Vorlage', exact: true });
  await expect(create).toHaveCount(1);
  await show(page, { templates: null, anew: true });
  await expect(visibleText(page, 'Die Onboardingvorlagen konnten nicht geladen werden')).toBeVisible();
  await expect(create).toHaveCount(0);
  await expect(rule(page).getByRole('button', { name: 'Verantwortung ändern' })).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractPersonnelTables)).toEqual([
    'employee_records',
    'organization_members',
    'organization_responsibility_assignments',
    'organization_responsibility_configurations',
    'organization_responsibility_delegations',
    'personnel_onboarding_templates',
  ]);
});

test('a failed refresh keeps the templates that were read, marked as old, until the next read', async ({
  page,
}) => {
  await openPage(page);
  const template = (name: string) => ({
    id: id('f1'),
    currentVersionId: id('f2'),
    name,
    description: null,
    state: 'published' as const,
    currentVersionNumber: 2,
    version: 2,
  });
  await show(page, { templates: [template('Monteur')] });
  const main = page.getByRole('main');
  const row = main.getByRole('listitem').filter({ hasText: 'Version 2' });
  await expect(row).toContainText('Monteur');
  await show(page, { templates: null });
  await expect(visibleText(page, STALE)).toBeVisible();
  await expect(row).toContainText('Monteur');
  await expect(rule(page).getByRole('button', { name: 'Verantwortung ändern' })).toBeEnabled();
  await show(page, { templates: [template('Monteurin')] });
  await expect(row).toContainText('Monteurin');
  await expect(main.locator('[data-stale]')).toHaveCount(0);
});

async function submitDialog(dialog: Locator) {
  await dialog.locator('form').evaluate((form) => {
    if (!(form instanceof HTMLFormElement)) throw new Error('Missing dialog form');
    form.requestSubmit();
  });
}

test('a stale read blocks an open confirmation and needs another preview after recovery', async ({
  page,
}) => {
  await openPage(page);
  const dialog = await openHolderChecklist(page);
  await dialog.getByRole('checkbox', { name: /Emil Einsatz/ }).check();
  const preview = dialog.getByRole('button', { name: 'Wirkung prüfen' });
  await preview.click();
  await answerHeldWrite(page, null);
  const confirm = dialog.getByRole('button', { name: 'Änderung bestätigen' });
  await expect(confirm).toBeVisible();
  await show(page, { data: null });
  await expect(confirm).toHaveCount(0);
  await expect(dialog).not.toContainText(OUTDATED);
  await expect(preview).toBeDisabled();
  await submitDialog(dialog);
  expect(await inputs(page)).toHaveLength(1);
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await show(page, { data: {} });
  await expect(dialog.getByRole('checkbox', { name: /Emil Einsatz/ })).toBeChecked();
  await expect(confirm).toHaveCount(0);
  await expect(preview).toBeEnabled();
});

test('a stale read blocks a substitution in its dialog without losing the choice or note', async ({
  page,
}) => {
  await openPage(page);
  await rule(page).getByRole('button', { name: 'Vertretung eintragen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Vertretung für Zeitfreigaben' });
  const substitute = dialog.getByRole('combobox', { name: 'Vertretung' });
  const note = dialog.getByRole('textbox', { name: 'Hinweis (optional)' });
  const save = dialog.getByRole('button', { name: 'Vertretung speichern' });
  await selectFromSearchable(page, substitute, 'Emil Einsatz');
  await note.fill('Urlaub');
  await show(page, { data: null });
  await expect(save).toBeDisabled();
  await submitDialog(dialog);
  expect(await inputs(page)).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await show(page, { data: {} });
  await expect(substitute).toContainText('Emil Einsatz');
  await expect(note).toHaveValue('Urlaub');
  await expect(save).toBeEnabled();
});

test('two substitutions with the same name and dates still have two lines after one name changes', async ({
  page,
}) => {
  await openPage(page);
  const other = id('b4');
  const people = [...WITHOUT_EMIL, person(other, 'Leo', 'Bach', 'employee')];
  await show(page, {
    data: {
      people: [...people, person(EMIL, 'Leo', 'Bach', 'employee')],
      delegations: [delegation({}), delegation({ id: id('d2'), substituteEmployeeRecordId: other })],
    },
  });
  const rows = page.getByRole('main').getByText(/^Vertreten durch Leo/);
  await expect(rows).toHaveCount(2);
  await show(page, { data: { people: [...people, person(EMIL, 'Leo', 'Koch', 'employee')] } });
  await expect(rows).toHaveText([/Leo Koch/, /Leo Bach/]);
});

test('failed responsibilities leave the templates usable, and a failed refresh keeps an open change', async ({
  page,
}) => {
  await openPage(page);
  await rule(page).getByRole('button', { name: 'Verantwortung ändern' }).click();
  const dialog = page.getByRole('dialog', { name: 'Zeitfreigaben ändern' });
  await dialog.getByRole('combobox', { name: 'Verantwortliche Personen' }).click();
  await page.getByRole('option', { name: 'Bestimmte Personen' }).click();
  await dialog.getByRole('checkbox', { name: /Emil Einsatz/ }).check();
  await show(page, { data: null });
  await expect(visibleText(page, STALE)).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: /Emil Einsatz/ })).toBeChecked();
  await show(page, { data: {} });
  await expect(page.getByRole('main').locator('[data-stale]')).toHaveCount(0);
  await expect(dialog.getByRole('checkbox', { name: /Emil Einsatz/ })).toBeChecked();

  await show(page, { data: null, anew: true });
  await expect(visibleText(page, 'Die Verantwortlichkeiten konnten nicht geladen werden')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Noch keine Vorlage eingerichtet.');
  await expect(page.getByRole('button', { name: 'Vorlage', exact: true })).toBeEnabled();
  await expect(rule(page)).toHaveCount(0);
});

for (const width of [375, 1280])
  test(`the page has one filled button at ${width} px, and a phone lists the people before a rule's steps`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openPage(page);
    const main = page.getByRole('main');
    await expect(main.locator('button.bg-primary:visible')).toHaveText(['Vorlage']);
    const top = async (locator: Locator) => (await locator.boundingBox())?.y ?? 0;
    const step = await top(rule(page).getByRole('button', { name: 'Verantwortung ändern' }));
    const people = await top(rule(page).getByText('Berta Büro', { exact: true }));
    expect(step > people).toBe(width === 375);
    await show(page, { data: { currentUserRole: 'buero', isOwner: false } });
    await expect(main.locator('button.bg-primary:visible')).toHaveCount(0);
  });
