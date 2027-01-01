import { expect, test, type Page } from '@playwright/test';
import { REALTIME_DEBOUNCE_MS } from '@/lib/realtime/events';
import { LIVE_TARGET_MS } from '@/lib/testing/responsiveness-tolerance';
import type { StepChanges } from './instruction-service-boundaries';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A tick answers with its saved step and renders no page (docs/technical/realtime-and-caching.md,
// "Client freshness contract").

declare global {
  interface Window {
    uiContractReleaseCard?: () => void;
  }
}

const TICK = 'toggleJobInstructionItemCompletion';
/** The transaction the saved step names, and one by somebody else. */
const OWN_STAMP = '2026-10-04T08:00:00.000Z';
const OTHER_STAMP = '2026-10-04T08:00:00.000001Z';

const valve = (page: Page) => page.getByRole('checkbox', { name: 'Absperrventil prüfen' });
const pipe = (page: Page) => page.getByRole('checkbox', { name: 'Leitung entleeren' });
const stepReads = (page: Page) => page.evaluate(() => window.uiContractInstructionReads);
const pageReads = (page: Page) =>
  page.evaluate(() => window.uiContractServices.navigation.filter((entry) => entry === 'refresh').length);

async function pauseClock(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
}

async function openJob(page: Page): Promise<void> {
  await pauseClock(page);
  await openContractFixture(page, 'office-job-refresh', { heading: 'Auftrag im Büro' });
}

const emitStep = (page: Page, id: string, updatedAt: string) =>
  page.evaluate((row) => window.calendarContract.emit('job_instruction_items', row), {
    id,
    job_id: 'job-1',
    updated_at: updatedAt,
  });

const emitLead = (page: Page, updatedAt: string) =>
  page.evaluate((row) => window.calendarContract.emit('work_leads', row), {
    id: 'lead-1',
    updated_at: updatedAt,
  });

test('two ticks in a row read no page and no list, each step keeps its tick', async ({ page }) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await page.clock.runFor(500);
  await emitStep(page, 'item-1', OWN_STAMP);
  await answerHeldWrite(page, null);
  // Pressed at once: nothing the first tick started may stand in front of it.
  await pipe(page).click();
  await expectHeldWrite(page, TICK, TICK);
  await answerHeldWrite(page, null);
  await emitStep(page, 'item-2', OWN_STAMP);
  await page.clock.runFor(LIVE_TARGET_MS);
  await expect(valve(page)).toBeChecked();
  await expect(pipe(page)).toBeChecked();
  expect(await pageReads(page)).toBe(0);
  expect(await stepReads(page)).toBe(0);
  // Positive control: somebody else's change of the same step does refresh the page.
  await emitStep(page, 'item-1', OTHER_STAMP);
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await pageReads(page)).toBe(1);
  expect(await stepReads(page)).toBe(1);
});

/** The step's wording as a colleague changed it, in a transaction of its own. */
const reworded = (content: string, updatedAt = '2026-10-04T08:00:01.000Z') => ({
  'item-2': { content, updatedAt },
});
const answerStepRead = (page: Page, changes: StepChanges = {}) =>
  page.evaluate((steps) => window.uiContractReleaseInstructionRead(steps), changes);
const renderPage = (page: Page, changes: StepChanges) =>
  page.evaluate((steps) => window.uiContractRenderSteps?.(steps), changes);
const step = (page: Page, name: string) => page.getByRole('checkbox', { name });
const row = (page: Page, name: string) =>
  page.getByTestId('job-instruction-item').filter({ has: step(page, name) });
const editor = (page: Page, name: string) =>
  row(page, name).getByRole('textbox', { name: 'Schritt bearbeiten' });
/** The channel joins, which sends every view its catch-up. */
async function catchUp(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.calendarContract.status('SUBSCRIBED');
    window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' });
  });
  await page.clock.runFor(LIVE_TARGET_MS);
}
/** A colleague's change of the second step arrives, and its list read starts. */
async function readOthersChange(page: Page, reads: number): Promise<void> {
  await emitStep(page, 'item-2', OTHER_STAMP);
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await stepReads(page)).toBe(reads);
}

