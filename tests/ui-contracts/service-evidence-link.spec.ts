import { expect, test, type Locator, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// Linking a service-case evidence version lists the chosen version in the
// first frame while the dialog stays pending. A refusal removes the version
// and shows the reason in the dialog with the choice kept; an acceptance
// closes the dialog, confirms with a banner and keeps the version after the
// live read.
async function submitReportLink(page: Page): Promise<void> {
  await openContractFixture(page, 'service-evidence-link');
  const section = page.getByTestId('service-case-evidence');
  await section.getByRole('button', { name: 'Verknüpfen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Arbeitsnachweis verknüpfen', exact: true });
  await dialog.getByRole('combobox', { name: 'Nachweisversion' }).click();
  await page.getByRole('option', { name: /^Arbeitsbericht Kesseltausch/ }).click();
  await dialog.getByRole('button', { name: 'Verknüpfen', exact: true }).click();
}

test('a refused evidence link removes the version and shows the reason in the dialog', async ({ page }) => {
  await submitReportLink(page);
  const dialog = page.getByRole('dialog', { name: 'Arbeitsnachweis verknüpfen', exact: true });
  const rows = page.getByTestId('service-case-evidence-row');
  await expect(dialog.getByRole('button', { name: 'Verknüpfen', exact: true })).toBeDisabled();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Arbeitsbericht Kesseltausch');
  await expect(rows.getByRole('status', { name: 'Wird verknüpft', includeHidden: true })).toHaveCount(1);
  await expectHeldWrite(page, 'link-service-case-evidence');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, 'service_case_stale_version');
  await expect(rows).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Der Servicefall wurde inzwischen geändert. Prüfe den aktuellen Stand und versuche es erneut.',
  );
  await expect(dialog.getByRole('combobox', { name: 'Nachweisversion' })).toContainText(
    'Arbeitsbericht Kesseltausch',
  );
  await expect(dialog.getByRole('button', { name: 'Verknüpfen', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractServiceEvidence.evidence)).toEqual([]);
});

const EQUIPMENT_STALE = 'Die Anlage wurde inzwischen geändert. Bitte lade die Seite neu.';

async function openEquipmentAction(page: Page, action: string): Promise<void> {
  await page.getByRole('button', { name: action, exact: true }).click();
}

/** Opens the Auftrag picker for the first time, answers its search and chooses AUF-1. */
async function chooseFirstJob(page: Page, job: Locator): Promise<void> {
  await job.click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [
      { value: 'job-boiler', label: 'AUF-1 · Kessel tauschen' },
      { value: 'job-pump', label: 'AUF-2 · Pumpe prüfen' },
    ]),
  );
  await page.getByRole('option', { name: /^AUF-1/ }).click();
}

