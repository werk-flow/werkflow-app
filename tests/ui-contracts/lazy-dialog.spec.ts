import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle, openContractFixture } from './open-fixture';

async function openContractPage(page: Page): Promise<void> {
  assertWorkspaceTestLock();
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
}

async function openFixture(page: Page): Promise<void> {
  await openContractPage(page);
  await page.evaluate(() => {
    window.uiContractFixture = 'lazy-dialog';
  });
  await loadContractBundle(page);
  await expect(page.getByRole('button', { name: 'Neu', includeHidden: true })).toBeEnabled();
}

const loads = (page: Page) => page.evaluate(() => window.uiContractLazyDialog.loads);
const answer = (page: Page, loaded: boolean) =>
  page.evaluate((value) => window.uiContractLazyDialog.answer?.(value), loaded);

test('a lazy dialog downloads on intent only, and an early open shows pending until it lands', async ({
  page,
}) => {
  await openFixture(page);
  const create = page.getByRole('button', { name: 'Neu', includeHidden: true });
  expect(await loads(page)).toBe(0);
  expect(await page.evaluate(() => window.uiContractLazyDialog.menuLoads)).toBe(0);

  await create.hover();
  expect(await loads(page)).toBe(1);
  await create.click();
  await expect(create).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('dialog', { name: 'Formular wird geladen' })).toBeVisible();

  await answer(page, true);
  await expect(page.getByRole('dialog', { name: 'Geladener Dialog' })).toBeVisible();
  expect(await loads(page)).toBe(1);

  // The open modal hides the page from the accessibility tree; read the button after it closes.
  await page.keyboard.press('Escape');
  await expect(create).not.toHaveAttribute('aria-busy');
  expect(await page.evaluate(() => window.uiContractLazyDialog.menuLoads)).toBe(0);
});