test('a colleague’s change shows from the list read, before the page refresh has answered', async ({
  page,
}) => {
  await openJob(page);
  await readOthersChange(page, 1);
  expect(await pageReads(page), 'asked for, and never answered here').toBe(1);
  await answerStepRead(page, reworded('Leitung spülen'));
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await page.clock.runFor(LIVE_TARGET_MS);
  expect(await stepReads(page), 'one read for one change').toBe(1);
});

test('a colleague’s change just after a saved tick shows from the list read, and the tick stays', async ({
  page,
}) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(0);
  await readOthersChange(page, 1);
  // This list was read before the tick was saved.
  await answerStepRead(page, reworded('Leitung spülen'));
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await expect(valve(page)).toBeChecked();
});

test('a list read beside an own rename or move takes neither back', async ({ page }) => {
  await openJob(page);
  await readOthersChange(page, 1);
  await editor(page, 'Leitung entleeren').fill('Leitung spülen');
  await editor(page, 'Leitung entleeren').blur();
  await expectHeldWrite(page, 'updateJobInstructionItemContent');
  await answerHeldWrite(page, null);
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await answerStepRead(page);
  await expect.poll(() => stepReads(page), 'the older list is read again').toBe(2);
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await answerStepRead(page, reworded('Leitung spülen'));

  await row(page, 'Leitung spülen').getByRole('button', { name: 'Schritt nach oben verschieben' }).click();
  await expectHeldWrite(page, 'updateJobInstructionItemContent', 'reorderJobInstructionItems');
  await readOthersChange(page, 3);
  await answerStepRead(page, reworded('Leitung prüfen'));
  await expect(page.getByTestId('job-instruction-item')).toContainText(['Leitung prüfen', 'Absperrventil']);
  await answerHeldWrite(page, null);
});

test('saved step details show once, beside a colleague’s change and after an older list and page', async ({
  page,
}) => {
  await openJob(page);
  await readOthersChange(page, 1);
  await row(page, 'Absperrventil prüfen').getByRole('button', { name: 'Schrittdetails bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schrittdetails bearbeiten' });
  await dialog.getByRole('textbox', { name: 'Hinweise' }).fill('Ventil langsam öffnen');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'updateInstructionItemDetails');
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  const savedNotes = row(page, 'Absperrventil prüfen').getByText('Ventil langsam öffnen', { exact: true });
  await expect(savedNotes).toBeVisible();
  // This list was read before the save.
  await answerStepRead(page, reworded('Leitung prüfen'));
  await expect.poll(() => stepReads(page), 'the older list is read again').toBe(2);
  await expect(savedNotes).toBeVisible();
  const saved = { 'item-1': { notes: 'Ventil langsam öffnen', updatedAt: '2026-10-04T08:00:03.000Z' } };
  await answerStepRead(page, { ...reworded('Leitung spülen'), ...saved });
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  // Rendered before the save; its last step shows that it has arrived.
  await renderPage(page, {
    ...reworded('Leitung spülen'),
    'item-4': { content: 'Druck prüfen', sortOrder: 3 },
  });
  await expect(step(page, 'Druck prüfen')).toBeVisible();
  await expect(savedNotes).toBeVisible();
  await expect(step(page, 'Absperrventil prüfen')).toHaveCount(1);
});

test('a step still being created shows once when a list read already has it', async ({ page }) => {
  await openJob(page);
  const draft = page.getByRole('textbox', { name: 'Neuen Schritt eingeben' });
  await draft.fill('Dichtung tauschen');
  await draft.press('Enter');
  await expectHeldWrite(page, 'createJobInstructionItem');
  await readOthersChange(page, 1);
  await answerStepRead(page, {
    ...reworded('Leitung spülen'),
    'item-new': { content: 'Dichtung tauschen', sortOrder: 2 },
    'item-3': { content: 'Druck prüfen', sortOrder: 3 },
  });
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await expect(step(page, 'Druck prüfen'), 'a new step of another text').toBeVisible();
  await expect(step(page, 'Dichtung tauschen')).toHaveCount(1);
  await readOthersChange(page, 2);
  await answerStepRead(page, {
    'item-new': { content: 'Dichtung tauschen', sortOrder: 2 },
    'item-4': { content: 'Dichtung tauschen', sortOrder: 3, createdBy: 'user-2' },
  });
  await expect(step(page, 'Dichtung tauschen'), 'a colleague’s step of the same text').toHaveCount(2);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(0);
  await expect(step(page, 'Dichtung tauschen')).toHaveCount(2);
});

