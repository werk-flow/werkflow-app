import type { Locator, Page } from '@playwright/test';

/** The heading of the employee's stock view, which carries the field worker's name for it. */
export function inventoryPageHeading(page: Page): Locator {
  return page.getByRole('heading', { name: 'Lager', exact: true });
}

/** The office-only stock count opener, absent from the employee view. */
export function countStockButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Zählen', exact: true });
}
