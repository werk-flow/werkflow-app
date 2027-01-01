import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle } from './open-fixture';

test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'owner-start';
  });
  await loadContractBundle(page);
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
});

test("a colleague's overdue callback and blocker name who is responsible, and Aufgaben opens without a promised number", async ({
  page,
}) => {
  const filled = page.getByTestId('owner-start-filled');
  for (const name of ['Rückruf zur Anfrage AN-2026-101 öffnen', /^Wiedervorlage für A-2026-401/])
    await expect(filled.getByRole('link', { name })).toContainText('Zuständig: Erika Musterfrau');
  // Aufgaben also lists the overdue callbacks that are not the owner's yet, so the link names no total.
  await expect(filled.getByRole('link', { name: 'Rückruf überfällig: in Aufgaben öffnen' })).toHaveAttribute(
    'href',
    '/aufgaben#aufgaben-callback',
  );
});

test('four handovers past their time count as four above the first three', async ({ page }) => {
  const handovers = page
    .getByTestId('owner-start-filled')
    .getByTestId('owner-start-attention-work-handover-tasks');
  await expect(handovers.getByRole('heading', { name: /^Übergaben prüfen\s*\(4\)$/ })).toBeVisible();
  await expect(handovers.getByRole('link', { name: /^Übergabe für / })).toHaveCount(3);
});

test('approvals show only how many wait for Admin, never a name or a date', async ({ page }) => {
  const filled = page.getByTestId('owner-start-filled');
  await expect(
    filled.getByRole('link', { name: '2 Zeitkorrekturen warten auf deine Freigabe: in Aufgaben öffnen' }),
  ).toHaveAttribute('href', '/aufgaben#aufgaben-time');
  await expect(
    filled.getByRole('link', { name: '1 Urlaubsantrag wartet auf deine Freigabe: in Aufgaben öffnen' }),
  ).toHaveAttribute('href', '/aufgaben#aufgaben-vacation');
  await expect(
    filled.getByRole('link', {
      name: '1 Kontolöschung wartet auf deine Entscheidung: in Aufgaben öffnen',
    }),
  ).toHaveAttribute('href', '/aufgaben#aufgaben-accountDeletion');
  await expect(filled.getByText('Max Mustermann', { exact: false })).toHaveCount(1);
  // The one name is the dispatch question's field worker; no approval row names a person or a day.
  await expect(
    filled.getByTestId('owner-start-attention-time-tasks').getByText('Max Mustermann'),
  ).toHaveCount(0);
  await expect(filled.getByText('21.12.2026', { exact: false })).toHaveCount(0);
});

test('with no exception the owner start says so, but only while its read is current', async ({ page }) => {
  await expect(
    page.getByTestId('owner-start-empty').getByText('Keine offenen Entscheidungen.'),
  ).toBeVisible();
  await expect(
    page.getByTestId('owner-start-attention-stale-empty').getByText('Keine offenen Entscheidungen.'),
  ).toHaveCount(0);
});

test('a failed or loading read shows its own state with a retry', async ({ page }) => {
  const failed = page.getByTestId('owner-start-attention-failed');
  await expect(
    failed.getByText('Was deine Entscheidung braucht, konnte nicht geladen werden', { exact: false }),
  ).toBeVisible();
  await expect(failed.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
  const loading = page.getByTestId('owner-start-attention-loading');
  await expect(loading.locator('[data-slot="skeleton"]')).not.toHaveCount(0);
  await expect(loading.getByText('Keine offenen Entscheidungen.')).toHaveCount(0);
});