test('a page rendered before the list read takes no newer step back, and the page after it counts', async ({
  page,
}) => {
  await openJob(page);
  await readOthersChange(page, 1);
  await answerStepRead(page, {
    'item-1': null,
    ...reworded('Leitung spülen', '2026-10-04T08:00:02.000Z'),
    'item-3': { content: 'Dichtung tauschen', sortOrder: 2 },
  });
  await expect(step(page, 'Dichtung tauschen')).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  // Rendered between the two changes: the older wording, the deleted step, not the new one. The
  // last step is the page's own news, so the test sees that this page has arrived.
  await renderPage(page, {
    ...reworded('Leitung prüfen'),
    'item-4': { content: 'Druck prüfen', sortOrder: 3 },
  });
  await expect(step(page, 'Druck prüfen')).toBeVisible();
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await expect(step(page, 'Dichtung tauschen')).toBeVisible();
  await expect(valve(page)).toHaveCount(0);
  // The next page started after that one, so it is newer than the list and holds as it is.
  await renderPage(page, { 'item-1': null });
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await expect(pipe(page)).toBeVisible();
});

test.describe('behind Next’s own router queue', () => {
  const answerPage = (page: Page, index: number, changes: StepChanges) =>
    page.evaluate(([at, steps]) => window.uiContractPages?.answer(at, steps), [index, changes] as const);
  const shownPages = (page: Page) => page.evaluate(() => window.uiContractPages?.shown);
  const older = reworded('Leitung prüfen');
  const openRouter = async (page: Page) => {
    await pauseClock(page);
    await page.addInitScript({ content: 'window.process = { env: {} };' }); // Next's router reads it.
    await openContractFixture(page, 'office-job-router', { heading: 'Auftrag im Büro' });
    await readOthersChange(page, 1);
    expect(await pageReads(page)).toBe(1);
  };

  test('the job page’s refresh gate asks for the next page only after the last one', async ({ page }) => {
    await openRouter(page);
    await emitStep(page, 'item-2', OTHER_STAMP);
    await page.clock.runFor(LIVE_TARGET_MS);
    expect(await pageReads(page)).toBe(1);
    await answerPage(page, 1, older);
    await expect(step(page, 'Leitung prüfen')).toBeVisible();
    await page.clock.runFor(REALTIME_DEBOUNCE_MS);
    expect(await pageReads(page)).toBe(2);
  });

  // The list holds its newer steps against one page only (`isReadSincePage`), so of several pages
  // older than its read the router may show no more than one.
  for (const second of ['another hook’s refresh', 'a save that renders the page'] as const) {
    test(`a page overtaken by ${second} never shows, and the newer step stays`, async ({ page }) => {
      await openRouter(page);
      if (second === 'another hook’s refresh') {
        await emitLead(page, OTHER_STAMP);
        await page.clock.runFor(REALTIME_DEBOUNCE_MS);
        expect(await pageReads(page), 'both pages are open').toBe(2);
      } else await page.evaluate(() => window.uiContractPages?.save());
      await answerStepRead(page, reworded('Leitung spülen', '2026-10-04T08:00:02.000Z'));
      await expect(step(page, 'Leitung spülen')).toBeVisible();
      await answerPage(page, 1, older);
      await page.clock.runFor(LIVE_TARGET_MS);
      await answerPage(page, 2, { ...older, 'item-4': { content: 'Druck prüfen', sortOrder: 3 } });
      await expect(step(page, 'Druck prüfen')).toBeVisible();
      expect(await shownPages(page)).toEqual(['/seite-2']);
      await expect(step(page, 'Leitung spülen')).toBeVisible();
    });
  }
});

