import { expect, type Page } from '@playwright/test';
import { LIVE_READ_PENDING_ATTRIBUTE, ROUTE_REFRESH_ATTRIBUTE } from '../../../lib/ui/route-refresh-signal';
import type { ShellSettle } from './acceptance-settle-plan';
import { realtimeSubscribed } from '../../golden/support/live';

/** Execute readiness before draining catch-up reads, with network idle only when the plan permits it. */
export async function executeShellSettle(
  settle: ShellSettle | null,
  waits: {
    subscribed: () => Promise<void>;
    databaseReady: () => Promise<void>;
    networkIdle: () => Promise<void>;
    liveMarkers: () => Promise<void>;
  },
): Promise<void> {
  if (settle === null) return;
  await waits.subscribed();
  await waits.databaseReady();
  if (settle === 'network-idle') await waits.networkIdle();
  await waits.liveMarkers();
}

/** Carries out one step of the shell settle plan; `null` waits for nothing. */
export async function settleShell(page: Page, settle: ShellSettle | null): Promise<void> {
  await executeShellSettle(settle, {
    subscribed: () => expect(realtimeSubscribed(page)).toBeAttached(),
    databaseReady: () =>
      expect(page.locator('html')).toHaveAttribute('data-realtime-postgres-state', 'ready'),
    networkIdle: () => page.waitForLoadState('networkidle'),
    liveMarkers: () =>
      expect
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
        .toBe(false),
  });
}
