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
    window.uiContractFixture = 'task-sections';
  });
  await loadContractBundle(page);
});

test('the handover backlog shows its three oldest rows and opens the rest on „Alle anzeigen“', async ({
  page,
}) => {
  const section = page.getByTestId('attention-work-handover-tasks');
  const rows = section.getByRole('link');
  // Oldest first: the three preview rows, then the rest behind the toggle.
  await expect(rows).toContainText(['A-2026-001', 'A-2026-002', 'A-2026-003']);
  await expect(rows).toHaveCount(3);
  await expect(section.getByText('Die 3 ältesten von 5')).toBeVisible();

  const toggle = section.getByRole('button', { name: 'Alle anzeigen' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(rows).toContainText(['A-2026-001', 'A-2026-002', 'A-2026-003', 'A-2026-004', 'A-2026-005']);
  await expect(rows).toHaveCount(5);
  const collapse = section.getByRole('button', { name: 'Weniger anzeigen' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');

  await collapse.click();
  await expect(rows).toHaveCount(3);
  await expect(section.getByRole('button', { name: 'Alle anzeigen' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('an account deletion names who asked and when, and opens their personnel record', async ({ page }) => {
  await expect(
    page.getByTestId('attention-account-deletion-tasks').getByRole('link', {
      name: 'Personalakte von Erika Musterfrau öffnen, Löschung angefragt am 05.10.2026',
      exact: true,
    }),
  ).toHaveAttribute('href', '/mitarbeiter/00000000-0000-4000-8000-000000000012');
});