test('a page rendered between two list reads brings no step back that the second one dropped', async ({
  page,
}) => {
  await openJob(page);
  const added = { 'item-3': { content: 'Dichtung tauschen', sortOrder: 2 } };
  await readOthersChange(page, 1);
  await answerStepRead(page, added);
  await expect(step(page, 'Dichtung tauschen')).toBeVisible();
  // An even older page in between knows nothing of the step yet.
  const pageNews = { 'item-4': { content: 'Druck prüfen', sortOrder: 3 } };
  await renderPage(page, pageNews);
  await expect(step(page, 'Druck prüfen')).toBeVisible();
  await expect(step(page, 'Dichtung tauschen')).toBeVisible();
  await readOthersChange(page, 2);
  await answerStepRead(page);
  await expect(step(page, 'Dichtung tauschen')).toHaveCount(0);
  // One microsecond older than the wording shown, as the database writes it.
  const [older, newer] = ['2026-10-04T08:00:01.123123+00:00', '2026-10-04T08:00:01.123124+00:00'];
  await readOthersChange(page, 3);
  await answerStepRead(page, reworded('Leitung spülen', newer));
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await renderPage(page, {
    ...added,
    ...reworded('Leitung prüfen', older),
    'item-5': { content: 'Pumpe starten', sortOrder: 4 },
  });
  await expect(step(page, 'Pumpe starten')).toBeVisible();
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await expect(step(page, 'Dichtung tauschen')).toHaveCount(0);
});

test('a catch-up reads no list, because the page refresh covers it', async ({ page }) => {
  await openJob(page);
  await catchUp(page);
  expect(await pageReads(page), 'the catch-up arrived').toBe(1);
  expect(await stepReads(page)).toBe(0);
  // Positive control: the same view does read a colleague's change.
  await readOthersChange(page, 1);
});

test('a deleted step of another list reads nothing, one shown here or still being read does', async ({
  page,
}) => {
  await openJob(page);
  const own = '11111111-1111-4111-8111-111111111111';
  await renderPage(page, { [own]: { content: 'Dichtung tauschen' } });
  await expect(step(page, 'Dichtung tauschen')).toBeVisible();
  const emitDeletion = async (id: string) => {
    await page.evaluate((row) => window.calendarContract.emit('realtime_deletions', row), {
      table_name: 'job_instruction_items',
      row_id: id,
    });
    await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  };
  await emitDeletion('22222222-2222-4222-8222-222222222222');
  expect(await stepReads(page)).toBe(0);
  await emitDeletion(own);
  expect(await stepReads(page)).toBe(1);
  await answerStepRead(page);
  await expect(step(page, 'Dichtung tauschen')).toHaveCount(0);
  // The read that brings a new step is open when the step is deleted again.
  await readOthersChange(page, 2);
  await emitDeletion('33333333-3333-4333-8333-333333333333');
  await answerStepRead(page, { '33333333-3333-4333-8333-333333333333': { content: 'Druck prüfen' } });
  await expect(step(page, 'Druck prüfen')).toBeVisible();
  await expect.poll(() => stepReads(page)).toBe(3);
  await answerStepRead(page);
  await expect(step(page, 'Druck prüfen')).toHaveCount(0);
});

test('a failed list read without a tick keeps the steps, and the page brings the change', async ({
  page,
}) => {
  await openJob(page);
  await readOthersChange(page, 1);
  await page.evaluate(() => window.uiContractFailInstructionRead());
  await expect(valve(page)).toBeVisible();
  await expect(pipe(page)).toBeVisible();
  expect(await pageReads(page)).toBe(1);
  await renderPage(page, reworded('Leitung spülen'));
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await catchUp(page);
  expect(await pageReads(page), 'the catch-up arrived').toBe(2);
  expect(await stepReads(page), 'the page answered the failed read').toBe(1);
});

