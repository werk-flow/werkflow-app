import type { Locator, Page } from '@playwright/test';

/** The shared inventory page heading on the employee's stock view. */
export function inventoryPageHeading(page: Page): Locator {
  return page.getByRole('heading', { name: 'Inventar', exact: true });
}

/** The office-only stock count opener, absent from the employee view. */
export function countStockButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Zählen', exact: true });
}
