import { expect, test, type Page } from '@playwright/test';
import { timeInput } from '../golden/support/steps/shared';
import { MAX_TIMELINE_ROWS } from '@/lib/time-corrections/timeline';
import type { PlannedVisitsAnswer } from './correction-timeline-boundaries';
import { openContractFixture } from './open-fixture';

// A forgotten day's timeline starts from the planned visits of its person and
// day. While the visits of a newly chosen person load, the rows of the
// previous person never stand for the new one: nothing a save would send.

/** Answer the newest read first so an abandoned day can still answer late. */
async function answerPlannedVisits(page: Page, answer: PlannedVisitsAnswer): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => window.uiContractPlannedVisits.answers.length))
    .toBeGreaterThan(0);
  await page.evaluate((value) => {
    const resolve = window.uiContractPlannedVisits.answers.pop();
    if (!resolve) throw new Error('No planned-visit read is held open.');
    resolve(value);
  }, answer);
}

const visitOfPersonA: PlannedVisitsAnswer = {
  success: true,
  visits: [
    {
      jobId: '00000000-0000-4000-8000-000000000153',
      startAt: '2026-10-26T06:00:00.000Z',
      endAt: '2026-10-26T14:30:00.000Z',
    },
  ],
};

test('the planned visit prefills the timeline, and another person never inherits it while their visits load', async ({
  page,
}) => {
  await openContractFixture(page, 'correction-timeline');
  const timeline = page.getByRole('region', { name: 'Ablauf des Tages' });
  const check = page.getByRole('button', { name: 'Prüfen', exact: true });
  const result = page.getByRole('status', { name: 'Prüfergebnis' });
  await answerPlannedVisits(page, visitOfPersonA);
  await expect(timeline).toHaveAttribute('aria-busy', 'false');
  await expect(timeline.getByText('Tätigkeit 1')).toBeVisible();
  // Person A's visit, 07:00 to 15:30 Berlin, stands in the first row.
  const from = timeInput(timeline, 'Von');
  const to = timeInput(timeline, 'Bis');
  await expect(from).toHaveValue(/^\s*07\s*:\s*00\s*$/);
  await expect(to).toHaveValue(/^\s*15\s*:\s*30\s*$/);
  // The host offers no job names, so the selected job shows its id.
  const job = timeline.getByRole('combobox', { name: 'Auftrag der Tätigkeit 1' });
  await expect(job).toContainText('000000000153');
  await check.click();
  await expect(result).toHaveText('1 Tätigkeiten');
  // The job picker asks for the jobs of the person whose time is added, so it marks theirs.
  await expect
    .poll(() => page.evaluate(() => window.optionContract.requests.map((request) => request.subjectUserId)))
    .toEqual(['contract-user-a']);

  await page.getByRole('button', { name: 'Andere Person', exact: true }).click();
  await expect(timeline).toHaveAttribute('aria-busy', 'true');
  // The read shows at the timeline, not only to assistive tech.
  const loading = timeline.getByText('Geplante Einsätze werden geladen …');
  await expect(loading).toBeVisible();
  // Person B never sees person A's job or times while B's visits load.
  await expect(from).not.toHaveValue(/07/);
  await expect(to).not.toHaveValue(/15/);
  await expect(job).not.toContainText('000000000153');
  await check.click();
  await expect(result).toHaveText('unvollständig');

  await answerPlannedVisits(page, { success: false, error: 'load_failed' });
  await expect(timeline).toHaveAttribute('aria-busy', 'false');
  await expect(loading).toHaveCount(0);
  // Nor after B's read failed.
  await expect(from).not.toHaveValue(/07/);
  await expect(to).not.toHaveValue(/15/);
  await expect(job).not.toContainText('000000000153');
  await expect(timeline.getByText('Die geplanten Einsätze konnten nicht geladen werden')).toBeVisible();
  await check.click();
  await expect(result).toHaveText('unvollständig');
  expect(await page.evaluate(() => window.uiContractPlannedVisits.calls)).toEqual([
    {
      organizationId: 'contract-organization',
      localDate: '2026-10-26',
      employeeRecordId: 'contract-person-a',
    },
    {
      organizationId: 'contract-organization',
      localDate: '2026-10-26',
      employeeRecordId: 'contract-person-b',
    },
  ]);
});