test('typing holds the list read, and one read follows once it ends', async ({ page }) => {
  await openJob(page);
  // The read runs already when the typing starts, so its result waits too.
  await readOthersChange(page, 1);
  await editor(page, 'Absperrventil prüfen').pressSequentially('!');
  await answerStepRead(page, reworded('Leitung spülen'));
  await page.clock.runFor(LIVE_TARGET_MS);
  await expect(pipe(page)).toBeVisible();
  await editor(page, 'Absperrventil prüfen').fill('Absperrventil prüfen');
  await editor(page, 'Absperrventil prüfen').blur();
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await stepReads(page)).toBe(2);
  await answerStepRead(page, reworded('Leitung spülen'));
  await expect(step(page, 'Leitung spülen')).toBeVisible();
});

test('a colleague’s change to another step shows while a tick is still being saved', async ({ page }) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await emitStep(page, 'item-2', OTHER_STAMP);
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await stepReads(page)).toBe(1);
  await page.evaluate(() =>
    window.uiContractReleaseInstructionRead({ 'item-2': { isCompleted: true, completionVersion: 1 } }),
  );
  await expect(pipe(page)).toBeChecked();
  // The list read knows nothing of the running tick, and the tick stays.
  await expect(valve(page)).toBeChecked();
  await expectHeldWrite(page, TICK);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(0);
  await expect(valve(page)).toBeChecked();
});

test('a colleague’s change just before a tick shows while the tick is being saved', async ({ page }) => {
  await openJob(page);
  await emitStep(page, 'item-2', OTHER_STAMP);
  await page.clock.runFor(REALTIME_DEBOUNCE_MS - 50);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await page.clock.runFor(50);
  expect(await stepReads(page)).toBe(1);
  await page.evaluate(() =>
    window.uiContractReleaseInstructionRead({ 'item-2': { isCompleted: true, completionVersion: 1 } }),
  );
  await expect(pipe(page)).toBeChecked();
  await answerHeldWrite(page, null);
});

test('the echo of a saved tick reads no list for the next tick', async ({ page }) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(0);
  await emitStep(page, 'item-1', OWN_STAMP);
  await pipe(page).click();
  await expectHeldWrite(page, TICK, TICK);
  await page.clock.runFor(500);
  expect(await stepReads(page)).toBe(0);
  await answerHeldWrite(page, null);
});

test('a list read before the page rendered newer steps never brings the older ones back', async ({
  page,
}) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await emitStep(page, 'item-2', OTHER_STAMP);
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await stepReads(page)).toBe(1);
  await answerHeldWrite(page, null);
  const newer = { 'item-2': { content: 'Leitung spülen' } };
  await page.evaluate((steps) => window.uiContractRenderSteps?.(steps), newer);
  await expect(page.getByRole('checkbox', { name: 'Leitung spülen' })).toBeVisible();
  await page.evaluate(() => window.uiContractReleaseInstructionRead());
  await expect.poll(() => stepReads(page)).toBe(2);
  await expect(page.getByRole('checkbox', { name: 'Leitung spülen' })).toBeVisible();
  await page.evaluate((steps) => window.uiContractReleaseInstructionRead(steps), newer);
  await expect(page.getByRole('checkbox', { name: 'Leitung spülen' })).toBeVisible();
  await expect(valve(page)).toBeChecked();
});

test('a failed list read keeps the rows, and the page refresh of the same event is already asked for', async ({
  page,
}) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await emitStep(page, 'item-2', OTHER_STAMP);
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await stepReads(page)).toBe(1);
  await page.evaluate(() => window.uiContractFailInstructionRead());
  await expect(valve(page)).toBeChecked();
  await expect(pipe(page)).toBeVisible();
  expect(await pageReads(page)).toBe(1);
  await answerHeldWrite(page, null);
});

test('a colleague’s change to the step being ticked refreshes the page once the tick is saved', async ({
  page,
}) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await emitStep(page, 'item-1', OTHER_STAMP);
  await page.clock.runFor(500);
  expect(await pageReads(page)).toBe(0);
  await answerHeldWrite(page, null);
  await page.clock.runFor(REALTIME_DEBOUNCE_MS);
  expect(await pageReads(page)).toBe(1);
});

