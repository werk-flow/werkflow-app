import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

for (const role of ['employee', 'buero'] as const) {
  test(`${role} history at 375 px shows its entries when the corrections above them fail to load`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.holdHistory = true;
      window.correctionHistory = { total: 1, fail: true };
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await openContractFixture(page, `entry-history-${role}`, { stylesheet: true });
    const requests = page.getByRole('region', { name: 'Zeitkorrekturen', exact: true });
    const entries = page.getByRole('region', { name: 'Zeiteinträge', exact: true, includeHidden: true });
    await expect(requests.locator('[aria-busy=true]')).toBeVisible();
    await expect(entries).toBeHidden();
    await expect.poll(() => page.evaluate(() => typeof window.releaseHistory)).toBe('function');
    await page.evaluate(() => window.releaseHistory());
    await page.evaluate(() => window.releaseCorrections());
    await expect(requests).toContainText('Die Zeitkorrekturen konnten nicht geladen werden');
    const shown = entries.locator('[data-time-entry]').filter({ visible: true });
    await expect(shown).not.toHaveCount(0);

    // The entries stay while the retry reads and when it answers.
    await page.evaluate(() => {
      window.correctionHistory = { total: 1 };
      window.releaseCorrections = () => undefined;
    });
    const idle = await page.evaluateHandle(() => window.releaseCorrections);
    await requests.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await expect.poll(() => page.evaluate((held) => window.releaseCorrections !== held, idle)).toBe(true);
    await expect(shown).not.toHaveCount(0);
    await page.evaluate(() => window.releaseCorrections());
    await expect(requests.locator('[data-testid^="time-correction-"]')).toHaveCount(1);
    await expect(shown).not.toHaveCount(0);
  });

  test(`${role} history offers every action of each submitted correction beside its reason`, async ({
    page,
  }) => {
    const own = role === 'employee';
    await page.addInitScript(
      (submitted) => {
        window.correctionHistory = { total: 2, submitted };
      },
      own ? ('own' as const) : ('office' as const),
    );
    await page.setViewportSize({ width: 375, height: 812 });
    await openContractFixture(page, `entry-history-${role}`, { stylesheet: true });
    for (const id of ['history-1', 'history-2']) {
      const request = page.getByTestId(`time-correction-${id}`);
      await expect(request.getByText('Begründung:', { exact: false })).toBeVisible();
      await expect(request.getByRole('button')).toHaveText(
        own ? ['Zurückziehen'] : ['Kommentar', 'Rückfrage', 'Ablehnen', 'Freigeben'],
      );
    }
    if (!own) {
      await page.setViewportSize({ width: 768, height: 812 });
      const request = page.getByTestId('time-correction-history-1');
      for (const name of ['Kommentar', 'Rückfrage', 'Ablehnen', 'Freigeben'])
        await expect(request.getByRole('button', { name, exact: true })).toBeEnabled();
    }
  });
}
