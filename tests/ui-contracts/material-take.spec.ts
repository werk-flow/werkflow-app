import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

const sentTakes = (page: Page): Promise<unknown[]> =>
  page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));

test('a repeated empty take reveals the same immediate refusal on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 510 });
  await openContractFixture(page, 'material-take', { stylesheet: true });
  await page.getByRole('button', { name: 'Im Shop bestellen oder aus Lager entnehmen' }).click();
  await page.getByRole('menuitem', { name: 'Aus Lager entnehmen' }).click();
  const dialog = page.getByRole('dialog');
  const body = dialog.locator('[data-slot="dialog-body"]');
  const reason = dialog.getByRole('alert');
  const submit = dialog.getByRole('button', { name: 'Entnahme buchen' });
  await submit.click();
  await expect(reason).toBeInViewport({ ratio: 1 });
  await body.evaluate((element) => element.scrollTo(0, 0));
  await expect(reason).not.toBeInViewport();
  await submit.click();
  await expect(reason).toBeInViewport({ ratio: 1 });
});

test('a refused take on a phone shows the reason above the footer and focuses the amount', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openContractFixture(page, 'material-take', { stylesheet: true });
  await page.getByTestId('job-material-line').getByRole('button', { name: 'Entnahme buchen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Entnahme buchen' });
  const amount = dialog.getByRole('textbox', { name: 'Menge' });
  await amount.fill('21');
  const submit = dialog.getByRole('button', { name: 'Entnahme buchen' });
  await submit.click();
  await expectHeldWrite(page, 'take-job-material');
  await answerHeldWrite(page, 'stock_would_go_negative');
  const reason = dialog.getByRole('alert').filter({ hasText: 'Der Bestand' });
  await expect(reason).toBeInViewport({ ratio: 1 });
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  await expect(amount).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('alert')).toHaveCount(1);
  await expect(submit).toBeInViewport({ ratio: 1 });
  await amount.fill('2');
  await expect(reason).toHaveCount(0);
  await expect(amount).not.toHaveAttribute('aria-invalid', 'true');
});

/** The office replaced the line's article; the route refresh that waited for the dialog shows it. */
const showReplacedArticle = (page: Page): Promise<void> =>
  page.evaluate((event) => {
    window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((line) => ({
      ...line,
      itemId: 'contract-replacement-item',
      itemName: 'Kupferrohr 22 mm',
    }));
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);

// A take names the article its dialog shows, so the server can refuse a line
// that holds another one by now. The refusal keeps the dialog with the reason;
// the line then shows its current article, and a new opening takes that one.
test('a take sends the article it shows and a changed line shows the refusal, then the current article', async ({
  page,
}) => {
  await openContractFixture(page, 'material-take');
  // By test id: an open dialog hides `main` from the accessibility tree.
  const line = page.getByTestId('job-material-line');
  const dialog = page.getByRole('dialog', { name: 'Entnahme buchen', exact: true });
  const submit = dialog.getByRole('button', { name: 'Entnahme buchen', exact: true });

  await line.getByRole('button', { name: 'Entnahme buchen', exact: true }).click();
  await expect(dialog).toContainText('Kupferrohr 15 mm');
  await submit.click();
  await expectHeldWrite(page, 'take-job-material');
  await answerHeldWrite(page, 'line_changed');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Die Materialposition wurde inzwischen geändert. Schließe den Dialog, prüfe den Artikel und versuche es erneut.',
  );
  await expect(dialog).toContainText('Kupferrohr 15 mm');

  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await showReplacedArticle(page);
  await expect(line).toContainText('Kupferrohr 22 mm');
  await line.getByRole('button', { name: 'Entnahme buchen', exact: true }).click();
  await expect(dialog).toContainText('Kupferrohr 22 mm');
  await submit.click();
  await expectHeldWrite(page, 'take-job-material', 'take-job-material');

  expect(await sentTakes(page)).toMatchObject([
    { lineId: 'contract-planned-line', itemId: 'contract-item' },
    { lineId: 'contract-planned-line', itemId: 'contract-replacement-item' },
  ]);
});
