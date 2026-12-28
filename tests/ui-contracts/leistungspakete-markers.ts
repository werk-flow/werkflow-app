import type { Page } from '@playwright/test';

/** A removal keeps its unconfirmed marker on the document, since no row remains. */
export function packageUnconfirmedLayer(page: Page) {
  return page.locator('html');
}

/** Both responsive rows exist in the fixture, but only one is visible. */
export function packageUnconfirmedRows(page: Page) {
  return page.locator('[data-row-id][data-unconfirmed]');
}

/** The visible row of the named record; a phone's row and its menu are one named group. */
export function catalogRow(page: Page, name: string) {
  return page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name, exact: true }), visible: true })
    .or(page.getByRole('group', { name, exact: true }));
}
