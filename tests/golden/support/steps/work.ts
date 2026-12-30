// Two helpers that reviewed exception lists name under this path.
import { expect, type Locator, type Page } from '@playwright/test';

/** Proves no copy of the field work pack exists in the DOM. */
export async function expectNoFieldWorkPack(page: Page): Promise<void> {
  await expect(page.getByTestId('field-work-pack')).toHaveCount(0);
}

/**
 * A checklist row by its server id as the list shows it, unconfirmed state
 * included: for the first-frame feedback of a row action, never for a saved
 * result.
 */
export function jobInstructionRowAsShown(page: Page, rowId: string): Locator {
  return page
    .getByRole('main')
    .getByTestId('job-instruction-item')
    .and(page.locator(`[data-row-id="${rowId}"]`));
}
