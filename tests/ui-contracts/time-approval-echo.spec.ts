import { expect, test, type Page } from '@playwright/test';
import { LIVE_TARGET_MS } from '@/lib/testing/responsiveness-tolerance';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { addSecondSession } from './time-approval-support';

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

/** The review's transaction as lab.office.time-approve receives it: both entries, one commit. */
async function emitOwnEcho(page: Page): Promise<void> {
  await page.evaluate(
    ({ ids, stamp, commit }) => {
      for (const id of ids)
        window.calendarContract.emit('time_entries', { id, status: 'approved', updated_at: stamp }, commit);
    },
    { ids: REVIEWED, stamp: STAMP, commit: SAVE_COMMIT },
  );
}

async function changeReviewedEntry(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.calendarContract.emit(
      'time_entries',
      { id: 'contract-session-in', status: 'pending', updated_at: '2026-10-02T08:00:00.400000+00:00' },
      '2026-10-02T08:00:00.410Z',
    ),
  );
}

async function approve(page: Page): Promise<void> {
  await page
    .getByTestId('pending-session-contract-session-in')
    .getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true })
    .click();
  await expectHeldWrite(page, 'review-entries');
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-02T08:00:00Z') });
  await page.clock.pauseAt(new Date('2026-10-02T08:00:01Z'));
  await openContractFixture(page, 'time-approval-echo');
  await expect(page.getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true })).toBeVisible();
  await sessionReads(page, 1);
});

// The answer can arrive during the hold or during the debounce that follows it.
for (const answerAt of [400, 1_050]) {
  test(`an early echo costs no extra read when the review answers at ${answerAt} ms`, async ({ page }) => {
    await approve(page);
    await emitOwnEcho(page);
    await page.clock.runFor(answerAt);
    await sessionReads(page, 1);
    await answerHeldWrite(page, null);
    await expect(page.getByRole('alert')).toContainText('Der Zeiteintrag wurde genehmigt.');
    await page.clock.runFor(1_000);
    await sessionReads(page, 2);
  });
}

test('the own review’s echo after its answer starts no second read', async ({ page }) => {
  await approve(page);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('Der Zeiteintrag wurde genehmigt.');
  await sessionReads(page, 2);
  await emitOwnEcho(page);
  await page.clock.runFor(1_000);
  await sessionReads(page, 2);
});

test('a held review echo triggers a read by the live deadline without an answer', async ({ page }) => {
  await approve(page);
  await emitOwnEcho(page);
  const pendingAt = 400;
  await page.clock.runFor(pendingAt);
  await sessionReads(page, 1);
  await page.clock.runFor(LIVE_TARGET_MS - pendingAt);
  await sessionReads(page, 2);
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
  await changeReviewedEntry(page);
  await page.clock.runFor(400);
  await sessionReads(page, 3);
});

test('a colleague’s change to a reviewed entry before the answer still gets its own read', async ({
  page,
}) => {
  await approve(page);
  await emitOwnEcho(page);
  await changeReviewedEntry(page);
  // Both events reach the debounce before the answer. Only one belongs to this save.
  await page.clock.runFor(1_050);
  await answerHeldWrite(page, null);
  await sessionReads(page, 2);
  await page.clock.runFor(400);
  await sessionReads(page, 3);
});

test('a refusal releases a waiting change and stops holding later changes', async ({ page }) => {
  await approve(page);
  await emitOwnEcho(page);
  await answerHeldWrite(page, 'entry_not_pending');
  await sessionReads(page, 2);
  await page.clock.runFor(400);
  await sessionReads(page, 3);
  await changeReviewedEntry(page);
  await page.clock.runFor(400);
  await sessionReads(page, 4);
});

test('a second approval preserves a colleague’s queued read even if neither answer arrives', async ({
  page,
}) => {
  await addSecondSession(page);
  await sessionReads(page, 2);
  await approve(page);
  await changeReviewedEntry(page);
  // The hold expires before the second press, but the shared debounce has not fired yet.
  const secondPress = 1_050;
  await page.clock.runFor(secondPress);
  await sessionReads(page, 2);
  await page.getByTitle('Genehmigen - Eintrag bleibt erhalten', { exact: true }).click();
  await expectHeldWrite(page, 'review-entries', 'review-entries');
  await page.clock.runFor(LIVE_TARGET_MS - secondPress);
  await sessionReads(page, 3);
  await emitOwnEcho(page);
  await page.clock.runFor(400);
  await sessionReads(page, 4);
});
