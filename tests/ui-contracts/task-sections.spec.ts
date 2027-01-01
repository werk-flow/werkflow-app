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

test('an account deletion names who asked and when, and opens their personnel record', async ({ page }) => {
  await expect(
    page.getByTestId('attention-account-deletion-tasks').getByRole('link', {
      name: 'Personalakte von Erika Musterfrau öffnen, Löschung angefragt am 05.10.2026',
      exact: true,
    }),
  ).toHaveAttribute('href', '/mitarbeiter/00000000-0000-4000-8000-000000000012');
});