test('an edit chosen while its form downloads shows a busy row, and only the latest choice opens', async ({
  page,
}) => {
  await openFixture(page);
  const first = page.getByRole('region', { name: 'Erste Zeile', includeHidden: true });
  const second = page.getByRole('region', { name: 'Zweite Zeile', includeHidden: true });
  await first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true }).click();
  expect(await page.evaluate(() => window.uiContractLazyDialog.menuLoads)).toBe(1);
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeDisabled();

  await page.keyboard.press('Escape');
  await second.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeEnabled();
  await expect(second.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractLazyDialog.menuLoads)).toBe(1);

  await page.evaluate(() => window.uiContractLazyDialog.answerMenu?.());
  await expect(page.getByRole('dialog', { name: 'Zweite Zeile bearbeiten' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('an edit chosen on a row of another dialog closes the earlier waiting open', async ({ page }) => {
  await openFixture(page);
  const first = page.getByRole('region', { name: 'Erste Zeile', includeHidden: true });
  const project = page.getByRole('region', { name: 'Projektzeile', includeHidden: true });
  await first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeDisabled();

  await page.keyboard.press('Escape');
  await project.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeEnabled();
  await expect(project.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeDisabled();

  await page.evaluate(() => window.uiContractLazyDialog.answerMenu?.());
  await page.evaluate(() => window.uiContractLazyDialog.answerOtherMenu?.());
  await expect(page.getByRole('dialog', { name: 'Projektzeile bearbeiten' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('opening a loaded dialog closes an edit still waiting for its download', async ({ page }) => {
  await openFixture(page);
  const create = page.getByRole('button', { name: 'Neu', includeHidden: true });
  const first = page.getByRole('region', { name: 'Erste Zeile', includeHidden: true });
  await create.hover();
  await answer(page, true);

  await first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await create.click();
  await expect(page.getByRole('dialog', { name: 'Geladener Dialog' })).toBeVisible();

  await page.evaluate(() => window.uiContractLazyDialog.answerMenu?.());
  await page.keyboard.press('Escape');
  await expect(first.getByRole('button', { name: 'Aktionen öffnen', includeHidden: true })).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a page that renders again keeps a dialog waiting that opened from a loaded one', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Verschachtelt' }).click();
  await page.getByRole('dialog', { name: 'Äußerer Dialog' }).getByRole('button', { name: 'Weiter' }).click();
  const waiting = page.getByRole('dialog', { name: 'Formular wird geladen' });
  await expect(waiting).toBeVisible();

  await page.evaluate(() => window.uiContractLazyDialog.renderPage?.());
  await expect(waiting).toBeVisible();
  await page.evaluate(() => window.uiContractLazyDialog.answerOtherMenu?.());
  await expect(page.getByRole('dialog', { name: 'Innerer Dialog' })).toBeVisible();
});

test('a failed download closes the open with an error, and the next open retries', async ({ page }) => {
  await openFixture(page);
  const create = page.getByRole('button', { name: 'Neu', includeHidden: true });
  await create.click();
  expect(await loads(page)).toBe(1);
  await answer(page, false);
  await expect(page.getByRole('alert')).toContainText('Das Formular konnte nicht geladen werden.');
  await expect(create).not.toHaveAttribute('aria-busy');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await create.click();
  expect(await loads(page)).toBe(2);
  await answer(page, true);
  await expect(page.getByRole('dialog', { name: 'Geladener Dialog' })).toBeVisible();
});

/** A manager's job page whose save the server refuses with a warning that cannot download. */
async function openWarnedJob(page: Page, warning: 'planning' | 'qualification'): Promise<void> {
  await openContractPage(page);
  await page.evaluate((value) => {
    window.uiContractFixture = 'warning-download';
    window.uiContractWarnings = { warning: value, offline: true, reasons: [] };
  }, warning);
  await loadContractBundle(page);
}

const reconnect = (page: Page) =>
  page.evaluate(() => {
    if (window.uiContractWarnings) window.uiContractWarnings.offline = false;
  });
const savedReasons = (page: Page) => page.evaluate(() => window.uiContractWarnings?.reasons);

const WARNINGS = [
  {
    warning: 'planning',
    title: 'Planungshinweise prüfen',
    confirm: 'Mit Begründung speichern',
  },
  {
    warning: 'qualification',
    title: 'Zuweisung prüfen',
    confirm: 'Trotz Hinweis zuweisen',
  },
] as const;

for (const { warning, title, confirm } of WARNINGS) {
  test(`a ${warning} warning that cannot download leaves the typed value unsaved in its field, and the next save asks`, async ({
    page,
  }) => {
    await openWarnedJob(page, warning);
    const field = page.getByRole('group', { name: 'Geschätzte Dauer' });
    await field.getByRole('button', { name: 'Geschätzte Dauer bearbeiten' }).click();
    await field.getByRole('textbox').fill('2,5');
    await field.getByRole('button', { name: 'Speichern' }).click();
    await expect(field.getByText('Die Änderung konnte nicht gespeichert werden.')).toBeVisible();
    await expect(field.getByRole('textbox')).toHaveValue('2,5');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await reconnect(page);
    await field.getByRole('button', { name: 'Speichern' }).click();
    const dialog = page.getByRole('dialog', { name: title });
    await dialog.getByRole('textbox', { name: 'Kurze Begründung' }).fill('Mit dem Team abgestimmt');
    await dialog.getByRole('button', { name: confirm }).click();
    await expect(field.getByRole('textbox')).toHaveCount(0);
    await expect(field).toContainText('2 Std. 30 Min.');
    expect(await savedReasons(page)).toEqual([null, null, 'Mit dem Team abgestimmt']);
  });

  test(`a ${warning} warning that cannot download keeps the chosen crew, and the next save asks`, async ({
    page,
  }) => {
    await openWarnedJob(page, warning);
    await page.getByRole('button', { name: 'Zuweisen' }).click();
    const assign = page.getByRole('dialog', { name: 'Mitarbeiter zuweisen' });
    await assign.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Jonas Weber' }).click();
    await assign.getByRole('heading', { name: 'Mitarbeiter zuweisen' }).click();
    await assign.getByRole('button', { name: 'Speichern' }).click();
    await expect(assign.getByText('Die Zuweisung konnte nicht gespeichert werden.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(assign).toContainText('1 Mitarbeiter');

    await reconnect(page);
    await assign.getByRole('button', { name: 'Speichern' }).click();
    const dialog = page.getByRole('dialog', { name: title });
    await dialog.getByRole('textbox', { name: 'Kurze Begründung' }).fill('Mit dem Team abgestimmt');
    await dialog.getByRole('button', { name: confirm }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await savedReasons(page)).toEqual([null, null, 'Mit dem Team abgestimmt']);
  });
}

for (const name of ['Urlaubsanträge', 'Freigaben', 'Verlauf', 'Zeitachse'])
  test(`the time area's „${name}“ loads on the retry once the signal is back, without a reload`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.uiContractLazySections = { signal: false, loads: 0 };
    });
    await openContractFixture(page, 'lazy-sections');
    const downloads = () => page.evaluate(() => window.uiContractLazySections.loads);
    const retry = page.getByRole('button', { name: 'Erneut versuchen' });
    await page.getByRole('button', { name }).click();
    await expect(page.getByRole('alert')).toContainText('Diese Seite konnte nicht geladen werden');
    expect(await downloads(), 'the failed section asks once, not in a loop').toBe(1);

    await retry.click();
    await expect.poll(downloads).toBe(2);
    await expect(retry).toBeEnabled();

    await page.evaluate(() => {
      window.uiContractLazySections.signal = true;
    });
    await retry.click();
    await expect(page.getByRole('main').getByText('Bereich geladen')).toBeVisible();
    expect(await downloads()).toBe(3);
  });
