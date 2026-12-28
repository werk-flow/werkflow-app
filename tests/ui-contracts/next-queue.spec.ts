import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle } from './open-fixture';

for (const navigate of [false, true]) {
  test(`Next starts the queued refresh before the action result on ${navigate ? 'Back' : 'a streamed route'}`, async ({
    page,
  }) => {
    assertWorkspaceTestLock();
    await page.route('http://localhost/auftrag', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<script>window.process={env:{}}</script><body></body>',
      }),
    );
    await page.goto('http://localhost/auftrag');
    await loadContractBundle(page, 'next-queue');
    const press = (name: string) => page.getByRole('button', { name }).click();
    await press('Speichern');
    await expect(page).toHaveTitle('POST');
    await press(navigate ? 'Zurück' : 'Seite');
    await expect(page).toHaveTitle(navigate ? 'POST refresh GET /zurueck' : 'POST refresh GET /auftrag');
    if (!navigate) {
      await press('Ergebnis');
      await expect(page).toHaveTitle('POST refresh GET /auftrag Ergebnis');
    }
  });
}
