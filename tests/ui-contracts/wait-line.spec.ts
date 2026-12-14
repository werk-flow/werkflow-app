import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

async function answer(page: Page, name: string): Promise<void> {
  await page.evaluate((action) => window.uiContractWaitLine.answers[action]?.(), name);
}

test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await openContractFixture(page, 'wait-line');
});

test('an action that answers within about four seconds shows no wait line', async ({ page }) => {
  await page.getByRole('button', { name: 'Vorgang A starten' }).click();
  await page.clock.runFor(4_000);
  await answer(page, 'A');
  await page.clock.runFor(1_000);
  await expect(page.getByRole('button', { name: 'Vorgang A starten' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('past five seconds the line says what runs, and a second slow action shows its line after the first', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Vorgang A starten' }).click();
  await page.getByRole('button', { name: 'Vorgang B starten' }).click();
  await page.clock.runFor(4_000);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.clock.runFor(1_200);
  await expect(page.getByRole('alert')).toHaveText('Vorgang A läuft …');

  // A answers: its line leaves at once, and B, still running, takes the place.
  await answer(page, 'A');
  await page.clock.runFor(200);
  await expect(page.getByRole('alert')).toHaveText('Vorgang B läuft …');

  await answer(page, 'B');
  await page.clock.runFor(200);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
