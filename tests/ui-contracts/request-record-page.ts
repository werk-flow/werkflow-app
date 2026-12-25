import type { Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

/** Opens the page of one request whose caller is no customer yet. */
export async function openRequest(page: Page, options: { stylesheet?: boolean } = {}): Promise<void> {
  await openContractFixture(page, 'request-record', { heading: 'Heizung fällt aus', ...options });
}

/** Reads the open request again, as a live update does; `answer` is what that read brings. */
export async function refreshRequest(page: Page, answer: Window['uiContractRequestRead']): Promise<void> {
  await page.evaluate((next) => {
    window.uiContractRequestRead = next;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, answer);
}
