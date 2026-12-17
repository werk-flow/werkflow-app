import { expect, type Page } from '@playwright/test';
import { hydrated, pressKey, settled } from './interaction';

function planReadFailure(page: Page) {
  return page.getByRole('alert').filter({ hasText: 'Die Wartungspläne konnten nicht geladen werden' });
}

/** A missing fixture revision fails only the plan region, while the office keeps its facts. */
export async function openFailedContractPlans(page: Page, coverageNumber: string): Promise<void> {
  await page.goto(`/service/wartung/vertraege/${encodeURIComponent(coverageNumber)}`);
  await expect(
    page.getByRole('heading', { name: `Wartungsvertrag ${coverageNumber}`, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hausverwaltung Lindenhof GmbH', exact: true })).toBeVisible();
  await expect(planReadFailure(page)).toBeVisible();
  await hydrated(page);
}

async function retryPlansWithKeyboard(page: Page): Promise<void> {
  const response = page.waitForResponse(
    (response) =>
      response.request().headers()['rsc'] === '1' &&
      new URL(response.url()).pathname === new URL(page.url()).pathname,
  );
  await pressKey(page, 'Enter', {
    into: planReadFailure(page).getByRole('button', { name: 'Erneut versuchen', exact: true }),
  });
  await response;
  await settled(page);
}

/** Tab follows reading order; Enter performs a real retry even when the read still fails. */
export async function checkContractRetryKeyboard(page: Page): Promise<void> {
  await settled(page);
  await page.getByRole('link', { name: 'Zur Wartung', exact: true }).focus();
  await pressKey(page, 'Tab');
  await expect(page.getByRole('link', { name: 'Hausverwaltung Lindenhof GmbH', exact: true })).toBeFocused();
  await pressKey(page, 'Tab');
  await expect(
    planReadFailure(page).getByRole('button', { name: 'Erneut versuchen', exact: true }),
  ).toBeFocused();
  await retryPlansWithKeyboard(page);
  await expect(planReadFailure(page)).toBeVisible();
}

/** With live delivery held, only the user's retry can replace the failed region with its plans. */
export async function recoverContractPlans(page: Page): Promise<void> {
  await retryPlansWithKeyboard(page);
  await expect(planReadFailure(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Lindenhof 1', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lindenhof 2', exact: true })).toBeVisible();
  await expect(page.getByText('Alle 6 Monate', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Alle 12 Monate', { exact: true }).filter({ visible: true })).toBeVisible();
}
