import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle } from './open-fixture';

test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'options';
  });
  await loadContractBundle(page);
});

test('global choices load another page and preserve selection through another search', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Kunden' }).click();
  await page.clock.runFor(1);
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [{ value: 'first', label: 'Erster Kunde' }], [], true),
  );
  await page.getByRole('button', { name: 'Weitere Ergebnisse laden' }).click();
  await page.clock.runFor(1);
  await expect.poll(() => page.evaluate(() => window.optionContract.requests[1]?.offset)).toBe(50);
  await page.evaluate(() =>
    window.optionContract.resolve(1, [{ value: 'second', label: 'Kunde außerhalb der Listenseite' }]),
  );
  await page.getByRole('option', { name: 'Kunde außerhalb der Listenseite' }).click();
  await expect(page.getByLabel('Auswahl')).toHaveText('second');
  await page.getByRole('textbox', { name: 'Suchen…' }).fill('anderer');
  await page.clock.runFor(151);
  const index = await page.evaluate(() => window.optionContract.requests.length - 1);
  expect(await page.evaluate((index) => window.optionContract.requests[index]?.selectedIds, index)).toEqual([
    'second',
  ]);
  await page.evaluate(
    (index) =>
      window.optionContract.resolve(
        index,
        [],
        [{ value: 'second', label: 'Kunde außerhalb der Listenseite' }],
      ),
    index,
  );
  await expect(page.getByLabel('Auswahl')).toHaveText('second');
});

test('at 375 px the open customer list grows each row to show its full name and description', async ({
  page,
}) => {
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run the styled contracts through test:ui.');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addStyleTag({ path: css });
  await page.getByRole('combobox', { name: 'Kunden' }).click();
  await page.clock.runFor(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [
      { value: 'short', label: 'Muster GmbH', description: 'Berlin' },
      {
        value: 'long',
        label: 'Wohnungsbaugenossenschaft Musterstadt und Umgebung eG',
        description: 'Abteilung für Heizungsmodernisierung und Trinkwasserversorgung',
      },
    ]),
  );
  const short = await page.getByRole('option', { name: /Muster GmbH/ }).evaluate((row) => row.clientHeight);
  const long = page.getByRole('option', { name: /Wohnungsbaugenossenschaft.*Trinkwasserversorgung/ });
  expect(
    await long.evaluate(
      (row, height) => ({
        taller: row.clientHeight > height,
        clipped: Array.from(row.querySelectorAll('p')).some(
          (line) => line.scrollWidth > line.clientWidth || line.scrollHeight > line.clientHeight,
        ),
      }),
      short,
    ),
  ).toEqual({ taller: true, clipped: false });
});

test('obsolete search and old organization responses cannot replace current choices', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Kunden' }).click();
  await page.clock.runFor(1);
  await page.getByRole('textbox', { name: 'Suchen…' }).fill('neu');
  await page.clock.runFor(151);
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(2);
  await page.evaluate(() => window.optionContract.resolve(1, [{ value: 'new', label: 'Neuer Kunde' }]));
  await page.evaluate(() => window.optionContract.resolve(0, [{ value: 'old', label: 'Alter Kunde' }]));
  await expect(page.getByRole('option', { name: 'Neuer Kunde' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  await page.clock.runFor(151);
  await page.getByRole('combobox', { name: 'Kunden' }).click();
  await page.clock.runFor(1);
  await expect(page.getByRole('option', { name: 'Neuer Kunde' })).toHaveCount(0);
});

test('opening the picker reads the first page at once and a failed page offers a retry', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Kunden' }).click();
  // Feedback in the first frame, before any answer.
  await expect(page.getByRole('listbox').locator('..').getByRole('status')).toHaveText(
    'Auswahl wird geladen…',
  );
  await page.clock.runFor(1);
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  expect(await page.evaluate(() => window.optionContract.requests[0]?.query)).toBe('');
  await page.evaluate(() => window.optionContract.fail(0));
  await expect(page.getByRole('alert')).toHaveText('Die Auswahl konnte nicht geladen werden.');
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await page.clock.runFor(1);
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(2);
  await page.evaluate(() => window.optionContract.resolve(1, [{ value: 'first', label: 'Erster Kunde' }]));
  await expect(page.getByRole('option', { name: 'Erster Kunde' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