test('the last possible activity takes „Tätigkeit hinzufügen“ away and keeps the focus in the timeline', async ({
  page,
}) => {
  await openContractFixture(page, 'correction-timeline');
  const timeline = page.getByRole('region', { name: 'Ablauf des Tages' });
  await answerPlannedVisits(page, visitOfPersonA);
  const add = timeline.getByRole('button', { name: 'Tätigkeit hinzufügen', exact: true });
  for (let count = 2; count <= MAX_TIMELINE_ROWS; count += 1) {
    await add.press('Enter');
    await expect(timeline.getByRole('listitem')).toHaveCount(count);
  }
  await expect(add).toHaveCount(0);
  await expect(timeline.locator(':focus')).toHaveCount(1);
});

test("an edited timeline keeps its edits for another person but drops the previous person's untouched visits", async ({
  page,
}) => {
  await openContractFixture(page, 'correction-timeline');
  const timeline = page.getByRole('region', { name: 'Ablauf des Tages' });
  await answerPlannedVisits(page, {
    success: true,
    visits: [
      {
        jobId: '00000000-0000-4000-8000-000000000153',
        startAt: '2026-10-26T06:00:00.000Z',
        endAt: '2026-10-26T10:00:00.000Z',
      },
      {
        jobId: '00000000-0000-4000-8000-000000000154',
        startAt: '2026-10-26T11:00:00.000Z',
        endAt: '2026-10-26T14:30:00.000Z',
      },
    ],
  });
  await expect(timeline.getByText('Tätigkeit 2')).toBeVisible();
  // Splitting the first visit around a break edits it; the second stays as prefilled.
  await timeline
    .getByRole('listitem')
    .filter({ hasText: 'Tätigkeit 1' })
    .getByRole('button', { name: 'Pause einfügen' })
    .click();
  await expect(timeline.getByText('Tätigkeit 4')).toBeVisible();

  await page.getByRole('button', { name: 'Andere Person', exact: true }).click();

  // The edited visit and its break stay; person A's untouched second visit leaves.
  await expect(timeline.getByText('Tätigkeit 3')).toBeVisible();
  await expect(timeline.getByText('Tätigkeit 4')).toHaveCount(0);
  await expect(timeline).not.toContainText('000000000154');
  await expect(timeline).toContainText('000000000153');
});

test('returning to a day waits for its new visits and keeps the settled time field mounted', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-27T11:00:00Z'));
  await openContractFixture(page, 'manual-entry', { stylesheet: true });
  await page.getByRole('button', { name: 'Zeit nachtragen', exact: true }).click();
  const day = page.getByRole('group', { name: 'Datum' });
  const timeline = page.getByRole('region', { name: 'Ablauf des Tages' });
  const from = timeInput(timeline, 'Von');
  await day.press('ArrowDown');
  await answerPlannedVisits(page, visitOfPersonA);
  await expect(timeline).toHaveAttribute('aria-busy', 'false');

  await day.press('ArrowDown');
  await expect(timeline).toHaveAttribute('aria-busy', 'true');
  await day.press('ArrowUp');
  await expect
    .poll(() => page.evaluate(() => window.uiContractPlannedVisits.calls))
    .toMatchObject([{ localDate: '2026-10-26' }, { localDate: '2026-10-25' }, { localDate: '2026-10-26' }]);
  expect(await timeline.getAttribute('aria-busy')).toBe('true');

  await answerPlannedVisits(page, visitOfPersonA);
  await expect(timeline).toHaveAttribute('aria-busy', 'false');
  const settled = await from.elementHandle();
  await from.focus();
  await answerPlannedVisits(page, { success: true, visits: [] });
  await expect(from).toHaveValue('07:00');
  await expect(from).toBeFocused();
  expect(await from.evaluate((field, original) => field === original, settled)).toBe(true);
});

test('an activity that leaves hands the focus to the list instead of the page', async ({ page }) => {
  await openContractFixture(page, 'correction-timeline', { stylesheet: true });
  const timeline = page.getByRole('region', { name: 'Ablauf des Tages' });
  await answerPlannedVisits(page, visitOfPersonA);
  await timeline.getByRole('button', { name: 'Pause einfügen' }).press('Enter');
  const activity = timeline.getByRole('listitem').filter({ hasText: 'Tätigkeit 1' });
  await expect(activity).toBeFocused();
  await expect(activity).toHaveCSS('outline-style', 'solid');
  await timeline.getByRole('button', { name: 'Tätigkeit 2 entfernen' }).press('Enter');
  await expect(timeline.getByRole('list')).toBeFocused();
  await expect(timeline.getByRole('list')).toHaveCSS('outline-style', 'solid');
  await expect(timeline.getByText('Tätigkeit 3')).toHaveCount(0);
});
