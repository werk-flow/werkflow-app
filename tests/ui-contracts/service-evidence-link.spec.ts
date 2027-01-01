import { expect, test, type Locator, type Page } from '@playwright/test';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { visibleText } from '../golden/support/steps/shared';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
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
  if (action === 'Archivieren' || action === 'Abschlussaktion korrigieren') {
    await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    return;
  }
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

test('the Anlage offers a direct call and directions on the phone and in the desktop facts', async ({
  page,
}) => {
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(page.getByRole('link', { name: 'Anlagen & Geräte' })).toHaveAttribute(
      'href',
      '/service/anlagen',
    );
    await expect(visibleText(page, 'Ansprechpartner: Kim Beispiel')).toBeVisible();
    await expect(page.getByRole('link', { name: width === 375 ? 'Anrufen' : '030 5550100' })).toHaveAttribute(
      'href',
      'tel:0305550100',
    );
    await expect(
      page.getByRole('link', { name: width === 375 ? 'Route' : 'Lindenweg 4, 34260 Kaufungen' }),
    ).toHaveAttribute('href', 'geo:0,0?q=Lindenweg%204%2C%2034260%20Kaufungen');
  }
});

test('a live Anlage read finishing during an edit cannot advance the submitted version', async ({ page }) => {
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await page.evaluate(() => {
    window.holdEquipmentRead = true;
    window.calendarContract.emit('client_sites');
  });
  await expect.poll(() => page.evaluate(() => Boolean(window.releaseEquipmentRead))).toBe(true);
  await openEquipmentAction(page, 'Bearbeiten');
  const dialog = page.getByRole('dialog', { name: 'Anlagendaten bearbeiten' });
  const name = dialog.getByRole('textbox', { name: 'Bezeichnung' });
  await name.fill('Kessel im Keller');
  await dialog.getByRole('textbox', { name: 'Grund der Änderung' }).fill('Standort ergänzt');
  // A focused field with typed text holds event results until focus moves.
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.focus();
  await page.evaluate(() => {
    window.uiContractEquipment = { ...window.uiContractEquipment, version: 4, name: 'Neuer Kessel' };
    window.releaseEquipmentRead?.();
  });
  await expect(page.getByRole('heading', { name: 'Neuer Kessel', includeHidden: true })).toBeAttached();
  await save.click();
  await expectHeldWrite(page, 'edit');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    equipmentId: 'contract-equipment',
    expectedVersion: 3,
    name: 'Kessel im Keller',
  });
  await answerHeldWrite(page, 'installed_equipment_stale_version');
  await expect(dialog.getByRole('alert')).toHaveText(EQUIPMENT_STALE);
  await expect(name).toHaveValue('Kessel im Keller');
});

test('a failed Anlage findings read stays visible during automatic retry until a read succeeds', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.equipmentFindingsFailed = true;
  });
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await expect.poll(() => page.evaluate(() => Boolean(window.releaseFindingsRead))).toBe(true);
  const warning = page.getByRole('alert').filter({ hasText: 'Offene Mängel konnten nicht geladen werden' });
  const retry = warning.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeEnabled();
  await page.evaluate(() => {
    window.equipmentFindingsFailed = false;
  });
  await retry.click();
  await expect(warning).toHaveCount(0);
});

test('a stale Anlage locks links to the old organization until a successful retry', async ({ page }) => {
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await page.evaluate(() => {
    const item = window.uiContractEquipment;
    const link = {
      id: 'job',
      jobId: 'job',
      projectId: null,
      label: 'Auftrag Heizung',
      href: '/auftraege/A-1',
    };
    window.uiContractEquipment = {
      ...item,
      predecessor: { ...item, id: 'older', name: 'Alter Kessel', equipmentNumber: 'ANL-2' },
      workLinks: [link],
      events: item.events.map((event) => ({
        ...event,
        links: [
          {
            ...link,
            label: 'Auftrag im Verlauf',
            workArtifactRevisionId: null,
            workHandoverReleaseId: null,
            documentId: null,
            documentVersionNumber: null,
          },
        ],
      })),
    };
    window.calendarContract.emit('client_sites');
  });
  const links = page.getByRole('link', {
    name: /Alter Kessel|Auftrag Heizung|Auftrag im Verlauf|Familie Hoffmann/,
    includeHidden: true,
  });
  await expect(links).toHaveCount(4);
  await page.evaluate(() => {
    window.equipmentOrganizationChanged = true;
    window.calendarContract.emit('client_sites');
  });
  const retry = page.getByRole('alert').getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeEnabled();
  const locked = () => links.evaluateAll((items) => items.filter((link) => link.closest('[inert]')).length);
  await expect.poll(locked).toBe(4);
  await expect(page.getByRole('link', { name: 'Anlagen & Geräte' })).toBeVisible();
  await page.evaluate(() => {
    window.equipmentOrganizationChanged = false;
  });
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(links).toHaveCount(4);
  await expect.poll(locked).toBe(0);
});

