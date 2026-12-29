import { expect, test, type Locator, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

// werk-flow/werkflow-planning#87: raising a Handwerker/in to Büro opens
// personnel files, sickness reports and everyone's time, yet it applied on one
// click. Every surface that offers it now asks first, with the effect in one
// line; nothing reaches the role change before the confirmation, and a
// downgrade still applies at once.
const ESCALATION_TITLE = 'Hanna Handwerk zu Büro machen?';
const ESCALATION_EFFECT =
  'Als Büro sieht Hanna Handwerk Personalakten, Krankmeldungen, die Arbeitszeiten aller Handwerker/innen und die Perioden.';

const roleChanges = (page: Page): Promise<string[]> => page.evaluate(() => window.uiContractRoleChanges);

/** Settles the role change the fixture holds open: saved, or refused with that sentence. */
async function settleRoleChange(page: Page, refusal: string | null = null): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.uiContractSettleRoleChange !== null)).toBe(true);
  await page.evaluate((sentence) => {
    const settle = window.uiContractSettleRoleChange;
    if (!settle) throw new Error('No role change is held open.');
    settle(sentence);
  }, refusal);
}

async function chooseRole(page: Page, menuTrigger: Locator, role: string): Promise<void> {
  await menuTrigger.click();
  await page.getByRole('menuitem', { name: 'Rolle ändern', exact: true }).click();
  await page.getByRole('menuitem', { name: role, exact: true }).click();
}

