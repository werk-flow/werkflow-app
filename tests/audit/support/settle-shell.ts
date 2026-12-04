import { expect, type Page } from '@playwright/test';
import { LIVE_READ_PENDING_ATTRIBUTE, ROUTE_REFRESH_ATTRIBUTE } from '../../../lib/ui/route-refresh-signal';
import type { ShellSettle } from './acceptance-settle-plan';
import { settleLiveShell } from './performance-steps';

/** Carries out one step of the shell settle plan; `null` waits for nothing. */
export async function settleShell(page: Page, settle: ShellSettle | null): Promise<void> {
  if (settle === 'network-idle') await settleLiveShell(page);
  else if (settle === 'live-markers')
    await expect
      .poll(
        () =>
          page
            .locator('html')
            .evaluate(
              (html, markers) => markers.some((marker) => html.hasAttribute(marker)),
              [LIVE_READ_PENDING_ATTRIBUTE, ROUTE_REFRESH_ATTRIBUTE],
            ),
        { message: 'no live read or route refresh is queued or running' },
      )
      .toBe(false);
}
