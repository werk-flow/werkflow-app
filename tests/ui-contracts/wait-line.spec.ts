import { expect, test, type Page } from '@playwright/test';
import { textInDom } from '../golden/support/steps/shared';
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

// Next keeps a page a person left mounted but hidden, so Back shows it with its state
// (hooks/use-server-action.ts, untilPageLeaves).
test.describe('a page shown again', () => {
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
  const leave = (page: Page) => button(page, 'Seite verlassen').click();
  const back = (page: Page) => button(page, 'Zurück zur Seite').click();

  test('a queued wait line shows away from the notice that replaced the first line, until its action ends', async ({
    page,
  }) => {
    const alert = page.getByRole('alert');
    await button(page, 'Vorgang A starten').click();
    await button(page, 'Vorgang B starten').click();
    await page.clock.runFor(5_200);
    await expect(alert).toHaveText('Vorgang A läuft …');
    await button(page, 'Hinweis anzeigen').press('Enter');
    await answer(page, 'A');
    await expect(alert).toHaveText('Erster Hinweis');

    await leave(page);
    await expect(alert).toHaveText('Vorgang B läuft …');
    await back(page);
    await expect(alert).toHaveText('Erster Hinweis');
    await answer(page, 'B');
    await page.clock.runFor(200);
    await expect(alert).toHaveText('Erster Hinweis');
    await leave(page);
    await expect(alert).toHaveCount(0);
  });

  test('a press that left the page stays pending until then, and is free again after Back', async ({
    page,
  }) => {
    await button(page, 'Öffnen').click();
    await answer(page, 'Öffnen');
    await page.clock.runFor(1_000);
    await expect(button(page, 'Öffnen')).toBeDisabled();
    await leave(page);
    await back(page);
    await expect(button(page, 'Öffnen')).toBeEnabled();
    await expect(textInDom(page, 'Der Aufrufer bekam eine Antwort.')).toHaveCount(0);

    // The next press counts from zero: pending again, and free only after its own Back.
    await button(page, 'Öffnen').click();
    await expect(button(page, 'Öffnen')).toBeDisabled();
    await answer(page, 'Öffnen');
    await leave(page);
    await back(page);
    await expect(button(page, 'Öffnen')).toBeEnabled();
  });

  test('a run without its answer stays pending after Back, also beside one that left', async ({ page }) => {
    await button(page, 'Vorgang C starten').click();
    await button(page, 'Öffnen und nebenbei speichern').click();
    await answer(page, 'Öffnen');
    await leave(page);
    await back(page);
    await page.clock.runFor(1_000);
    await expect(button(page, 'Vorgang C starten')).toBeDisabled();
    await expect(button(page, 'Öffnen')).toBeDisabled();
    await answer(page, 'Nebenbei');
    await expect(button(page, 'Öffnen')).toBeEnabled();
    await expect(button(page, 'Vorgang C starten')).toBeDisabled();
    await answer(page, 'C');
    await expect(button(page, 'Vorgang C starten')).toBeEnabled();
  });

  test('an answer or a settle read that arrives while the page is hidden ends its run', async ({ page }) => {
    await button(page, 'Vorgang C starten').click();
    await button(page, 'Speichern').click();
    await answer(page, 'Speichern');
    await expect(button(page, 'Speichern')).toBeDisabled();
    await leave(page);
    await answer(page, 'C');
    await answer(page, 'Nachlesen');
    await page.clock.runFor(1_000);
    await back(page);
    await expect(button(page, 'Vorgang C starten')).toBeEnabled();
    await expect(button(page, 'Speichern')).toBeEnabled();
  });
});