async function directory(page: Page, query = '') {
  await page.clock.setFixedTime(new Date('2026-12-14T09:00:00Z'));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addInitScript((search) => {
    if (location.pathname === '/ui-contracts') history.replaceState(null, '', location.pathname + search);
  }, query);
  await openContractFixture(page, 'directory', { stylesheet: true });
}
for (const query of ['', '?tab=teams&tab=teams', '?tab=other']) {
  test('the directory defaults to members for ' + (query || 'no tab'), async ({ page }) => {
    await directory(page, query);
    await expect(page.getByRole('tab', { name: /Mitglieder/, selected: true })).toBeVisible();
  });
}
test('the tab URL survives history and the join anchor stays outside search', async ({ page }) => {
  await directory(page, '?tab=qualifications&removed_member=Eva#beitrittsanfragen');
  await expect(page.getByRole('alert')).toContainText('„Eva“ wurde aus der Organisation entfernt.');
  await expect(page.getByRole('complementary').getByText('Eintrag zuordnen')).toBeVisible();
  await page.getByRole('tab', { name: 'Teams', exact: true }).click();
  await expect(page).toHaveURL(/tab=teams.*#beitrittsanfragen/);
  await page.goBack();
  await expect(page.getByRole('tab', { name: 'Qualifikationen', selected: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('tab', { name: 'Teams', selected: true })).toBeVisible();
  await page.getByLabel('Teams suchen').fill('Nirgendwo');
  await expect(page.getByRole('main').locator('#beitrittsanfragen')).toContainText('Rita Requester');
  await expect(page.getByRole('main').getByText('Keine Treffer gefunden')).toBeVisible();
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(page.getByLabel('Teams suchen')).toHaveValue('');
});
test('one press on a tab adds one step to go back', async ({ page }) => {
  await directory(page);
  const steps = await page.evaluate(() => history.length);
  await page.getByRole('tab', { name: /Einladungen/ }).click();
  await expect(page.getByRole('tab', { name: /Einladungen/, selected: true })).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(steps + 1);
  await page.goBack();
  await expect(page.getByRole('tab', { name: /Mitglieder/, selected: true })).toBeVisible();
});
test('a pressed tab keeps the focus when the invitation action leaves the header', async ({ page }) => {
  await directory(page);
  await page.getByRole('tab', { name: /Teams/ }).click();
  await expect(page.getByRole('tab', { name: /Teams/, selected: true })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /Qualifikationen/, selected: true })).toBeFocused();
});
test('keyboard focus follows the tab when the invitation action leaves the header', async ({ page }) => {
  await directory(page, '?tab=invitations');
  const invites = page.getByRole('tab', { name: /Einladungen/ });
  await invites.focus();
  await invites.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Teams', selected: true })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Qualifikationen', selected: true })).toBeFocused();
});
test('a failed qualification refresh leaves the open member confirmation in place', async ({ page }) => {
  await directory(page);
  await chooseRole(
    page,
    page.getByRole('row').filter({ hasText: 'Tim Tanner' }).getByRole('button', { name: 'Aktionen öffnen' }),
    'Büro',
  );
  const dialog = page.getByRole('alertdialog', { name: 'Tim Tanner zu Büro machen?' });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => {
    window.directoryContract.qualificationWorkspace = null;
    window.directoryContract.failedRegions = ['Tagesziele'];
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(
    page.getByRole('main', { includeHidden: true }).getByText('Nicht geladen: Tagesziele'),
  ).toBeAttached();
  await expect(dialog).toBeVisible();
});
test('the preview follows visible rows, closes and forgets a previous organization', async ({ page }) => {
  await directory(page);
  const pane = page.getByRole('complementary');
  await expect(pane).toContainText('Ada Adler');
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  await page.getByRole('button', { name: 'Vorschau: Tim Tanner' }).click();
  await expect(pane).toContainText('Tim Tanner');
  await page.evaluate(() => {
    window.directoryContract.members.pop();
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(pane).toContainText('Ada Adler');
  await page.getByLabel('Mitglieder suchen').fill('Tim');
  await expect(pane).toHaveCount(0);
  await page.evaluate(() => {
    Object.assign(window.directoryContract, { organizationId: 'other', members: [], membersFailed: true });
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(page.getByLabel('Mitglieder suchen')).toHaveValue('');
  await expect(page.getByRole('alert')).toContainText('Mitarbeiter konnten nicht geladen');
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(page.getByRole('main').getByText('Noch keine Mitarbeiter')).toHaveCount(0);
  await page.getByRole('tab', { name: /Einladungen/ }).click();
  await page.evaluate(() => {
    window.directoryContract.failedRegions = ['Personalakten', 'Beitrittsanfragen'];
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  const failure = page.getByRole('alert');
  await expect(failure).toHaveText(/Nicht geladen: Personalakten, Beitrittsanfragen/);
  await expect(failure.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'einladung@example.test' })).toBeVisible();
});
test('an escalation from the list menu waits for the confirmation and a cancel changes nothing', async ({
  page,
}) => {
  await openContractFixture(page, 'member-role');
  const trigger = page
    .getByRole('region', { name: 'Zeile Hanna Handwerk', exact: true })
    .getByRole('button', { name: 'Aktionen öffnen', exact: true });
  await chooseRole(page, trigger, 'Büro');
  const confirmation = page.getByRole('alertdialog', { name: ESCALATION_TITLE, exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText(ESCALATION_EFFECT);
  await expect(confirmation.getByRole('button', { name: 'Abbrechen', exact: true })).toBeFocused();
  expect(await roleChanges(page)).toEqual([]);

  await confirmation.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  expect(await roleChanges(page)).toEqual([]);

  await chooseRole(page, trigger, 'Büro');
  const confirm = confirmation.getByRole('button', { name: 'Zu Büro machen', exact: true });
  await confirm.click();
  // The dialog stays open and busy while the change runs; Escape cannot close it.
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  await expect(confirmation.getByRole('button', { name: 'Abbrechen', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeVisible();
  expect(await roleChanges(page)).toEqual(['list:contract-hanna:buero']);

  // A refused change keeps the dialog open with the reason, and a retry can save it.
  const refusal = 'Die Rolle von Hanna Handwerk konnte nicht geändert werden: Keine Berechtigung.';
  await settleRoleChange(page, refusal);
  await expect(confirmation.getByRole('alert')).toHaveText(refusal);
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(confirmation.getByRole('alert')).toHaveCount(0);
  await settleRoleChange(page);
  await expect(confirmation).toHaveCount(0);
  expect(await roleChanges(page)).toEqual(['list:contract-hanna:buero', 'list:contract-hanna:buero']);
});

test('a downgrade from the list menu applies at once', async ({ page }) => {
  await openContractFixture(page, 'member-role');
  const trigger = page
    .getByRole('region', { name: 'Zeile Bea Büro', exact: true })
    .getByRole('button', { name: 'Aktionen öffnen', exact: true });
  await chooseRole(page, trigger, 'Handwerker/in');
  await expect.poll(() => roleChanges(page)).toEqual(['list:contract-bea:employee']);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  // A refused downgrade reports at the list, as every direct role change does.
  const refusal = 'Die Rolle von Bea Büro konnte nicht geändert werden: Keine Berechtigung.';
  await settleRoleChange(page, refusal);
  await expect(page.getByRole('alert')).toContainText(refusal);
});

test('a long reason for a day without target wraps inside the row on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'member-role', { stylesheet: true });
  const day = page.getByRole('region', { name: 'Tagesfortschritt', exact: true });
  await expect(day.getByText(/^Betriebsruhe \(/)).toBeVisible();
  expect(await day.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
});

test('an escalation from the detail header menu waits for the confirmation', async ({ page }) => {
  await openContractFixture(page, 'member-role');
  const trigger = page
    .getByRole('region', { name: 'Detailkopf', exact: true })
    .getByRole('button', { name: 'Weitere Aktionen', exact: true });
  await chooseRole(page, trigger, 'Büro');
  const confirmation = page.getByRole('alertdialog', { name: ESCALATION_TITLE, exact: true });
  await expect(confirmation).toContainText(ESCALATION_EFFECT);
  expect(await roleChanges(page)).toEqual([]);

  await confirmation.getByRole('button', { name: 'Zu Büro machen', exact: true }).click();
  expect(await roleChanges(page)).toEqual(['detail:contract-hanna:buero']);
  await expect(confirmation).toBeVisible();
  await settleRoleChange(page);
  await expect(confirmation).toHaveCount(0);
});

test('an escalation from the profile role field waits for the confirmation', async ({ page }) => {
  await openContractFixture(page, 'member-role');
  const profile = page.getByRole('region', { name: 'Profil', exact: true });
  await profile.getByRole('button', { name: 'Rolle bearbeiten', exact: true }).click();
  await profile.getByRole('group', { name: 'Rolle', exact: true }).getByRole('combobox').click();
  await page.getByRole('option', { name: 'Büro', exact: true }).click();
  await profile.getByRole('button', { name: 'Speichern', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: ESCALATION_TITLE, exact: true });
  await expect(confirmation).toContainText(ESCALATION_EFFECT);
  expect(await roleChanges(page)).toEqual([]);

  await confirmation.getByRole('button', { name: 'Zu Büro machen', exact: true }).click();
  await expect.poll(() => roleChanges(page)).toEqual(['profile:contract-hanna:buero']);
  await settleRoleChange(page);
  await expect(confirmation).toHaveCount(0);
});

test('the record invitation fills the phone panel and stands beside the desktop title', async ({ page }) => {
  await openContractFixture(page, 'member-role', { stylesheet: true });
  const title = page.getByRole('heading', { name: 'Organisationszugang', exact: true });
  const invite = page.getByRole('button', { name: 'Zugang einladen', exact: true });
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const text = await title.boundingBox();
    const action = await invite.boundingBox();
    if (!text || !action) throw new Error('Missing personnel invitation');
    if (width < 768) {
      expect(action.y).toBeGreaterThanOrEqual(text.y + text.height);
      expect(action.width).toBeGreaterThanOrEqual(width - 48);
    } else {
      expect(action.x).toBeGreaterThanOrEqual(text.x + text.width);
      expect(action.y).toBeLessThanOrEqual(text.y);
    }
  }
  await invite.click();
  const dialog = page.getByRole('dialog', { name: 'Zugang für Rainer Großmann einladen', exact: true });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