test('a refused tick is taken back, and the list is read until it knows the user’s latest change', async ({
  page,
}) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await answerHeldWrite(page, 'toggle_failed');
  await expect(valve(page)).not.toBeChecked();
  expect(await stepReads(page)).toBe(1);
  // The user renames the other step while that read is open, so its list is older than the rows.
  const name = page
    .getByTestId('job-instruction-item')
    .filter({ has: pipe(page) })
    .getByRole('textbox', { name: 'Schritt bearbeiten' });
  await name.fill('Leitung spülen');
  await name.press('Enter');
  await expectHeldWrite(page, TICK, 'updateJobInstructionItemContent');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('checkbox', { name: 'Leitung spülen' })).toBeVisible();
  await page.evaluate(() => window.uiContractReleaseInstructionRead());
  await expect.poll(() => stepReads(page)).toBe(2);
  await expect(page.getByRole('checkbox', { name: 'Leitung spülen' })).toBeVisible();
  await page.evaluate(() =>
    window.uiContractReleaseInstructionRead({
      'item-1': { isCompleted: true, completionVersion: 1 },
      'item-2': { content: 'Leitung spülen' },
    }),
  );
  await expect(valve(page)).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Leitung spülen' })).toBeVisible();
});

test.describe('Back', () => {
  const go = async (page: Page, button: string, heading: string) => {
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  };
  const settle = (page: Page) => page.clock.runFor(LIVE_TARGET_MS);
  const saveTick = async (page: Page) => {
    await valve(page).click();
    await expectHeldWrite(page, TICK);
    await answerHeldWrite(page, null);
    await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(0);
  };

  for (const kept of [3, 1]) {
    const how = kept === 1 ? 'mounted again' : 'kept in memory';
    const openPages = async (page: Page) => {
      await page.addInitScript((pages) => {
        window.uiContractKeptPages = pages;
      }, kept);
      await pauseClock(page);
      await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    };

    test(`a page ${how} refreshes nothing when no tick was saved`, async ({ page }) => {
      await openPages(page);
      await go(page, 'Leitung öffnen', 'Leitung');
      await go(page, 'Auftrag öffnen', 'Auftrag');
      await go(page, 'Zurück', 'Leitung');
      await go(page, 'Zurück', 'Übergabe');
      await settle(page);
      expect(await pageReads(page)).toBe(0);
    });

    test(`a page ${how} refreshes once after a tick made since`, async ({ page }) => {
      await openPages(page);
      await go(page, 'Leitung öffnen', 'Leitung');
      await go(page, 'Auftrag öffnen', 'Auftrag');
      await saveTick(page);
      await settle(page);
      expect(await pageReads(page), 'the page the tick was made on').toBe(0);
      await go(page, 'Zurück', 'Leitung');
      expect(await pageReads(page), 'the last view shows first').toBe(0);
      await settle(page);
      expect(await pageReads(page), 'two live hooks, one refresh').toBe(1);
      await go(page, 'Zurück', 'Übergabe');
      await settle(page);
      expect(await pageReads(page), 'every page learns of the tick').toBe(2);
      await go(page, 'Leitung öffnen', 'Leitung');
      await go(page, 'Zurück', 'Übergabe');
      await settle(page);
      expect(await pageReads(page), 'and only once').toBe(2);
    });

    test(`a page ${how} still owes the refresh when it was left before the refresh was done`, async ({
      page,
    }) => {
      await openPages(page);
      await go(page, 'Auftrag öffnen', 'Auftrag');
      await saveTick(page);
      await go(page, 'Zurück', 'Übergabe');
      await go(page, 'Leitung öffnen', 'Leitung');
      await go(page, 'Zurück', 'Übergabe');
      expect(await pageReads(page), 'left before the debounce ended').toBe(0);
      await page.evaluate(() => {
        window.uiContractHoldRefresh = true;
      });
      await settle(page);
      expect(await pageReads(page)).toBe(1);
      await go(page, 'Leitung öffnen', 'Leitung');
      await page.evaluate(() => {
        window.uiContractHoldRefresh = false;
      });
      await go(page, 'Zurück', 'Übergabe');
      await settle(page);
      expect(await pageReads(page), 'the refresh was discarded with the page').toBe(2);
      await go(page, 'Leitung öffnen', 'Leitung');
      await go(page, 'Zurück', 'Übergabe');
      await settle(page);
      expect(await pageReads(page), 'done once').toBe(2);
    });

    test(`the ticked page ${how} shows its tick and refreshes nothing`, async ({ page }) => {
      await openPages(page);
      await go(page, 'Auftrag öffnen', 'Auftrag');
      await saveTick(page);
      await go(page, 'Leitung öffnen', 'Leitung');
      await go(page, 'Zurück', 'Auftrag');
      await settle(page);
      await expect(valve(page)).toBeChecked();
      expect(await pageReads(page)).toBe(0);
    });

    test(`the ticked page ${how} shows a tick that only the read after a lost answer knew`, async ({
      page,
    }) => {
      await openPages(page);
      await go(page, 'Auftrag öffnen', 'Auftrag');
      await valve(page).click();
      await expectHeldWrite(page, TICK);
      await answerHeldWrite(page, 'fetch_failed');
      await expect.poll(() => stepReads(page)).toBe(1);
      await page.evaluate(() =>
        window.uiContractReleaseInstructionRead({ 'item-1': { isCompleted: true, completionVersion: 1 } }),
      );
      await expect(valve(page)).toBeChecked();
      await go(page, 'Leitung öffnen', 'Leitung');
      await go(page, 'Zurück', 'Auftrag');
      await settle(page);
      await expect(valve(page)).toBeChecked();
    });
  }

  for (const [whom, other] of [
    ['another person', { orgId: 'org-1', userId: 'user-2' }],
    ['another organization', { orgId: 'org-2', userId: 'user-1' }],
  ] as const) {
    test(`a saved tick never shows to ${whom} on the same tab, and is gone afterwards`, async ({ page }) => {
      await page.addInitScript(() => {
        window.uiContractKeptPages = 1;
      });
      await pauseClock(page);
      await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
      const reopenAs = async (viewer: { orgId: string; userId: string }) => {
        await go(page, 'Leitung öffnen', 'Leitung');
        await page.evaluate((next) => {
          window.uiContractStepViewer = next;
        }, viewer);
        await go(page, 'Zurück', 'Auftrag');
      };
      const own = { orgId: 'org-1', userId: 'user-1' };
      await go(page, 'Auftrag öffnen', 'Auftrag');
      await saveTick(page);
      // Positive control: the page's own data is older than the tick, and the tick shows.
      await reopenAs(own);
      await expect(valve(page)).toBeChecked();
      await reopenAs(other);
      await expect(valve(page)).not.toBeChecked();
      await reopenAs(own);
      await expect(valve(page), 'the row was dropped, not only hidden').not.toBeChecked();
    });
  }

  test('a tick still being saved refreshes the page it left for once it is saved', async ({ page }) => {
    await pauseClock(page);
    await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await valve(page).click();
    await expectHeldWrite(page, TICK);
    await go(page, 'Zurück', 'Übergabe');
    await settle(page);
    expect(await pageReads(page)).toBe(0);
    await answerHeldWrite(page, null);
    await settle(page);
    expect(await pageReads(page)).toBe(1);
  });

  test('a refused tick refreshes no page', async ({ page }) => {
    await pauseClock(page);
    await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await valve(page).click();
    await expectHeldWrite(page, TICK);
    await answerHeldWrite(page, 'toggle_failed');
    await expect(page.getByRole('alert')).toBeVisible();
    await go(page, 'Zurück', 'Übergabe');
    await settle(page);
    expect(await pageReads(page)).toBe(0);
  });

  test('the lead’s page skips only the touch of an own tick, never another person’s', async ({ page }) => {
    await pauseClock(page);
    await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await saveTick(page);
    await go(page, 'Leitung öffnen', 'Leitung');
    await emitLead(page, OWN_STAMP);
    await settle(page);
    expect(await pageReads(page)).toBe(0);
    await emitLead(page, OTHER_STAMP);
    await settle(page);
    expect(await pageReads(page)).toBe(1);
  });

  /** What the server counts from now on. */
  const openSteps = (page: Page, count: number) =>
    page.evaluate((incompleteRequiredInstructions) => {
      const state = window.uiContractLifecycle;
      const gates = { ...state.snapshot.gates, incompleteRequiredInstructions };
      state.snapshot = { ...state.snapshot, executionState: 'in_progress', gates };
    }, count);
  const checks = (page: Page) => page.getByRole('region', { name: 'Vor dem Abschließen offen', exact: true });
  const cardReads = (page: Page) =>
    page.evaluate(
      () => window.uiContractServices.navigation.filter((entry) => entry === 'read-work-lifecycle').length,
    );

  test('the Arbeitsstand card counts an own tick, also on a page kept in memory', async ({ page }) => {
    await pauseClock(page);
    await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    await openSteps(page, 2);
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await expect(checks(page)).toContainText('2 erforderliche Arbeitsschritte offen');
    await saveTick(page);
    await openSteps(page, 1);
    await emitStep(page, 'item-1', OWN_STAMP);
    await settle(page);
    await expect(checks(page)).toContainText('1 erforderlicher Arbeitsschritt offen');
    expect(await pageReads(page)).toBe(0);

    // The echo of a tick the user leaves behind finds no listener on the page; Back reads the card.
    await pipe(page).click();
    await expectHeldWrite(page, TICK, TICK);
    await go(page, 'Leitung öffnen', 'Leitung');
    await answerHeldWrite(page, null);
    await openSteps(page, 0);
    await emitStep(page, 'item-2', OWN_STAMP);
    await go(page, 'Zurück', 'Auftrag');
    await settle(page);
    await expect(checks(page)).toHaveCount(0);
  });

  test('the Arbeitsstand card on a page mounted again shows its old count until it has read the tick', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.uiContractKeptPages = 1;
    });
    await pauseClock(page);
    await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    await openSteps(page, 2);
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await saveTick(page);
    await openSteps(page, 1);
    await go(page, 'Leitung öffnen', 'Leitung');
    expect(await cardReads(page)).toBe(0);
    await page.evaluate(() => {
      const { promise, resolve } = Promise.withResolvers<void>();
      window.uiContractLifecycle.readsHeld = promise;
      window.uiContractReleaseCard = resolve;
    });
    await go(page, 'Zurück', 'Auftrag');
    await expect.poll(() => cardReads(page)).toBe(1);
    await expect(checks(page)).toContainText('2 erforderliche Arbeitsschritte offen');
    await page.evaluate(() => window.uiContractReleaseCard?.());
    await expect(checks(page)).toContainText('1 erforderlicher Arbeitsschritt offen');
    await settle(page);
    expect(await cardReads(page)).toBe(1);
  });

  test('a page opened or loaded after a tick already has it, so its card reads nothing', async ({ page }) => {
    await pauseClock(page);
    await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await saveTick(page);
    await go(page, 'Leitung öffnen', 'Leitung');
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await settle(page);
    expect(await cardReads(page), 'a new visit').toBe(0);
    await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await settle(page);
    expect(await cardReads(page), 'a full load').toBe(0);
  });

  test('a live view that follows no step reads nothing when a page is mounted again after a tick', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.uiContractKeptPages = 1;
    });
    await pauseClock(page);
    await openContractFixture(page, 'tick-back', { heading: 'Übergabe' });
    await go(page, 'Leitung öffnen', 'Leitung');
    await go(page, 'Auftrag öffnen', 'Auftrag');
    await saveTick(page);
    await go(page, 'Zurück', 'Leitung');
    await settle(page);
    expect(await pageReads(page), 'the page itself refreshes').toBe(1);
    expect(await page.evaluate(() => window.uiContractOtherViewReads ?? 0)).toBe(0);
  });
});
