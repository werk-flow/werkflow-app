import { expect, test, type Page, type Route } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle } from './open-fixture';

// A live-view read that only a Realtime join catch-up asked for sends `x-werkflow-read:
// join-catch-up` (lib/realtime/read-cause.ts), so the lab's duplicate-read guard can tell it
// from a repeat. The tag changes no read: the same reads start at the same moments with it as
// without it. The first test holds on the source before the tag as well.

type Reads = { tags: string[]; held: Route[] };

async function openCounts(page: Page): Promise<Reads> {
  assertWorkspaceTestLock();
  const reads: Reads = { tags: [], held: [] };
  await page.route('**/api/attention-counts', async (route) => {
    reads.tags.push(route.request().headers()['x-werkflow-read'] ?? 'ohne');
    // The mount read waits for the spec, as a cold start's first read is still running at the join.
    if (reads.tags.length === 1) {
      reads.held.push(route);
      return;
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        counts: { actionableCount: reads.tags.length, approvalsCount: 0, unreadNotificationCount: 0 },
      }),
    });
  });
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'live-read-cause';
  });
  await loadContractBundle(page);
  return reads;
}

async function join(page: Page): Promise<void> {
  await page.evaluate(() => window.calendarContract.status('SUBSCRIBED'));
  await page.evaluate(() => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }));
}

/** Mount, join during the mount read, a row change, a reconnect, its rejoin, a long absence. */
async function liveReads(page: Page, reads: Reads): Promise<void> {
  const readCount = (count: number) => expect.poll(() => reads.tags.length).toBe(count);
  await readCount(1);
  await join(page);
  await page.clock.runFor(151);
  await readCount(1);
  await reads.held[0]?.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      success: true,
      counts: { actionableCount: 1, approvalsCount: 0, unreadNotificationCount: 0 },
    }),
  });
  // The join's read follows the mount read once it answered.
  await readCount(2);
  await expect(page.getByLabel('Offene Aufgaben')).toHaveText('2');

  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await page.clock.runFor(151);
  await readCount(3);
  await expect(page.getByLabel('Offene Aufgaben')).toHaveText('3');

  await page.evaluate(() =>
    window.calendarContract.system({ extension: 'postgres_changes', status: 'error' }),
  );
  await page.clock.runFor(151);
  await readCount(4);
  await expect(page.getByLabel('Offene Aufgaben')).toHaveText('4');
  await join(page);
  await page.clock.runFor(151);
  await readCount(5);
  await expect(page.getByLabel('Offene Aufgaben')).toHaveText('5');

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(40_000);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(151);
  await readCount(6);
  await expect(page.getByLabel('Offene Aufgaben')).toHaveText('6');
}

test('each catch-up and change starts the same reads at the same moments', async ({ page }) => {
  await liveReads(page, await openCounts(page));
});

test('only the reads a join alone asked for carry the join catch-up tag', async ({ page }) => {
  const reads = await openCounts(page);
  await liveReads(page, reads);
  expect(reads.tags).toEqual(['ohne', 'join-catch-up', 'ohne', 'ohne', 'join-catch-up', 'ohne']);
});

test('a count read whose connection broke is sent once more by itself', async ({ page }) => {
  const reads = await openCounts(page);
  await expect.poll(() => reads.held.length).toBe(1);
  await reads.held[0]?.abort('failed');
  await expect
    .poll(async () => {
      await page.clock.runFor(1_000);
      return reads.tags.length;
    })
    .toBe(2);
  await expect(page.getByLabel('Offene Aufgaben')).toHaveText('2');
});
