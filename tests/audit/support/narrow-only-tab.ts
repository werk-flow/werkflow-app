import type { Locator, Page } from '@playwright/test';

/** The width from which a narrow-only pane switch gives way to its panes side by side (`xl`). */
export const NARROW_ONLY_HIDDEN_FROM = 1280;

/**
 * An in-page tab by its value when it belongs to a pane switch that only narrow
 * screens show (`data-narrow-only`, the office's start page); empty for any other tab.
 */
export function narrowOnlyTab(scope: Page | Locator, value: string): Locator {
  return scope.locator(`[data-narrow-only] [data-slot="tabs-trigger"][data-value="${value}"]`);
}
