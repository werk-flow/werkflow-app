import { expect, test, type Page } from '@playwright/test';
import { REALTIME_DEBOUNCE_MS } from '@/lib/realtime/events';
import { LIVE_TARGET_MS } from '@/lib/testing/responsiveness-tolerance';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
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

test('field history updates the creator’s name on a step ticked during this visit', async ({ page }) => {
  await pauseClock(page);
  await openContractFixture(page, 'field-step-history');
  const history = page
    .getByRole('list', { name: 'Verlauf der Arbeitsschritte' })
    .getByRole('listitem')
    .filter({ hasText: 'Absperrventil prüfen' });
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(0);
  await expect(history).toContainText('Erstellt von Anne Alt');
  await page.evaluate(() => window.calendarContract.emit('profile_signals', { id: 'user-1' }));
  await page.clock.runFor(LIVE_TARGET_MS);
  expect(await pageReads(page)).toBe(1);
  await expect(history).toContainText('Erstellt von Anne Neu');
  await expect(valve(page)).toBeChecked();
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

const CREATE = 'createJobInstructionItem';
const draftRow = (page: Page) => page.getByRole('textbox', { name: 'Neuen Schritt eingeben' });
const EDIT = 'updateJobInstructionItemContent';
const original = 'Absperrventil prüfen';
const firstEdit = 'Check valve';
const secondEdit = 'Check both valves';
const edits = (page: Page) =>
  page.evaluate(
    (kind) => window.uiContractWrites.calls.filter((call) => call.kind === kind).map((call) => call.input),
    EDIT,
  );

async function holdFirstEdit(page: Page) {
  await openJob(page);
  const field = editor(page, original);
  await field.fill(firstEdit);
  await field.press('Enter');
  await expectHeldWrite(page, EDIT);
  return field;
}

async function leaveWhileBusy(page: Page, write: string, name: string, content: string) {
  const field = editor(page, name);
  await field.fill(content);
  await field.blur();
  await expectHeldWrite(page, write);
  await expect(field).toHaveValue(content);
}

async function expectNextEdit(page: Page, after: string, content: string, itemId = 'item-1') {
  await expectHeldWrite(page, after, EDIT);
  expect((await edits(page)).at(-1)).toEqual({ itemId, content });
}

test('a step edited during a tick saves once when the tick finishes', async ({ page }) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await leaveWhileBusy(page, TICK, original, firstEdit);
  await answerHeldWrite(page, null);
  await expectNextEdit(page, TICK, firstEdit);
  await expect(editor(page, original)).toHaveValue(firstEdit);
  await answerHeldWrite(page, null);
  await expect(editor(page, firstEdit)).toHaveValue(firstEdit);
  expect(await edits(page)).toHaveLength(1);
});

for (const content of [secondEdit, original]) {
  test(`leaving a step with "${content}" during a save sends that text once afterwards`, async ({ page }) => {
    await holdFirstEdit(page);
    await leaveWhileBusy(page, EDIT, original, content);
    await answerHeldWrite(page, null);
    await expectNextEdit(page, EDIT, content);
    await expect(editor(page, firstEdit)).toHaveValue(content);
    await answerHeldWrite(page, null);
    await expect(editor(page, content)).toHaveValue(content);
    expect(await edits(page)).toHaveLength(2);
  });
}

test('returning to the old text during a save that loses its answer sends the old text', async ({ page }) => {
  await holdFirstEdit(page);
  await leaveWhileBusy(page, EDIT, original, original);
  await answerHeldWrite(page, 'transport');
  await expectNextEdit(page, EDIT, original);
  await answerHeldWrite(page, null);
  await expect(editor(page, original)).toHaveValue(original);
  expect(await edits(page)).toHaveLength(2);
});

test('a finished save leaves the focus in the step typed in meanwhile', async ({ page }) => {
  await holdFirstEdit(page);
  const other = editor(page, 'Leitung entleeren');
  await other.fill(secondEdit);
  await answerHeldWrite(page, null);
  await expect(editor(page, firstEdit)).toHaveValue(firstEdit);
  await expect(other).toBeFocused();
  expect(await edits(page)).toHaveLength(1);
});

test('Enter and the following blur save a step only once', async ({ page }) => {
  const field = await holdFirstEdit(page);
  await field.blur();
  await expectHeldWrite(page, EDIT);
  await answerHeldWrite(page, null);
  await expect(editor(page, firstEdit)).toHaveValue(firstEdit);
  expect(await edits(page)).toHaveLength(1);
});

for (const refusal of [null, 'update_failed']) {
  test(`a ${refusal ? 'refused' : 'successful'} save leaves newer typing in the step until blur`, async ({
    page,
  }) => {
    const field = await holdFirstEdit(page);
    await field.fill(secondEdit);
    await answerHeldWrite(page, refusal);
    if (refusal) {
      await expect.poll(() => stepReads(page)).toBe(1);
      await answerStepRead(page);
    }
    const current = editor(page, refusal ? original : firstEdit);
    await expect(current).toHaveValue(secondEdit);
    await expect(current).toBeFocused();
    expect(await edits(page)).toHaveLength(1);
    await current.blur();
    await expectNextEdit(page, EDIT, secondEdit);
  });
}

test('editing a step during its first create saves once under the created id', async ({ page }) => {
  await openJob(page);
  await draftRow(page).fill(firstEdit);
  await draftRow(page).press('Enter');
  await expectHeldWrite(page, CREATE);
  const key = await sentKey(page);
  await leaveWhileBusy(page, CREATE, firstEdit, secondEdit);
  await answerHeldWrite(page, null);
  await expectNextEdit(page, CREATE, secondEdit, key);
  await expect(editor(page, firstEdit)).toHaveValue(secondEdit);
});

async function sentKey(page: Page) {
  const input = await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input);
  return z.object({ attemptKey: uuidSchema }).parse(input).attemptKey;
}

