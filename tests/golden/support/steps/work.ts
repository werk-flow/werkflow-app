// One whole-page absence check, which eslint-rules/visible-page-lookup-ratchet.json lists under this path.
import { expect, type Page } from '@playwright/test';

/** Proves no copy of the field work pack exists in the DOM. */
export async function expectNoFieldWorkPack(page: Page): Promise<void> {
  await expect(page.getByTestId('field-work-pack')).toHaveCount(0);
}