test('an archived Anlage disables editing and offers only restoration in its menu', async ({ page }) => {
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractEquipment = { ...window.uiContractEquipment, archivedAt: '2026-10-03T09:00:00.000Z' };
    window.calendarContract.emit('client_sites');
  });
  await expect(visibleText(page, 'Archiviert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bearbeiten' })).toBeDisabled();
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Aus Archiv wiederherstellen']);
});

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
  await expect(page.getByRole('button', { name: 'Weitere Aktionen', exact: true })).toBeFocused();
  await openEquipmentAction(page, 'Abschlussaktion korrigieren');
  const correction = page.getByRole('dialog', { name: 'Abschlussaktion korrigieren?', exact: true });
  await expect(correction.getByRole('textbox', { name: 'Korrekturgrund' })).toHaveValue('');
  await page.keyboard.press('Escape');
  await openEquipmentAction(page, 'Archivieren');
  await expect(reason).toHaveValue('');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('an Anlage refuses a year before 1900 in its closed section, opens it and sends nothing', async ({
  page,
}) => {
  await openContractFixture(page, 'equipment-actions', { stylesheet: true });
  await openEquipmentAction(page, 'Bearbeiten');
  const dialog = page.getByRole('dialog', { name: 'Anlagendaten bearbeiten', exact: true });
  const section = dialog.getByRole('button', { name: 'Installation, Inbetriebnahme und Gewährleistung' });
  const commissioned = dialog.getByRole('group', { name: 'Inbetriebnahme' });
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await dialog.getByRole('textbox', { name: 'Grund der Änderung' }).fill('Datum nachgetragen');
  await section.click();
  await commissioned.focus();
  await page.keyboard.type('1511202');
  await section.click();
  await expect(commissioned).toHaveCount(0);

  await save.click();
  await expect(commissioned).toBeFocused();
  await expect(commissioned).toHaveAccessibleDescription('Bitte wähle ein gültiges Datum.');
  await expect(section).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  // The section stays open while the person corrects the year in it.
  await page.keyboard.type('15112026');
  await expect(commissioned).toContainText('15.11.2026');
  await expect(commissioned).not.toHaveAccessibleDescription('Bitte wähle ein gültiges Datum.');
  await save.click();
  await expectHeldWrite(page, 'edit');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    commissioningDate: '2026-11-15',
  });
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

/** Opens the Bereitschaft dialogs' page on a Thursday morning. */
async function openOnCallDialogs(page: Page, options?: { stylesheet: true }): Promise<void> {
  await page.clock.install({ time: new Date('2026-11-12T07:00:00Z') });
  await openContractFixture(page, 'on-call-dialogs', options);
}

/** The arguments of the last save the dialog sent. */
const lastSave = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input);
async function openWeek(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.install({ time: new Date('2026-11-12T07:00:00Z') });
  await openContractFixture(page, 'on-call-week', { stylesheet: true, heading: 'Service' });
}

/** Changes what the week's read answers, then reads the route again. */
async function refreshWeek(
  page: Page,
  change: Pick<
    Window,
    'onCallWeekContact' | 'onCallWeekFails' | 'onCallWeekLoads' | 'onCallWeekMonday' | 'onCallWeekQuiet'
  >,
) {
  await page.evaluate(
    ({ event, change }) => {
      Object.assign(window, change);
      window.dispatchEvent(new Event(event));
    },
    { event: ROUTE_REFRESH_EVENT, change },
  );
}

const planButton = (page: Page) => page.getByRole('button', { name: 'Bereitschaft planen', exact: true });

