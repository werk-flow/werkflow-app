import type { Locator } from '@playwright/test';

/** The first placeholder has no preceding divider. Its icon comes first, its title second. */
export function firstLoadingRow(rows: Locator) {
  const row = rows.first();
  return { row, label: row.locator('[data-slot="skeleton"]').nth(1) };
}