/** The step was saved but its answer was lost: the list shows it, and the draft holds its text again. */
async function openAfterLostAnswer(page: Page, content: string) {
  await openJob(page);
  const draft = draftRow(page);
  await draft.fill(content);
  await draft.press('Enter');
  await expectHeldWrite(page, CREATE);
  const key = await sentKey(page);
  await answerHeldWrite(page, 'create_failed');
  await expect(draft).toHaveValue(content);
  await expect.poll(() => stepReads(page)).toBe(1);
  await answerStepRead(page, { [key]: { content, sortOrder: 2 } });
  await expect(step(page, content)).toBeVisible();
  return { draft, key };
}

test('an edit of the saved step is sent while the retry of its create is pending', async ({ page }) => {
  const { draft, key } = await openAfterLostAnswer(page, 'Check valve');
  await draft.press('Enter');
  await expectHeldWrite(page, CREATE, CREATE);
  await editor(page, 'Check valve').fill('Check both valves');
  await editor(page, 'Check valve').blur();
  await expectHeldWrite(page, CREATE, CREATE, 'updateJobInstructionItemContent');
  expect(await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input)).toEqual({
    itemId: key,
    content: 'Check both valves',
  });
});

test('retrying a step after a lost answer keeps its key and shows the saved step once', async ({ page }) => {
  const content = 'Check valve';
  const { draft, key } = await openAfterLostAnswer(page, content);

  await draft.press('Enter');
  await expectHeldWrite(page, CREATE, CREATE);
  expect(await sentKey(page)).toBe(key);
  await expect(step(page, content), 'the saved step while the retry is pending').toHaveCount(1);
  await answerHeldWrite(page, null);
  await expect(page.getByTestId('job-instruction-item')).toHaveCount(3);
  await expect(step(page, content)).toHaveCount(1);
  await expect(draft).toHaveValue('');
});

test('a list read that brings the step during its retry shows it once, also when the retry fails', async ({
  page,
}) => {
  await openJob(page);
  const draft = draftRow(page);
  const content = 'Check valve';
  await draft.fill(content);
  await draft.press('Enter');
  await expectHeldWrite(page, CREATE);
  const key = await sentKey(page);
  await answerHeldWrite(page, 'create_failed');
  await expect(draft).toHaveValue(content);
  await expect.poll(() => stepReads(page)).toBe(1);

  await draft.press('Enter');
  await expectHeldWrite(page, CREATE, CREATE);
  await expect(step(page, content)).toHaveCount(1);
  await answerStepRead(page);
  await expect.poll(() => stepReads(page), 'the read from before the retry is read again').toBe(2);
  await answerStepRead(page, {
    [key]: { content, sortOrder: 2 },
    'item-3': { content: 'Druck prüfen', sortOrder: 3 },
  });
  await expect(step(page, 'Druck prüfen')).toBeVisible();
  await expect(step(page, content), 'the saved step while the retry is pending').toHaveCount(1);
  await answerHeldWrite(page, 'create_failed');
  await expect(draft).toHaveValue(content);
  await expect(step(page, content), 'the saved step after the failed retry').toHaveCount(1);
});

