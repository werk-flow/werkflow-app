import type { Locator, Page } from '@playwright/test';

/** The rows of the time-account lists that hold a text: a person, or what an open request says. */
export const timeAccountRow = (page: Page, text: string): Locator =>
  page.locator('[data-slot="list-row"]').filter({ hasText: text });
