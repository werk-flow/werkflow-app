import { expect, test, type Locator, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

// The review of a submitted Arbeitsnachweis is offered only where the server's
// detail says this viewer may review it. An office member who may not still
// has every other step of the panel.

async function openSubmittedReport(page: Page, canReview: boolean): Promise<Locator> {
  await page.addInitScript((answer) => {
    window.uiContractWorkArtifactViewer = 'admin';
    window.uiContractSubmittedReport = { canReview: answer };
  }, canReview);
  await openContractFixture(page, 'work-artifact-customer-decision');
  await page.getByRole('button', { name: /Wartung Heizung/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Wartung Heizung', exact: true });
  await expect(dialog.getByRole('button', { name: 'Neue Version' })).toBeVisible();
  return dialog;
}

const REVIEW_BUTTONS = ['Intern freigeben', 'Korrektur anfordern', 'Ablehnen'] as const;

test('an office member who may not review the Arbeitsnachweis is offered no review step', async ({
  page,
}) => {
  const dialog = await openSubmittedReport(page, false);
  for (const name of REVIEW_BUTTONS) await expect(dialog.getByRole('button', { name })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Prüfung zurückziehen' })).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Begründung für Ungültigkeit' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Ungültig setzen' })).toBeVisible();
});

test('the reviewer is offered to approve, send back and reject', async ({ page }) => {
  const dialog = await openSubmittedReport(page, true);
  for (const name of REVIEW_BUTTONS) await expect(dialog.getByRole('button', { name })).toBeVisible();
});