test('a step still being created shows once when a list read already has it', async ({ page }) => {
  await openJob(page);
  const draft = draftRow(page);
  await draft.fill('Dichtung tauschen');
  await draft.press('Enter');
  await expectHeldWrite(page, CREATE);
  const key = await sentKey(page);
  await readOthersChange(page, 1);
  await answerStepRead(page, {
    ...reworded('Leitung spülen'),
    [key]: { content: 'Dichtung tauschen', sortOrder: 2 },
    'item-3': { content: 'Druck prüfen', sortOrder: 3 },
  });
  await expect(step(page, 'Leitung spülen')).toBeVisible();
  await expect(step(page, 'Druck prüfen'), 'a new step of another text').toBeVisible();
  await expect(step(page, 'Dichtung tauschen')).toHaveCount(1);
  await readOthersChange(page, 2);
  await answerStepRead(page, {
    [key]: { content: 'Dichtung tauschen', sortOrder: 2 },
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
    // One microsecond newer than the page, as the database writes it.
    ...reworded('Leitung spülen', '2026-10-04T08:00:01.123124+00:00'),
    'item-3': { content: 'Dichtung tauschen', sortOrder: 2 },
  });
  await expect(step(page, 'Dichtung tauschen')).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  // Rendered between the two changes: the older wording, the deleted step, not the new one. The
  // last step is the page's own news, so the test sees that this page has arrived.
  await renderPage(page, {
    ...reworded('Leitung prüfen', '2026-10-04T08:00:01.123123+00:00'),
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

test('a lost tick answer names the step and asks for a check before retrying a possibly saved tick', async ({
  page,
}) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await answerHeldWrite(page, 'transport');
  await expect(valve(page)).not.toBeChecked();
  const banner = page.getByRole('alert');
  await expect(banner).toContainText('Absperrventil prüfen');
  await expect(banner).toContainText(/prüfe.*bei Bedarf/i);
  await answerStepRead(page, { 'item-1': { isCompleted: true, completionVersion: 1 } });
  await expect(valve(page)).toBeChecked();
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
  await expect(page.getByRole('alert')).toContainText('Der Status konnte nicht geändert werden.');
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
});

const DELETE = 'deleteJobInstructionItem';
const WAS_COMPLETED = 'Der Schritt kann nicht gelöscht werden, damit klar bleibt, wer ihn wann abgehakt hat.';
const deleteButton = (page: Page, name: string) =>
  row(page, name).getByRole('button', { name: 'Schritt löschen' });

test('a step somebody ticked offers no delete, also after the tick was taken back', async ({ page }) => {
  await openJob(page);
  await renderPage(page, { 'item-2': { isCompleted: false, completionVersion: 1 } });
  await expect(deleteButton(page, 'Leitung entleeren')).toBeDisabled();
  await expect(deleteButton(page, 'Absperrventil prüfen')).toBeEnabled();
});

test('a delete refused because a colleague just ticked the step says so and shows the tick', async ({
  page,
}) => {
  await openJob(page);
  await deleteButton(page, 'Absperrventil prüfen').click();
  await expectHeldWrite(page, DELETE);
  await answerHeldWrite(page, 'instruction_item_was_completed');
  await expect(page.getByRole('alert')).toContainText(WAS_COMPLETED);
  await expect.poll(() => stepReads(page)).toBe(1);
  await answerStepRead(page, { 'item-1': { isCompleted: true, completionVersion: 1 } });
  await expect(valve(page)).toBeChecked();
  await expect(deleteButton(page, 'Absperrventil prüfen')).toBeDisabled();
});

test('a delete refused because other work names the step says which', async ({ page }) => {
  await openJob(page);
  await deleteButton(page, 'Absperrventil prüfen').click();
  await expectHeldWrite(page, DELETE);
  await answerHeldWrite(page, 'instruction_item_is_referenced');
  await expect(page.getByRole('alert')).toContainText(
    'Der Schritt kann nicht gelöscht werden, weil er als Voraussetzung festgelegt wurde oder ein Arbeitsnachweis dafür vorliegt.',
  );
  // Nothing the list shows has changed, so it is not read again.
  expect(await stepReads(page)).toBe(0);
  await expect(valve(page)).toBeVisible();
});

test('details opened while the own tick is saved say why the step stays once it is', async ({ page }) => {
  await openJob(page);
  await valve(page).click();
  await expectHeldWrite(page, TICK);
  await row(page, 'Absperrventil prüfen').getByRole('button', { name: 'Schrittdetails bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schrittdetails bearbeiten' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(WAS_COMPLETED)).toHaveCount(0);
  await answerHeldWrite(page, null);
  await expect(dialog.getByText(WAS_COMPLETED)).toBeVisible();
});
