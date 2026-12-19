import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The approval list reads its own review once (freshness contract, rule 8): the
// read after the review covers the review's echo, the two reviewed entries in one
// commit. Every other change still reads. The review stub writes REVIEW_STAMP
// (time-approval-boundaries.ts) on both entries.
const STAMP = '2026-10-02T08:00:00.123456+00:00';
const SAVE_COMMIT = '2026-10-02T08:00:00.180Z';
const REVIEWED = ['contract-session-in', 'contract-session-out'];

async function sessionReads(page: Page, count: number): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.uiContractTimeApprovals.sessionReads)).toBe(count);
}

/** The review's transaction as lab.office.time-approve receives it: both entries, one commit, in either order. */
async function emitOwnEcho(page: Page, ids: readonly string[] = REVIEWED): Promise<void> {
  await page.evaluate(
    ({ ids, stamp, commit }) => {
      for (const id of ids)
        window.calendarContract.emit('time_entries', { id, status: 'approved', updated_at: stamp }, commit);
    },
    { ids, stamp: STAMP, commit: SAVE_COMMIT },
  );
}

async function approve(page: Page): Promise<void> {
  await page.getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true }).click();
  await expectHeldWrite(page, 'review-entries');
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-02T08:00:00Z') });
  await page.clock.pauseAt(new Date('2026-10-02T08:00:01Z'));
  await openContractFixture(page, 'time-approval-echo');
  await expect(page.getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true })).toBeVisible();
  await sessionReads(page, 1);
});

test('the own review’s echo after its answer starts no second read', async ({ page }) => {
  await approve(page);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('Der Zeiteintrag wurde genehmigt.');
  await sessionReads(page, 2);
  await emitOwnEcho(page);
  await page.clock.runFor(1_000);
  await sessionReads(page, 2);
});

test('the own review’s echo starts no second read whichever entry arrives first', async ({ page }) => {
  await approve(page);
  await answerHeldWrite(page, null);
  await sessionReads(page, 2);
  // One UPDATE writes its rows in no promised order; the stub stamps the clock-in entry.
  await emitOwnEcho(page, [...REVIEWED].reverse());
  await page.clock.runFor(1_000);
  await sessionReads(page, 2);
});

test('the own review’s echo before its answer is read as before', async ({ page }) => {
  await approve(page);
  await emitOwnEcho(page);
  await page.clock.runFor(400);
  await sessionReads(page, 2);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('Der Zeiteintrag wurde genehmigt.');
  await sessionReads(page, 3);
  await page.clock.runFor(1_000);
  await sessionReads(page, 3);
});

test('a colleague’s approval of another entry in the same millisecond is still read', async ({ page }) => {
  await approve(page);
  await answerHeldWrite(page, null);
  await sessionReads(page, 2);
  await emitOwnEcho(page);
  await page.evaluate(
    (commit) =>
      window.calendarContract.emit(
        'time_entries',
        { id: 'colleague-entry', status: 'approved', updated_at: '2026-10-02T08:00:00.140011+00:00' },
        commit,
      ),
    SAVE_COMMIT,
  );
  await page.clock.runFor(400);
  await sessionReads(page, 3);
});

test('a later change to a reviewed entry is still read', async ({ page }) => {
  await approve(page);
  await answerHeldWrite(page, null);
  await sessionReads(page, 2);
  await emitOwnEcho(page);
  await page.evaluate(() =>
    window.calendarContract.emit(
      'time_entries',
      { id: 'contract-session-in', status: 'pending', updated_at: '2026-10-02T08:00:00.400000+00:00' },
      '2026-10-02T08:00:00.410Z',
    ),
  );
  await page.clock.runFor(400);
  await sessionReads(page, 3);
});
