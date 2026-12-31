import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

// The WerkFlow KI panel of a job page (werk-flow/werkflow-planning#540) is the
// chat of `/ki`.

test('the job sheet hides its task while someone types', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'ki-panel', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractKiReadsFail = 'not_found';
  });
  await page.getByRole('button', { name: 'Panel öffnen' }).click();
  const panel = page.getByRole('dialog', { name: 'WerkFlow KI', exact: true });
  await expect(panel.locator('[data-pattern-region="header"]')).toContainText(
    'Deine Fragen beziehen sich auf diesen Auftrag.',
  );
  const task = panel.locator('[data-pattern-region="conversation"]').getByRole('button', {
    name: 'Fasse diesen Auftrag zusammen.',
  });
  await expect(task).toBeVisible();
  const input = panel
    .locator('[data-pattern-region="composer"]')
    .getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });
  await input.fill('Wo ist die Baustelle?');
  await expect(task).toHaveCount(0);
  await input.clear();
  await expect(task).toBeVisible();
  expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toEqual([]);
});