test('the on-call week searches only its members and areas, keeps its count and hands over even hidden shifts', async ({
  page,
}) => {
  await openWeek(page, 375);
  const search = page.getByRole('textbox', { name: 'Suchen' });
  await expect(search).toBeVisible();
  await expect(search).toHaveAttribute('placeholder', 'Name oder Bereich …');
  await search.fill(' kaya ');
  await expect(page.getByRole('main').getByText('Heizung', { exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByText('Klima', { exact: true })).toHaveCount(0);
  await search.fill('KLI');
  await expect(page.getByRole('main').getByText('Jonas Weber')).toBeVisible();
  await expect(page.getByRole('main').getByText('Mehmet Kaya')).toHaveCount(0);
  await search.fill('Sanitär');
  await expect(page.getByRole('main').getByText('Keine Bereitschaft gefunden')).toBeVisible();
  await expect(page.getByRole('main').getByText('2 Schichten')).toBeVisible();
  await page.getByRole('button', { name: 'Übergeben', exact: true }).click();
  const handover = page.getByRole('dialog', { name: 'Bereitschaft übergeben' });
  await handover.getByRole('combobox', { name: 'Laufende Bereitschaft' }).click();
  await expect(page.getByRole('option')).toHaveCount(2);
  await expect(page.getByRole('option', { name: /Kaya/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Weber/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Suche zurücksetzen' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('main').getByText('Klima', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nächste Woche' })).toHaveAttribute(
    'href',
    '/service/bereitschaft?woche=2026-11-16',
  );
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
});

test('only an open on-call shift offers direct editing, with end and history in the menu', async ({
  page,
}) => {
  await openWeek(page);
  const edit = page.getByRole('button', { name: 'Ändern', exact: true });
  await expect(edit).toHaveCount(1);
  await edit.click();
  await expect(page.getByRole('dialog', { name: 'Bereitschaft ändern' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
  await page
    .getByRole('main')
    .locator('[data-row-id]')
    .filter({ hasText: 'Heizung' })
    .getByRole('button', { name: 'Aktionen öffnen' })
    .click();
  await expect(page.getByRole('menuitem')).toHaveText(['Jetzt beenden', 'Verlauf']);
  await page.getByRole('menuitem', { name: 'Verlauf' }).click();
  await expect(page.getByRole('dialog', { name: 'Verlauf der Bereitschaft' })).toBeVisible();
});

test('an empty on-call week explains the gap once and keeps off-week handover available', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.onCallWeekEmpty = true;
  });
  await openWeek(page, 375);
  const main = page.getByRole('main');
  await expect(main.getByText('Noch keine Bereitschaft in dieser Woche')).toBeVisible();
  await expect(main.getByText('0 Schichten', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Übergeben', exact: true })).toBeEnabled();
  const first = main.getByRole('button', { name: 'Erste Bereitschaft planen', exact: true });
  await first.click();
  await expect(page.getByRole('dialog', { name: 'Bereitschaft planen', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
});

test('wide on-call history marks only the current row and returns focus to either opener', async ({
  page,
}) => {
  await openWeek(page, 1920);
  const rows = page.getByRole('main').locator('[data-row-id]');
  const closed = rows.filter({ hasText: 'Klima' });
  const running = rows.filter({ hasText: 'Heizung' });
  const trigger = closed.getByRole('button', { name: 'Verlauf' });
  await expect(closed.getByRole('button')).toHaveText(['Verlauf']);
  await trigger.press('Enter');
  const pane = page.getByRole('complementary');
  await expect(pane).toContainText('Verlauf der Bereitschaft');
  await expect(pane).toContainText('Unbekannt');
  await expect(pane).toContainText('Jonas Weber');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(closed).toHaveAttribute('aria-current', 'true');
  await expect(running).not.toHaveAttribute('aria-current', 'true');
  const close = pane.getByRole('button', { name: 'Schließen' });
  await expect(close).toBeFocused();
  await close.press('Enter');
  await expect(trigger).toBeFocused();
  await expect(closed).not.toHaveAttribute('aria-current', 'true');
  await expect(pane).toHaveCount(0);
  const menu = running.getByRole('button', { name: 'Aktionen öffnen' });
  await menu.press('Enter');
  await page.getByRole('menuitem', { name: 'Verlauf' }).press('Enter');
  await expect(running).toHaveAttribute('aria-current', 'true');
  await expect(close).toBeFocused();
  await close.press('Enter');
  await expect(menu).toBeFocused();
  await trigger.click();
  await expect(pane).toBeVisible();
  await page.getByRole('textbox', { name: 'Suchen' }).fill('Klima');
  await expect(pane).toHaveCount(0);
});

test('planning closes the wide on-call history for good', async ({ page }) => {
  await openWeek(page, 1920);
  await page.getByRole('button', { name: 'Verlauf', exact: true }).click();
  const pane = page.getByRole('complementary');
  await expect(pane).toBeVisible();
  await planButton(page).click();
  const form = page.getByRole('dialog', { name: 'Bereitschaft planen', exact: true });
  await expect(form).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('wide on-call history returns focus to Verlauf if the shift ends with its pane open', async ({
  page,
}) => {
  await openWeek(page, 1920);
  const row = page.getByRole('main').locator('[data-row-id]').filter({ hasText: 'Heizung' });
  await row.getByRole('button', { name: 'Aktionen öffnen' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Verlauf' }).press('Enter');
  const close = page.getByRole('complementary').getByRole('button', { name: 'Schließen' });
  await expect(close).toBeFocused();
  await page.clock.fastForward(24 * 3_600_000 + 60_000);
  const history = row.getByRole('button', { name: 'Verlauf' });
  await expect(history).toBeVisible();
  await close.press('Enter');
  await expect(history).toBeFocused();
});

const failWeekRefresh = (page: Page) => refreshWeek(page, { onCallWeekFails: true });

async function recoverWeek(page: Page, dialog: Locator, action: string) {
  const submit = dialog.getByRole('button', { name: action, exact: true });
  await expect(submit).toBeEnabled();
  await failWeekRefresh(page);
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    window.onCallWeekFails = false;
  });
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(submit).toBeEnabled();
}

test('a failed on-call refresh blocks an open confirmation until retry succeeds', async ({ page }) => {
  await openWeek(page);
  await page.getByRole('button', { name: 'Aktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Jetzt beenden' }).click();
  const dialog = page.getByRole('alertdialog');
  await recoverWeek(page, dialog, 'Jetzt beenden');
  await dialog.getByRole('button', { name: 'Jetzt beenden' }).click();
  await expectHeldWrite(page, 'end-on-call-shift');
  expect(await lastSave(page)).toMatchObject({
    expectedVersion: 2,
    shiftId: 'contract-shift-contract-mehmet',
  });
  await answerHeldWrite(page, null);
});

for (const [opener, action] of [
  ['Ändern', 'Speichern'],
  ['Übergeben', 'Jetzt übergeben'],
] as const) {
  test(`a failed on-call refresh blocks ${opener} and preserves the draft through retry`, async ({
    page,
  }) => {
    await openWeek(page);
    await page.getByRole('button', { name: opener, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const area = dialog.getByLabel('Bereich');
    await area.fill('Lüftung');
    await recoverWeek(page, dialog, action);
    await expect(area).toHaveValue('Lüftung');
    expect(await lastSave(page)).toBeUndefined();
  });
}

test('an on-call handover asks for a new choice when the selected shift ends', async ({ page }) => {
  await openWeek(page);
  await page.getByRole('button', { name: 'Übergeben', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const current = dialog.getByRole('combobox', { name: 'Laufende Bereitschaft' });
  await expect(current).toContainText('Mehmet Kaya');
  await page.clock.fastForward(24 * 3_600_000 + 60_000);
  await expect(current).toContainText('Bereitschaft wählen');
  await dialog.getByRole('button', { name: 'Jetzt übergeben' }).click();
  await expect(current).toBeFocused();
  await expect(current).toHaveAccessibleDescription(/Bitte wähle die laufende Bereitschaft/);
  expect(await lastSave(page)).toBeUndefined();
});

for (const refresh of ['retry', 'live refresh']) {
  test(`an on-call handover keeps the selected version when ${refresh} returns an extended shift`, async ({
    page,
  }) => {
    await openWeek(page);
    await page.getByRole('button', { name: 'Übergeben', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await chooseHandoverPerson(page, dialog);
    const note = dialog.getByLabel('Übergabenotiz');
    await note.fill('Schlüssel im Fahrzeug.');
    await dialog.getByLabel('Bereich').fill('Lüftung');
    await page.evaluate(
      (event) => {
        window.onCallWeekExtended = true;
        if (event) window.dispatchEvent(new Event(event));
      },
      refresh === 'retry' ? null : ROUTE_REFRESH_EVENT,
    );
    if (refresh === 'retry') await recoverWeek(page, dialog, 'Jetzt übergeben');

    const submit = dialog.getByRole('button', { name: 'Jetzt übergeben' });
    await submit.click();
    await expectHeldWrite(page, HANDOVER.write);
    expect(await lastSave(page)).toMatchObject({
      shiftId: 'contract-shift-contract-mehmet',
      expectedVersion: 2,
      nextEndsAt: '2026-11-13T07:00:00.000Z',
      nextLabel: 'Lüftung',
    });
    await answerHeldWrite(page, 'on_call_shift_changed');
    await expect(dialog.getByRole('alert')).toContainText(
      'Wähle sie unter „Laufende Bereitschaft“ erneut aus',
    );
    await dialog.getByRole('combobox', { name: 'Laufende Bereitschaft' }).click();
    await page.getByRole('option', { name: /^Mehmet Kaya/, selected: true }).click();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(peopleOf(dialog)).toContainText('1 Person');
    await expect(note).toHaveValue('Schlüssel im Fahrzeug.');
    await submit.click();
    await expectHeldWrite(page, HANDOVER.write, HANDOVER.write);
    expect(await lastSave(page)).toMatchObject({
      shiftId: 'contract-shift-contract-mehmet',
      expectedVersion: 3,
      nextEndsAt: '2026-11-13T12:00:00.000Z',
      nextLabel: 'Heizung',
      memberIds: ['contract-jonas'],
      handoverNote: 'Schlüssel im Fahrzeug.',
    });
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
  });
}

test('a failed on-call week keeps its links and search beside the retry and offers no shift command', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.onCallWeekFails = true;
  });
  await openWeek(page);
  await expect(page.getByRole('alert')).toContainText('Die Bereitschaft konnte nicht geladen werden');
  await expect(page.getByRole('navigation', { name: 'Woche wählen' })).toContainText(
    '09.11.2026 – 15.11.2026',
  );
  await expect(page.getByRole('link', { name: 'Vorige Woche' })).toHaveAttribute(
    'href',
    '/service/bereitschaft?woche=2026-11-02',
  );
  const search = page.getByRole('textbox', { name: 'Suchen' });
  await search.fill('Klima');
  await expect(planButton(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Übergeben', exact: true })).toHaveCount(0);
  await page.evaluate(() => {
    window.onCallWeekFails = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(planButton(page)).toBeEnabled();
  await expect(search).toHaveValue('Klima');
  await expect(page.getByRole('main').getByText('Mehmet Kaya')).toHaveCount(0);
  await expect(page.getByRole('main').getByText('Jonas Weber')).toBeVisible();
});

test('after a failed refresh the rows are inert and a new plan saves only once the retry succeeds', async ({
  page,
}) => {
  await openWeek(page);
  const expectInert = async (inert: boolean) => {
    for (const name of ['Ändern', 'Übergeben']) {
      const command = page.getByRole('button', { name, exact: true, includeHidden: true });
      expect(await command.evaluate((element) => element.closest('[inert]') !== null)).toBe(inert);
    }
  };
  await failWeekRefresh(page);
  await expect(page.getByRole('main').getByText('Mehmet Kaya')).toBeVisible();
  await expectInert(true);
  await page.evaluate(() => {
    window.onCallWeekFails = false;
  });
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expectInert(false);

  await failWeekRefresh(page);
  await planButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Bereitschaft planen', exact: true });
  await expect(dialog.getByText(/konnten nicht aktualisiert werden/)).toBeVisible();
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await expect(save).toBeDisabled();
  await peopleOf(dialog).click();
  await page.getByRole('option', { name: /^Jonas Weber/ }).click();
  await page.keyboard.press('Escape');
  const area = dialog.getByLabel('Bereich');
  await area.fill('Lüftung');
  await area.press('Enter');
  expect(await lastSave(page)).toBeUndefined();

  await page.evaluate(() => {
    window.onCallWeekFails = false;
  });
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(save).toBeEnabled();
  await expect(area).toHaveValue('Lüftung');
  await expect(peopleOf(dialog)).toContainText('1 Person');
  await save.click();
  await expectHeldWrite(page, 'plan-on-call-shift');
  expect(await lastSave(page)).toMatchObject({ label: 'Lüftung', memberIds: ['contract-jonas'] });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});

test('a press on „Bereitschaft planen“ while the week loads opens the form with the week', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.onCallWeekLoads = true;
  });
  await openWeek(page);
  await planButton(page).click();
  await expect(planButton(page)).toHaveAttribute('aria-busy', 'true');
  await refreshWeek(page, { onCallWeekLoads: false });
  const dialog = page.getByRole('dialog', { name: 'Bereitschaft planen', exact: true });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(planButton(page)).toBeEnabled();
});

test('another week closes the form, and a failed first read forgets the waiting press', async ({ page }) => {
  await openWeek(page);
  const dialog = page.getByRole('dialog', { name: 'Bereitschaft planen', exact: true });
  await planButton(page).click();
  await expect(dialog).toBeVisible();
  await refreshWeek(page, { onCallWeekMonday: '2026-11-16' });
  await expect(page.getByRole('navigation', { name: 'Woche wählen' })).toContainText(
    '16.11.2026 – 22.11.2026',
  );
  await expect(dialog).toHaveCount(0);

  await refreshWeek(page, { onCallWeekLoads: true });
  await planButton(page).click();
  await refreshWeek(page, { onCallWeekLoads: false, onCallWeekFails: true });
  await expect(page.getByRole('alert')).toBeVisible();
  await refreshWeek(page, { onCallWeekFails: false });
  await expect(planButton(page)).toBeEnabled();
  await expect(dialog).toHaveCount(0);
});

// A tablet shows the side navigation beside the page, which leaves the week row the least room.
const WEEK_WIDTHS = [
  { width: 320, navigation: 0 },
  { width: 375, navigation: 0 },
  { width: 768, navigation: 0 },
  { width: 768, navigation: 248 },
  { width: 1280, navigation: 248 },
  { width: 1920, navigation: 248 },
];

async function showWeekAt(page: Page, width: number, navigation: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.getByRole('main').evaluate((main, inset) => {
    main.style.paddingLeft = `${inset}px`;
  }, navigation);
}

test('the on-call week keeps its frame while it loads, with and without a running shift', async ({
  page,
}) => {
  await openWeek(page);
  await startSkeletonGeometry(page);
  for (const { width, navigation } of WEEK_WIDTHS) {
    await showWeekAt(page, width, navigation);
    await refreshWeek(page, { onCallWeekLoads: true });
    const results = page.getByRole('main').locator('[data-pattern-region="results"]');
    await expect(results.getByRole('status')).toHaveText('Bereitschaft wird geladen.');
    const loading = await readSkeletonGeometry(page);
    for (const quiet of [false, true]) {
      await refreshWeek(page, { onCallWeekLoads: false, onCallWeekQuiet: quiet });
      const count = quiet ? '1 Schicht' : '2 Schichten';
      await expect(page.getByRole('main').getByText(count, { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Übergeben', exact: true })).toHaveCount(quiet ? 0 : 1);
      const ready = await readSkeletonGeometry(page);
      expect
        .soft(
          frameBreaches(loading, ready),
          JSON.stringify({ width, navigation, quiet, loading: loading.parts, ready: ready.parts }),
        )
        .toEqual([]);
    }
  }
  await stopSkeletonGeometry(page);
});

test('week switch, handover and search stand clear of each other at every width', async ({ page }) => {
  await openWeek(page);
  for (const { width, navigation } of WEEK_WIDTHS) {
    await showWeekAt(page, width, navigation);
    const parts = [
      page.getByRole('link', { name: 'Vorige Woche' }),
      page.getByRole('link', { name: 'Nächste Woche' }),
      page.getByRole('link', { name: 'Diese Woche' }),
      page.getByRole('button', { name: 'Übergeben', exact: true }),
      page.getByRole('textbox', { name: 'Suchen' }),
    ];
    const boxes = await Promise.all(
      parts.map((part) =>
        part.evaluate((element) => {
          const { left, right, top, bottom } = element.getBoundingClientRect();
          return { left, right, top, bottom };
        }),
      ),
    );
    const [previous, next] = boxes;
    // At 320 px the date and its arrows need two lines.
    if (width > 320)
      expect.soft(next?.top, `${width} px, navigation ${navigation}: arrows on one line`).toBe(previous?.top);
    for (const [index, box] of boxes.entries()) {
      expect(box.left, `${width} px`).toBeGreaterThanOrEqual(0);
      expect(box.right, `${width} px`).toBeLessThanOrEqual(width);
      for (const other of boxes.slice(index + 1))
        expect(
          box.right <= other.left ||
            other.right <= box.left ||
            box.bottom <= other.top ||
            other.bottom <= box.top,
          `${width} px`,
        ).toBe(true);
    }
  }
});

test('an on-call number moves to the next line whole, and an entry wider than the phone wraps', async ({
  page,
}) => {
  await openWeek(page, 375);
  // `share` ends the list inside the number, as a narrow row beside a long name does.
  const show = async (phone: string, share?: number) => {
    await refreshWeek(page, { onCallWeekContact: { name: 'Mehmet Kaya', phone } });
    return page.getByRole('link', { name: phone, exact: true }).evaluate((link, share) => {
      const list = link.closest('ul');
      if (!list) throw new Error('The number stands outside its list.');
      list.style.width = '';
      const { left, width } = link.getBoundingClientRect();
      if (share) list.style.width = `${left + width * share - list.getBoundingClientRect().left}px`;
      const box = link.getBoundingClientRect();
      return {
        pieces: link.getClientRects().length,
        lines: Math.round(box.height / Number.parseFloat(getComputedStyle(link).lineHeight)),
        overflow: Math.max(0, box.right - list.getBoundingClientRect().right),
      };
    }, share);
  };
  expect.soft(await show('0171 3920016', 0.7)).toEqual({ pieces: 1, lines: 1, overflow: 0 });
  // The personnel record takes 100 characters.
  expect(await show('Mobil: +49 170 1234567 oder Büro: +49 561 12345678')).toEqual({
    pieces: 1,
    lines: 2,
    overflow: 0,
  });
});

test('a Bereitschaft names its missing people first, asks about an overlap once per time and area, and keeps the draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openOnCallDialogs(page, { stylesheet: true });
  await page.getByRole('button', { name: 'Planen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bereitschaft planen', exact: true });
  const people = dialog.getByRole('combobox', { name: 'Wer hat Bereitschaft?' });
  // An end before the start is wrong too, but it stands below the people.
  const endDate = dialog.getByRole('group', { name: 'Datum des Endes' });
  await endDate.press('ArrowDown');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(people).toBeFocused();
  await expect(people).toHaveAccessibleDescription(/Bitte wähle mindestens eine Person\./);
  await expect(dialog.getByText('Das Ende muss nach dem Beginn liegen.', { exact: true })).toBeVisible();
  await endDate.press('ArrowUp');

  await people.click();
  // A person who left is offered only while the shift names them.
  await expect(page.getByRole('option')).toHaveText([
    /Mehmet Kaya.*0561 1234/,
    /Jonas Weber.*Telefonnummer fehlt/,
  ]);
  await page.getByRole('option', { name: /^Jonas Weber/ }).click();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'plan-on-call-shift');
  await expect(people).toBeFocused();
  await page.keyboard.press('Escape');
  await answerHeldWrite(page, 'on_call_shift_overlaps');
  await expect(dialog.getByRole('status')).toHaveText(
    'Zur selben Zeit hat schon jemand Bereitschaft. Speichere noch einmal, wenn beide gelten sollen.',
  );
  const confirm = dialog.getByRole('button', { name: 'Trotzdem speichern', exact: true });
  await expect(confirm).toBeVisible();

  // Another area is another question; the asked one comes back with its answer.
  const area = dialog.getByLabel('Bereich');
  await area.fill('Heizung');
  await expect(confirm).toHaveCount(0);
  await area.fill('');
  await confirm.click();
  await expectHeldWrite(page, 'plan-on-call-shift', 'plan-on-call-shift');
  expect(await lastSave(page)).toMatchObject({
    confirmOverlap: true,
    memberIds: ['contract-jonas'],
    label: '',
  });
  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByRole('alert')).toContainText('Die Antwort kam nicht an.');
  await expect(people).toContainText('1 Person');
});

test('a phone number in the Bereitschaft week answers a press at once and shows the keyboard its focus', async ({
  page,
}) => {
  await openWeek(page);
  const phone = page.getByRole('link', { name: '0561 1234', exact: true });
  await expect(phone).toHaveAttribute('href', 'tel:05611234');
  const paint = () =>
    phone.evaluate((link) => {
      const { backgroundColor, outline } = getComputedStyle(link);
      return { backgroundColor, outline };
    });
  await phone.hover();
  const rest = await paint();
  await page.mouse.down();
  expect((await paint()).backgroundColor).not.toBe(rest.backgroundColor);
  // The release beside the number calls nobody.
  await page.mouse.move(0, 0);
  await page.mouse.up();

  await page.keyboard.press('Tab');
  await phone.focus();
  expect((await paint()).outline).toContain('solid 2px');
});

test('a running Bereitschaft keeps its start, and its handover starts from the chosen shift', async ({
  page,
}) => {
  await openOnCallDialogs(page);
  await page.getByRole('button', { name: 'Ändern', exact: true }).click();
  const change = page.getByRole('dialog', { name: 'Bereitschaft ändern', exact: true });
  await expect(change.getByRole('group', { name: 'Datum des Beginns' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await change.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'change-on-call-shift');
  expect(await lastSave(page)).toMatchObject({ expectedVersion: 2, memberIds: ['contract-left'] });
  await answerHeldWrite(page, null);
  await expect(change).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: 'Bereitschaft geändert.' })).toBeVisible();

  await page.getByRole('button', { name: 'Übergeben', exact: true }).click();
  const handover = page.getByRole('dialog', { name: 'Bereitschaft übergeben', exact: true });
  await expect(handover.getByLabel('Bereich')).toHaveValue('Heizung');
  await handover.getByRole('combobox', { name: 'Laufende Bereitschaft' }).click();
  await page.getByRole('option', { name: /^Petra Lang/ }).click();
  await expect(handover.getByLabel('Bereich')).toHaveValue('Sanitär');
  await handover.getByRole('combobox', { name: 'Wer hat Bereitschaft?' }).click();
  await page.getByRole('option', { name: /^Mehmet Kaya/ }).click();
  await page.keyboard.press('Escape');
  await handover.getByRole('button', { name: 'Jetzt übergeben', exact: true }).click();
  await expectHeldWrite(page, 'change-on-call-shift', 'hand-over-on-call-shift');
  expect(await lastSave(page)).toMatchObject({
    shiftId: 'contract-shift-contract-left',
    nextLabel: 'Sanitär',
  });
  await answerHeldWrite(page, 'on_call_shift_overlaps');
  await expect(handover.getByRole('status')).toHaveText(
    'Zur selben Zeit hat schon jemand Bereitschaft „Sanitär“. Übergib trotzdem, wenn beide gelten sollen.',
  );
  await expect(handover.getByRole('button', { name: 'Trotzdem übergeben', exact: true })).toBeEnabled();
  await handover.getByRole('button', { name: 'Abbrechen', exact: true }).click();

  await page.getByRole('button', { name: 'Verlauf', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Verlauf der Bereitschaft', exact: true });
  await expect(history.getByRole('listitem')).toHaveText([/Geplant.*Unbekannt/, /Geändert.*Petra Lang/]);
});

const SHIFT_CHANGE = {
  opener: 'Ändern',
  title: 'Bereitschaft ändern',
  confirm: 'Trotzdem speichern',
  write: 'change-on-call-shift',
};
const HANDOVER = {
  opener: 'Übergeben',
  title: 'Bereitschaft übergeben',
  confirm: 'Trotzdem übergeben',
  write: 'hand-over-on-call-shift',
};

const peopleOf = (dialog: Locator) => dialog.getByRole('combobox', { name: 'Wer hat Bereitschaft?' });

/** Closes the list of people and waits for its focus, which would otherwise arrive in the next step.
 * The list may still be opening: an Escape sent before it is there would close nothing. */
async function closePeople(page: Page, dialog: Locator): Promise<void> {
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(peopleOf(dialog)).toBeFocused();
}

async function chooseHandoverPerson(page: Page, dialog: Locator) {
  await peopleOf(dialog).click();
  await page.getByRole('option', { name: /^Jonas Weber/ }).click();
  await closePeople(page, dialog);
}

/** Opens a Bereitschaft dialog that is ready to save. */
async function openReadyShift(page: Page, { opener, title }: typeof SHIFT_CHANGE): Promise<Locator> {
  await openOnCallDialogs(page);
  await page.getByRole('button', { name: opener, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  if (opener === HANDOVER.opener) await chooseHandoverPerson(page, dialog);
  return dialog;
}

for (const { shift, role, name } of [
  { shift: SHIFT_CHANGE, role: 'button', name: 'Speichern' },
  { shift: SHIFT_CHANGE, role: 'textbox', name: 'Bereich' },
  { shift: SHIFT_CHANGE, role: 'group', name: 'Datum des Endes' },
  { shift: SHIFT_CHANGE, role: 'group', name: 'Ende' },
  { shift: HANDOVER, role: 'button', name: 'Jetzt übergeben' },
  { shift: HANDOVER, role: 'textbox', name: 'Bereich' },
  { shift: HANDOVER, role: 'group', name: 'Datum des Endes' },
  { shift: HANDOVER, role: 'group', name: 'Bis' },
] as const) {
  test(`${shift.title}: a second Enter after „${name}“ plans no second shift, the pressed button does`, async ({
    page,
  }) => {
    const dialog = await openReadyShift(page, shift);
    await dialog.getByRole(role, { name, exact: true }).press('Enter');
    await expectHeldWrite(page, shift.write);
    await answerHeldWrite(page, 'on_call_shift_overlaps');
    await expect(dialog.getByRole('status')).toContainText('Zur selben Zeit hat schon jemand Bereitschaft');
    const confirm = dialog.getByRole('button', { name: shift.confirm, exact: true });
    await expect(confirm).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect(dialog).not.toHaveAttribute('aria-busy');
    expect(await page.evaluate(() => window.uiContractWrites.calls)).toHaveLength(1);

    // From the button the focus went to the people before the save, and Enter opened their list.
    if (role === 'button') await closePeople(page, dialog);
    else await expect(dialog).toBeFocused();
    await confirm.press('Enter');
    await expectHeldWrite(page, shift.write, shift.write);
    expect(await lastSave(page)).toMatchObject({ confirmOverlap: true });
  });
}

test('a held Enter answers no overlap question, not even in the moment its button comes back', async ({
  page,
}) => {
  const dialog = await openReadyShift(page, SHIFT_CHANGE);
  const area = dialog.getByRole('textbox', { name: 'Bereich' });
  await area.evaluate((field) => {
    const form = field.closest('form');
    const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!form || !button) throw new Error('The dialog has no form to send.');
    // The key repeats as soon as the button takes a press again, before the next frame.
    new MutationObserver(() => {
      if (!button.disabled && document.activeElement === field) form.requestSubmit(button);
    }).observe(button, { attributeFilter: ['disabled'] });
  });
  await area.focus();
  await page.keyboard.down('Enter');
  await expectHeldWrite(page, SHIFT_CHANGE.write);
  await page.keyboard.down('Enter');
  await answerHeldWrite(page, 'on_call_shift_overlaps');
  await expect(dialog.getByRole('button', { name: SHIFT_CHANGE.confirm, exact: true })).toBeEnabled();
  await expect(dialog).toBeFocused();
  await page.keyboard.down('Enter');
  await expect(dialog).not.toHaveAttribute('aria-busy');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toHaveLength(1);
});

test('a Bereitschaft refused for another reason keeps the field, and an overlap keeps a field reached meanwhile', async ({
  page,
}) => {
  const dialog = await openReadyShift(page, SHIFT_CHANGE);
  const area = dialog.getByRole('textbox', { name: 'Bereich' });
  await area.press('Enter');
  await expectHeldWrite(page, SHIFT_CHANGE.write);
  await answerHeldWrite(page, 'save_failed');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(area).toBeFocused();

  await area.press('Enter');
  await expectHeldWrite(page, SHIFT_CHANGE.write, SHIFT_CHANGE.write);
  await page.keyboard.press('Tab');
  const note = dialog.getByRole('textbox', { name: 'Übergabenotiz' });
  await expect(note).toBeFocused();
  await answerHeldWrite(page, 'on_call_shift_overlaps');
  await expect(dialog.getByRole('button', { name: SHIFT_CHANGE.confirm, exact: true })).toBeEnabled();
  await expect(note).toBeFocused();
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
