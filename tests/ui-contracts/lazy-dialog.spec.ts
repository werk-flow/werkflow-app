import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle, openContractFixture } from './open-fixture';

async function openFixture(page: Page): Promise<void> {
  assertWorkspaceTestLock();
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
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

for (const { way, inside } of [
  { way: 'nobody touched', inside: false },
  { way: 'the Tab key moved into', inside: true },
]) {
  test(`closing a form that replaced a loading window ${way} focuses the button that opened it`, async ({
    page,
  }) => {
    await openFixture(page);
    const create = page.getByRole('button', { name: 'Neu', includeHidden: true });
    await create.focus();
    await page.keyboard.press('Enter');
    const loading = page.getByRole('dialog', { name: 'Formular wird geladen' });
    await expect(loading).toBeVisible();
    if (inside) {
      await page.keyboard.press('Tab');
      await expect(loading.getByRole('button', { name: 'Schließen' })).toBeFocused();
    }

    await answer(page, true);
    const loaded = page.getByRole('dialog', { name: 'Geladener Dialog' });
    await expect(loaded).toBeVisible();
    await expect(loading).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(loaded).toHaveCount(0);
    await expect(create).toBeFocused();
  });
}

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