test('an Anlage is archived only with a reason, and a refusal keeps the reason until the next opening', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await openEquipmentAction(page, 'Archivieren');
  const dialog = page.getByRole('dialog', { name: 'Anlage archivieren?', exact: true });
  const reason = dialog.getByRole('textbox', { name: 'Begründung' });
  const submit = dialog.getByRole('button', { name: 'Archivieren', exact: true });
  await expect(reason).toBeFocused();
  await submit.click();
  await expect(reason).toBeFocused();
  await expect(reason).toHaveAccessibleDescription('Bitte gib eine Begründung mit mindestens 3 Zeichen an.');
  await reason.fill('Kessel ist ausgebaut');
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await submit.click();
  await expectHeldWrite(page, 'archive');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    equipmentId: 'contract-equipment',
    expectedVersion: 3,
    archived: true,
    reason: 'Kessel ist ausgebaut',
  });
  await expect(submit).toBeDisabled();
  await expect(reason).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await answerHeldWrite(page, 'installed_equipment_stale_version');
  await expect(dialog.getByRole('alert')).toHaveText(EQUIPMENT_STALE);
  await expect(reason).toHaveValue('Kessel ist ausgebaut');

  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Archivieren', exact: true })).toBeFocused();
  await openEquipmentAction(page, 'Abschlussaktion korrigieren');
  const correction = page.getByRole('dialog', { name: 'Abschlussaktion korrigieren?', exact: true });
  await expect(correction.getByRole('textbox', { name: 'Korrekturgrund' })).toHaveValue('');
  await page.keyboard.press('Escape');
  await openEquipmentAction(page, 'Archivieren');
  await expect(reason).toHaveValue('');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('a refused job stands at its field until another is chosen, and a stale Anlage warns through the choice', async ({
  page,
}) => {
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await openEquipmentAction(page, 'Verknüpfen');
  const dialog = page.getByRole('dialog', { name: 'Arbeit verknüpfen', exact: true });
  const job = dialog.getByRole('combobox', { name: 'Auftrag' });
  const submit = dialog.getByRole('button', { name: 'Verknüpfen', exact: true });
  await submit.click();
  await expect(job).toHaveAccessibleDescription('Bitte wähle einen Auftrag.');
  await chooseFirstJob(page, job);
  await submit.click();
  await expectHeldWrite(page, 'work-link');
  await expect(job).toBeFocused();
  await answerHeldWrite(page, 'installed_equipment_job_target_invalid');
  await expect(job).toHaveAccessibleDescription('Der Auftrag gehört nicht zu diesem Kunden und Einsatzort.');
  await job.click();
  await page.getByRole('option', { name: /^AUF-2/ }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await submit.click();
  await expectHeldWrite(page, 'work-link', 'work-link');
  await answerHeldWrite(page, 'installed_equipment_stale_version');
  await expect(dialog.getByRole('alert')).toHaveText(EQUIPMENT_STALE);
  await job.click();
  await page.getByRole('option', { name: /^AUF-1/ }).click();
  await expect(dialog.getByRole('alert')).toHaveText(EQUIPMENT_STALE);
});

test('a refused Arbeitsnachweis stands at its own field, and the Auftrag itself is refused at the Auftrag', async ({
  page,
}) => {
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await openEquipmentAction(page, 'Herkunftsnachweis verknüpfen');
  const dialog = page.getByRole('dialog', { name: 'Herkunftsnachweis verknüpfen', exact: true });
  const job = dialog.getByRole('combobox', { name: 'Auftrag' });
  const exact = dialog.getByRole('combobox', { name: 'Genauer Stand' });
  const submit = dialog.getByRole('button', { name: 'Verknüpfen', exact: true });
  const refusal = 'Der gewählte Herkunftsnachweis gehört nicht zu dieser Anlage.';
  await chooseFirstJob(page, job);
  await exact.click();
  await page.getByRole('option', { name: /^Arbeitsbericht Kesseltausch/ }).click();
  await dialog.getByRole('textbox', { name: 'Bedeutung des Nachweises' }).fill('Installation laut Bericht');
  await submit.click();
  await expectHeldWrite(page, 'source');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    targetType: 'artifact_revision',
    targetId: 'contract-report',
  });
  await answerHeldWrite(page, 'installed_equipment_source_target_invalid');
  await expect(exact).toHaveAccessibleDescription(refusal);
  await expect(job).not.toHaveAttribute('aria-invalid', 'true');

  await exact.click();
  await page.getByRole('option', { name: 'Der Auftrag selbst', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await submit.click();
  await expectHeldWrite(page, 'source', 'source');
  await answerHeldWrite(page, 'installed_equipment_source_target_invalid');
  await expect(job).toHaveAccessibleDescription(refusal);
  await expect(exact).not.toHaveAttribute('aria-invalid', 'true');
});

test('a document source is linked in its exact version with its meaning', async ({ page }) => {
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await openEquipmentAction(page, 'Herkunftsnachweis verknüpfen');
  const dialog = page.getByRole('dialog', { name: 'Herkunftsnachweis verknüpfen', exact: true });
  await dialog.getByRole('combobox', { name: 'Art' }).click();
  await page.getByRole('option', { name: 'Dokument der Anlage', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Dokument', exact: true }).click();
  await page.getByRole('option', { name: /^Übergabeprotokoll/ }).click();
  await dialog.getByRole('textbox', { name: 'Bedeutung des Nachweises' }).fill('Installation laut Protokoll');
  await dialog.getByRole('button', { name: 'Verknüpfen', exact: true }).click();
  await expectHeldWrite(page, 'source');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    expectedVersion: 3,
    targetType: 'document',
    targetId: 'contract-protocol',
    documentVersionNumber: 1,
    reason: 'Installation laut Protokoll',
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});

test('a stale case still warns when the revision changes during the write', async ({ page }) => {
  await submitReportLink(page);
  await expectHeldWrite(page, 'link-service-case-evidence');
  const dialog = page.getByRole('dialog', { name: 'Arbeitsnachweis verknüpfen', exact: true });
  const picker = dialog.getByRole('combobox', { name: 'Nachweisversion' });
  await picker.click();
  await page.getByRole('option', { name: /^Aufmaß Heizraum/ }).click();
  await answerHeldWrite(page, 'service_case_stale_version');
  await expect(picker).toContainText('Aufmaß Heizraum');
  await expect(dialog.getByRole('alert')).toContainText('Der Servicefall wurde inzwischen geändert.');
  await dialog.getByRole('button', { name: 'Verknüpfen', exact: true }).click();
  await expectHeldWrite(page, 'link-service-case-evidence', 'link-service-case-evidence');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await answerHeldWrite(page, 'unexpected_error');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Escape');
  await page
    .getByTestId('service-case-evidence')
    .getByRole('button', { name: 'Verknüpfen', exact: true })
    .click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('the evidence picker keeps focus through validation and a refusal, then Escape returns to the opener', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'service-evidence-link', { stylesheet: true });
  const opener = page
    .getByTestId('service-case-evidence')
    .getByRole('button', { name: 'Verknüpfen', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Arbeitsnachweis verknüpfen', exact: true });
  const picker = dialog.getByRole('combobox', { name: 'Nachweisversion' });
  const submit = dialog.getByRole('button', { name: 'Verknüpfen', exact: true });
  await submit.click();
  await expect(picker).toBeFocused();
  await expect(picker).toHaveAccessibleDescription('Bitte wähle einen Arbeitsnachweis.');
  await picker.click();
  await page.getByRole('option', { name: /^Arbeitsbericht Kesseltausch/ }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await submit.click();
  await expectHeldWrite(page, 'link-service-case-evidence');
  await expect(picker).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await answerHeldWrite(page, 'service_case_evidence_mismatch');
  await expect(dialog.getByRole('alert')).toContainText('Arbeitsbericht Kesseltausch');
  await expect(picker).toBeFocused();
  await picker.click();
  await page.getByRole('option', { name: /^Aufmaß Heizraum/ }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('an accepted evidence link closes the dialog and keeps the version after the live read', async ({
  page,
}) => {
  await submitReportLink(page);
  const rows = page.getByTestId('service-case-evidence-row');
  await expect(rows.getByRole('status', { name: 'Wird verknüpft', includeHidden: true })).toHaveCount(1);
  await expectHeldWrite(page, 'link-service-case-evidence');

  await answerHeldWrite(page, null);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: 'Arbeitsnachweis wurde verknüpft.' })).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Arbeitsbericht Kesseltausch');
  await expect(rows.getByRole('status', { name: 'Wird verknüpft' })).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractServiceEvidence.reads)).toBe(1);
});
