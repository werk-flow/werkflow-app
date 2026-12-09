import type { Page } from '@playwright/test';

/** A removal keeps its unconfirmed marker on the document, since no row remains. */
export function packageUnconfirmedLayer(page: Page) {
  return page.locator('html');
}

/** Both responsive rows exist in the fixture, but only one is visible. */
export function packageUnconfirmedRows(page: Page) {
  return page.locator('[data-row-id][data-unconfirmed]');
}

/** The visible catalog row containing the named record. */
export function catalogRow(page: Page, name: string) {
  return page
    .locator('[data-row-id]')
    .filter({ has: page.getByRole('button', { name, exact: true }) })
    .filter({ visible: true });
}
