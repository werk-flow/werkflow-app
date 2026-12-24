import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A new team and a confirmed qualification show in the first frame while the
// write is open, marked unconfirmed (lib/ui/unconfirmed.ts). A refused team
// leaves with the reason at the form; an accepted confirmation stays and
// loses the marker once the refreshed workspace arrives.
test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'team-qualifications');
});

test('a refused team leaves the list and shows the reason at the form', async ({ page }) => {
  const teams = page.getByRole('region', { name: 'Teams', exact: true });
  const create = teams.getByRole('button', { name: 'Team anlegen', exact: true });
  await teams.getByRole('textbox', { name: 'Name', exact: true }).fill('Kundendienst Nord');
  await create.click();
  const savingTeam = teams
    .getByRole('status', { name: 'Team wird gespeichert', exact: true })
    .filter({ hasText: 'Kundendienst Nord' });
  await expect(savingTeam).toBeVisible();
  await expect(savingTeam).toHaveAttribute('data-unconfirmed', '');
  await expect(savingTeam).toHaveAttribute('aria-busy', 'true');
  await expect(create).toBeDisabled();
  await expectHeldWrite(page, 'create-team');
  await expect(teams.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, 'duplicate_name');
  await expect(savingTeam).toHaveCount(0);
  await expect(teams.getByRole('alert')).toHaveText('Ein aktives Team mit diesem Namen besteht bereits.');
  await expect(teams.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Kundendienst Nord');
  await expect(create).toBeEnabled();
});

test('renaming a team starts in its name and returns to its button', async ({ page }) => {
  const teams = page.getByRole('region', { name: 'Teams', exact: true });
  await teams.getByRole('textbox', { name: 'Name', exact: true }).fill('Kundendienst');
  await teams.getByRole('textbox', { name: 'Name', exact: true }).press('Enter');
  await expectHeldWrite(page, 'create-team');
  await answerHeldWrite(page, null);
  const team = teams.getByTestId('team-card');
  await team.getByRole('button', { name: 'Umbenennen', exact: true }).click();
  const name = team.getByRole('textbox', { name: 'Neuer Name für Kundendienst', exact: true });
  await expect(name).toBeFocused();
  await name.fill(' ');
  await name.press('Enter');
  await expect(name).toHaveAccessibleDescription('Bitte gib einen Teamnamen an.');
  // The error leaves with its cause, before the next save.
  await name.fill('Notdienst');
  await expect(name).toHaveAccessibleDescription('');
  await team.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(team).toContainText('Kundendienst');
  await expect(team.getByRole('button', { name: 'Umbenennen', exact: true })).toBeFocused();
});

test('a refused blank name leaves the focus to the team that is renamed next', async ({ page }) => {
  await page.evaluate(() => {
    const at = '2026-10-01T08:00:00.000Z';
    window.uiContractQualifications.teams = ['Kundendienst', 'Lager'].map((name) => ({
      id: name,
      organizationId: 'contract-organization',
      name,
      description: null,
      dissolvedAt: null,
      createdAt: at,
      updatedAt: at,
    }));
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  const team = (name: string) => page.getByTestId('team-card').filter({ hasText: name });
  await team('Lager').getByRole('button', { name: 'Umbenennen', exact: true }).click();
  const blank = page.getByRole('textbox', { name: 'Neuer Name für Lager', exact: true });
  await blank.fill(' ');
  await blank.press('Enter');
  await expect(blank).toHaveAccessibleDescription('Bitte gib einen Teamnamen an.');
  await team('Kundendienst').getByRole('button', { name: 'Umbenennen', exact: true }).click();
  await expect(blank).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Neuer Name für Kundendienst', exact: true })).toBeFocused();
});

test('a key in the opened entry changes its own date, not the one drafted before', async ({ page }) => {
  const qualifications = page.getByRole('region', { name: 'Qualifikationen', exact: true });
  const validFrom = qualifications.getByRole('group', { name: 'Qualifikation gültig ab', exact: true });
  await validFrom.focus();
  await page.keyboard.type('15112025');
  await expect(validFrom).toContainText('15.11.2025');
  await qualifications.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expect(validFrom).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(validFrom).toContainText('02.01.2026');
  await qualifications.getByRole('button', { name: 'Änderungen speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-employee-capability');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    validFrom: '2026-01-02',
  });
});

test('the error of the warning days stays until the number is valid', async ({ page }) => {
  const terms = page.getByRole('form', { name: 'Organisationsvokabular', exact: true });
  await terms.getByRole('combobox', { name: 'Art', exact: true }).click();
  await page.getByRole('option', { name: 'Zertifizierung', exact: true }).click();
  await terms.getByRole('textbox', { name: 'Name', exact: true }).fill('Kälteschein');
  const days = terms.locator('#capability-warning-days');
  await days.fill('367');
  await days.press('Enter');
  const reason = 'Bitte gib eine ganze Zahl zwischen 0 und 365 Tagen ein.';
  await expect(days).toHaveAccessibleDescription(reason);
  await days.fill('366');
  await expect(days).toHaveAccessibleDescription(reason);
  await days.fill('365');
  await expect(days).toHaveAccessibleDescription('');
});

test('editing an entry moves the focus into the form and back to the entry', async ({ page }) => {
  const qualifications = page.getByRole('region', { name: 'Qualifikationen', exact: true });
  const record = qualifications.getByTestId('employee-capability-row');
  const edit = record.getByRole('button', { name: 'Bearbeiten', exact: true });
  await edit.click();
  const validFrom = qualifications.getByRole('group', { name: 'Qualifikation gültig ab', exact: true });
  await expect(validFrom).toBeFocused();
  await expect(validFrom).toContainText('01.01.2026');
  const form = qualifications.getByRole('form', { name: 'Eintrag zuordnen', exact: true });
  await expect(form.getByRole('combobox', { name: 'Mitarbeiter für Qualifikation' })).toBeDisabled();
  await expect(form.getByRole('combobox', { name: 'Qualifikation auswählen' })).toBeDisabled();
  await form.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(edit).toBeFocused();
});

test('a renewed entry takes the focus once the refreshed list confirms it', async ({ page }) => {
  const qualifications = page.getByRole('region', { name: 'Qualifikationen', exact: true });
  const record = qualifications.getByTestId('employee-capability-row');
  await record.getByRole('button', { name: 'Erneuern', exact: true }).click();
  await expect(
    qualifications.getByRole('group', { name: 'Qualifikation gültig ab', exact: true }),
  ).toBeFocused();
  await qualifications.getByRole('textbox', { name: 'Ausstellende Stelle', exact: true }).fill('Prüfstelle');
  await qualifications.getByRole('button', { name: 'Erneuerung speichern', exact: true }).click();
  await expectHeldWrite(page, 'add-employee-capability');
  await answerHeldWrite(page, null);
  await expect(record).toHaveCount(1);
  await expect(record.getByRole('button', { name: 'Bearbeiten', exact: true })).toBeFocused();
});

test('while an entry saves, the other form of the tab waits without a spinner and sends nothing', async ({
  page,
}) => {
  const qualifications = page.getByRole('region', { name: 'Qualifikationen', exact: true });
  await qualifications.getByRole('button', { name: 'Erneuern', exact: true }).click();
  await qualifications.getByRole('button', { name: 'Erneuerung speichern', exact: true }).click();
  await expectHeldWrite(page, 'add-employee-capability');
  const entry = qualifications.getByRole('form', { name: 'Eintrag zuordnen', exact: true });
  const saving = entry.getByRole('button', { name: 'Erneuerung speichern', exact: true });
  await expect(saving).toHaveAttribute('aria-busy', 'true');
  const terms = qualifications.getByRole('form', { name: 'Organisationsvokabular', exact: true });
  const create = terms.getByRole('button', { name: 'Anlegen', exact: true });
  await expect(create).toBeDisabled();
  await expect(create).not.toHaveAttribute('aria-busy');
  await expect(create.locator('[data-slot="spinner"]')).toHaveCount(0);
  const name = terms.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Schweißen');
  await name.press('Enter');
  await expectHeldWrite(page, 'add-employee-capability');
  await answerHeldWrite(page, null);
  await expect(create).toBeEnabled();
  await expect(name).toHaveValue('Schweißen');
});

test('an entry of an archived term keeps its name in the form', async ({ page }) => {
  await page.evaluate(() => {
    const [term] = window.uiContractQualifications.capabilities;
    if (term) term.retiredAt = '2026-09-01T08:00:00.000Z';
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  const qualifications = page.getByRole('region', { name: 'Qualifikationen', exact: true });
  await expect(qualifications.getByTestId('capability-definition-row')).toHaveCount(0);
  await qualifications.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expect(qualifications.getByRole('combobox', { name: 'Qualifikation auswählen' })).toContainText(
    'Gasschein',
  );
});

test('a confirmed qualification shows at once and stays after the accepted write', async ({ page }) => {
  const record = page
    .getByRole('region', { name: 'Qualifikationen', exact: true })
    .getByTestId('employee-capability-row');
  await expect(record).toContainText('nicht bestätigt');
  await record.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expect(record).toContainText('intern bestätigt');
  await expect(record.getByRole('status', { name: 'Wird gespeichert', exact: true })).toBeVisible();
  await expect(record.locator('[data-unconfirmed]')).toHaveCount(1);
  await expect(record.getByRole('button', { name: 'Bestätigung aufheben', exact: true })).toBeDisabled();
  await expectHeldWrite(page, 'update-employee-capability');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('Die Bestätigung wurde geändert.');
  await expect(record.getByRole('status', { name: 'Wird gespeichert', exact: true })).toHaveCount(0);
  await expect(record.locator('[data-unconfirmed]')).toHaveCount(0);
  await expect(record).toContainText('intern bestätigt');
  await expect(record.getByRole('button', { name: 'Bestätigung aufheben', exact: true })).toBeEnabled();
});
