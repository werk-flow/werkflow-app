import { expect, test, type Locator, type Page } from '@playwright/test';
import { settleTransitions, switchScheme } from '../../lib/testing/scheme';
import {
  boardCell,
  boardHead,
  boardHighlight,
  boardRowCard,
  boardScroller,
  card,
  dragGhost,
  dragPointer,
  expectBanner,
  expectNewWarningUnconfirmed,
  loadingRow,
  isDragging,
  openCalendarContract,
  saving,
  writeCount,
} from './calendar-views-support';

// The Plantafel against the real range owner, drag engine and optimistic
// owner (P1-24a, criteria 26 to 29): a drop moves the card before the write
// settles, a refused write restores it with the rule's sentence, a confirmed
// write offers Undo through the inverse write, read-only mode refuses the
// drag, and a pointer move commits nothing in React.

const TITLE = 'Prüfauftrag ziehen';

test('cancelling parking restores every visit of that job immediately', async ({ page }) => {
  await expect(card(page, 'Zweiter Besuch')).toBeVisible();
  await page.getByRole('button', { name: 'Parken beginnen', exact: true }).click();
  await expect(card(page, TITLE)).toHaveCount(0);
  await expect(card(page, 'Zweiter Besuch')).toHaveCount(0);
  await page.getByRole('button', { name: 'Parken abbrechen', exact: true }).click();
  await expect(card(page, TITLE)).toBeVisible();
  await expect(card(page, 'Zweiter Besuch')).toBeVisible();
  await expect(page.getByLabel('Geparkt', { exact: true })).toHaveText('0');
  expect(await writeCount(page)).toBe(0);
});

test.beforeEach(async ({ page }) => {
  await openCalendarContract(page, 'calendar-board');
  await expect(card(page, TITLE)).toBeVisible();
});

test('a reassign drop moves the card optimistically, writes the planning entry, and a refusal restores it with the sentence', async ({
  page,
}) => {
  await dragPointer(page, card(page, TITLE), boardCell(page, 'r2', '2026-09-09'));
  await expect(boardRowCard(page, 'r2', TITLE)).toBeVisible();
  await expect(saving(page)).toHaveText('aktiv');
  await expect.poll(() => writeCount(page)).toBe(1);
  const input = await page.evaluate(() => window.calendarWriteContract.calls[0]);
  expect(input?.kind).toBe('planning');
  expect(input?.id).toBe('o1');
  expect(input?.input).toMatchObject({ plannedDate: '2026-09-09', selectedEmployeeRecordIds: ['r2'] });
  await expect(page.getByRole('button', { name: 'Rückgängig', exact: true })).toHaveCount(0);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'failure', 'started_occurrence'));
  await expectBanner(page, 'Begonnene oder vergangene Termine bleiben unverändert');
  await expect(boardRowCard(page, 'r1', TITLE)).toBeVisible();
  await expect(saving(page)).toHaveText('frei');
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBeGreaterThan(0);
});

test('a confirmed drop offers Undo, which writes the inverse and reports its own failure', async ({
  page,
}) => {
  await dragPointer(page, card(page, TITLE), boardCell(page, 'r2', '2026-09-09'));
  await expect.poll(() => writeCount(page)).toBe(1);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expectBanner(page, 'Termin wurde zu Bea Zwei auf 9.9. verschoben.');
  await expect(saving(page)).toHaveText('frei');
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect.poll(() => writeCount(page)).toBe(2);
  const undo = await page.evaluate(() => window.calendarWriteContract.calls[1]);
  expect(undo?.input).toMatchObject({ plannedDate: '2026-09-08', selectedEmployeeRecordIds: ['r1'] });
  await expect(boardRowCard(page, 'r1', TITLE)).toBeVisible();
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'reject'));
  await expectBanner(page, 'Rückgängig war nicht möglich');
  await expect(saving(page)).toHaveText('frei');
});

// Another person may change the visit while a card or a form shows it. Each write names the visit it was made
// against, so the server can refuse it; `lib/planning/save-waits.test.ts` holds the comparison.
test('a drop and its Undo name the visit they were made against', async ({ page }) => {
  const stale = 'Der Termin wurde inzwischen geändert. Die aktuelle Ansicht wurde geladen.';
  const reads = (): Promise<number> => page.evaluate(() => window.calendarContract.reads.length);
  await dragPointer(page, card(page, TITLE), boardCell(page, 'r2', '2026-09-08'));
  await expect.poll(() => writeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[0]?.input)).toMatchObject({
    shown: { version: 3, employeeRecordIds: ['r1'] },
  });
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect.poll(() => writeCount(page)).toBe(2);
  // The save answered with version 4 and left the visit with the second person.
  expect(await page.evaluate(() => window.calendarWriteContract.calls[1]?.input)).toMatchObject({
    selectedEmployeeRecordIds: ['r1'],
    shown: { version: 4, employeeRecordIds: ['r2'] },
  });
  const before = await reads();
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'failure', 'stale_occurrence'));
  await expectBanner(page, stale);
  await expect(boardRowCard(page, 'r2', TITLE)).toBeVisible();
  await expect.poll(reads).toBeGreaterThan(before);
});

const ALEX_RECORD = '00000000-0000-4000-8000-000000000001';

async function openEditForm(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Karten öffnen' }).click();
  await page.evaluate((alex) => {
    window.planningOptionContract.answer = [
      { value: alex, label: 'Alex Test', description: undefined, userId: 'worker' },
      {
        value: '00000000-0000-4000-8000-000000000002',
        label: 'Bea Zwei',
        description: undefined,
        userId: 'worker-2',
      },
    ];
  }, ALEX_RECORD);
  await card(page, TITLE).click();
  await page.getByRole('button', { name: 'Termin bearbeiten' }).click();
  return page.getByRole('dialog', { name: 'Geplanten Termin bearbeiten' });
}

test('a form refused because the visit changed keeps its input, and closing it brings the current visit without a live event', async ({
  page,
}) => {
  const dialog = await openEditForm(page);
  const duration = dialog.getByRole('textbox', { name: 'Dauer' });
  await duration.fill('3');
  await dialog.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect.poll(() => writeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[0]?.input)).toMatchObject({
    estimatedDurationMinutes: 180,
    shown: { version: 3, employeeRecordIds: [ALEX_RECORD] },
  });
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'failure', 'stale_occurrence'));
  await expect(
    dialog.getByText('Der Termin wurde inzwischen geändert. Schließe den Dialog und prüfe ihn erneut.'),
  ).toBeVisible();
  await expect(duration).toHaveValue('3');
  for (const colorScheme of ['light', 'dark'] as const) {
    await switchScheme(page, colorScheme);
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await settleTransitions(page);
      await expect(dialog).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: test.info().outputPath(`stale-visit-${width}-${colorScheme}.png`) });
    }
  }
  // No live event arrives here: closing the form closes the outdated card and reads the plan itself.
  const reads = (): Promise<number> => page.evaluate(() => window.calendarContract.reads.length);
  const before = await reads();
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Termin bearbeiten' })).toHaveCount(0);
  await expect.poll(reads).toBe(before + 1);
  await expect(card(page, TITLE)).toContainText('11:00');
  await card(page, TITLE).click();
  await page.getByRole('button', { name: 'Termin bearbeiten' }).click();
  await dialog.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect.poll(() => writeCount(page)).toBe(2);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[1]?.input)).toMatchObject({
    plannedTime: '11:00',
    shown: { version: 5, employeeRecordIds: [ALEX_RECORD] },
  });
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'success'));
  await expectBanner(page, 'Termin wurde angepasst.');
  await expect(dialog).toHaveCount(0);
});

test('the form cancels the visit it showed, and a refusal closes with a fresh calendar', async ({ page }) => {
  const dialog = await openEditForm(page);
  const reads = (): Promise<number> => page.evaluate(() => window.calendarContract.reads.length);
  await dialog.getByRole('button', { name: 'Termin absagen' }).click();
  await dialog.getByRole('textbox', { name: 'Begründung' }).fill('Kunde hat abgesagt');
  await dialog.getByRole('button', { name: 'Status speichern' }).click();
  await expect.poll(() => writeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[0])).toMatchObject({
    kind: 'status',
    input: { status: 'cancelled', shownVersion: 3 },
  });
  const before = await reads();
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'failure', 'stale_occurrence'));
  await expect(
    dialog.getByText('Der Termin wurde inzwischen geändert. Schließe den Dialog und prüfe ihn erneut.'),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect.poll(reads).toBe(before + 1);
  await expect(card(page, TITLE)).toContainText('11:00');
});

for (const from of ['the button', 'a field'] as const) {
  test(`a visit whose warnings changed meanwhile is not saved by a second Enter from ${from}`, async ({
    page,
  }) => {
    const dialog = await openEditForm(page);
    const save = dialog.getByRole('button', { name: 'Änderung speichern' });
    const duration = dialog.getByRole('textbox', { name: 'Dauer' });
    // The field writes 1,50 as 1,5 when it loses the focus. The warning must outlast that.
    await duration.fill('1,50');
    const sender = from === 'the button' ? save : duration;
    await sender.press('Enter');
    await expectNewWarningUnconfirmed(page, dialog, { from: sender, confirm: save });
  });
}

test('a transport rejection restores the card and names the connection', async ({ page }) => {
  await dragPointer(page, card(page, TITLE), boardCell(page, 'r1', '2026-09-10'));
  await expect.poll(() => writeCount(page)).toBe(1);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'reject'));
  await expectBanner(page, 'Prüfe die Verbindung');
  await expect(boardRowCard(page, 'r1', TITLE)).toBeVisible();
  await expect(saving(page)).toHaveText('frei');
});

test('a started occurrence is history: not a drag source, no handles, no write', async ({ page }) => {
  const started = card(page, 'Begonnener Termin');
  await expect(started).toHaveAttribute('data-locked', '');
  await expect(started).toHaveAccessibleName(/begonnen oder vergangen/);
  await dragPointer(page, started, boardCell(page, 'r1', '2026-09-10'));
  expect(await writeCount(page)).toBe(0);
  await expect(boardRowCard(page, 'r2', 'Begonnener Termin')).toBeVisible();
  await expect(card(page, TITLE)).not.toHaveAttribute('data-locked', '');
});

test('pointer moves during a drag commit nothing in React and Escape cancels without a write', async ({
  page,
}) => {
  const before = await page.evaluate(() => window.calendarViewContract.commits);
  await dragPointer(page, card(page, TITLE), boardCell(page, 'r2', '2026-09-11'), {
    release: false,
    moves: 25,
    beforeRelease: async () => {
      await expect(isDragging(page)).toHaveCount(1);
      await expect(dragGhost(page)).toBeVisible();
      await expect(boardHighlight(page)).toBeVisible();
    },
  });
  expect(await page.evaluate(() => window.calendarViewContract.commits)).toBe(before);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(isDragging(page)).toHaveCount(0);
  expect(await writeCount(page)).toBe(0);
  await expect(boardRowCard(page, 'r1', TITLE)).toBeVisible();
});

// realtime-and-caching.md, "Feedback and stability": another person's change never moves what
// the user drags. The live calendar holds its event read during the drag and reads once after.
test('a colleague’s change waits while a card is dragged and is read once the drag ends', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-09-08T06:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T06:00:01Z'));
  const reads = (): Promise<number> => page.evaluate(() => window.calendarContract.reads.length);
  const before = await reads();
  await dragPointer(page, card(page, TITLE), boardCell(page, 'r2', '2026-09-11'), {
    release: false,
    beforeRelease: async () => {
      await expect(isDragging(page)).toHaveCount(1);
      await page.evaluate(() => window.calendarContract.emit('jobs'));
      await page.clock.runFor(1_100);
      expect(await reads()).toBe(before);
    },
  });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(isDragging(page)).toHaveCount(0);
  await page.clock.runFor(151);
  await expect.poll(reads).toBe(before + 1);
});

test('Enter on a focused card opens it and arrow keys move between cells', async ({ page }) => {
  await card(page, TITLE).focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.calendarViewContract.opened)).toEqual([TITLE]);
  await boardCell(page, 'r1', '2026-09-08').focus();
  await page.keyboard.press('ArrowRight');
  await expect(boardCell(page, 'r1', '2026-09-09')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(boardCell(page, 'r2', '2026-09-09')).toBeFocused();
});

test('a stationary touch long-press shows the current card label and Escape cancels', async ({ page }) => {
  const source = card(page, TITLE);
  const bounds = await source.boundingBox();
  if (!bounds) throw new Error('Missing card');
  await source.dispatchEvent('pointerdown', {
    pointerId: 7,
    pointerType: 'touch',
    button: 0,
    buttons: 1,
    clientX: bounds.x + 20,
    clientY: bounds.y + bounds.height / 2,
  });
  await expect(dragGhost(page)).toBeVisible();
  await expect(dragGhost(page)).toContainText(TITLE);
  await page.keyboard.press('Escape');
  await expect(dragGhost(page)).toBeHidden();
  expect(await writeCount(page)).toBe(0);
});

test('capacity and recorded time stay below occupied lanes in both densities', async ({ page }) => {
  await page.getByRole('button', { name: 'Volle Zeile', exact: true }).click();
  const cell = boardCell(page, 'r1', '2026-09-08');
  for (const compact of [false, true]) {
    if (compact) await page.getByRole('button', { name: 'Kompakte Zeilen' }).click();
    const capacity = cell.getByText(compact ? '9 h' : '9 h / 8 h', { exact: true });
    const actual = cell.getByText('Ist 1 h', { exact: true });
    await expect(capacity).toBeVisible();
    await expect(actual).toBeVisible();
    const lastCard = await card(page, 'Zweiter Auftrag').boundingBox();
    const capacityBox = await capacity.boundingBox();
    const actualBox = await actual.boundingBox();
    if (!lastCard || !capacityBox || !actualBox) throw new Error('Missing board geometry');
    expect(capacityBox.y).toBeGreaterThanOrEqual(lastCard.y + lastCard.height);
    expect(actualBox.y).toBeGreaterThanOrEqual(lastCard.y + lastCard.height);
    expect(actualBox.x + actualBox.width).toBeLessThanOrEqual(capacityBox.x);
  }
});

test('a narrow day wraps enlarged hours below the cards without covering either figure', async ({ page }) => {
  await page.getByRole('button', { name: 'Volle Zeile', exact: true }).click();
  await page.setViewportSize({ width: 800, height: 900 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '125%';
  });
  const cell = boardCell(page, 'r1', '2026-09-08');
  const actual = await cell.getByText('Ist 1 h', { exact: true }).boundingBox();
  const planned = await cell.getByText('9 h / 8 h', { exact: true }).boundingBox();
  const last = await card(page, 'Zweiter Auftrag').boundingBox();
  if (!actual || !planned || !last) throw new Error('Missing narrow day geometry');
  expect(actual.y).toBeGreaterThanOrEqual(last.y + last.height);
  expect(planned.y).toBeGreaterThanOrEqual(actual.y + actual.height);
});

test('the loading week has the head, the columns and the row heights of the board', async ({ page }) => {
  await page.getByRole('button', { name: 'Ladeansicht', exact: true }).click();
  const loading = page.getByRole('status', { name: 'Kalender wird geladen' });
  await expect(loading).toBeVisible();
  // Hidden from assistive technology, so found by its attributes.
  const boxes = (grid: Locator) =>
    grid.locator('[role="columnheader"]').evaluateAll((cells) =>
      cells.map((cell) => {
        const { x, width, height } = cell.getBoundingClientRect();
        return { text: cell.textContent, x, width, height };
      }),
    );
  const board = page.getByRole('grid', { name: 'Plantafel' });
  const head = await boxes(board);
  expect(head).toHaveLength(8);
  expect(await boxes(loading)).toEqual(head);
  const height = async (row: Locator) => (await row.boundingBox())?.height;
  const oneCard = board.locator('[data-board-row="r1"]');
  // Give the title room for one line. Extra lines and warnings can grow a ready card.
  await page.setViewportSize({ width: 1920, height: 900 });
  await boardScroller(page).evaluate((element) => {
    element.style.width = '100%';
  });
  for (const compact of [false, true]) {
    if (compact) await page.getByRole('button', { name: 'Kompakte Zeilen', exact: true }).click();
    expect(await height(loadingRow(loading, 1))).toBe(await height(oneCard));
  }
});

test('a sticky name cannot receive a drop on the day hidden behind it', async ({ page }) => {
  await boardScroller(page).evaluate((element) => {
    element.style.width = '600px';
    element.scrollLeft = 290;
  });
  const name = page.getByRole('rowheader', { name: /Bea Zwei/ });
  await dragPointer(page, card(page, 'Zweiter Besuch'), name, {
    beforeRelease: async () => {
      await expect(isDragging(page)).toHaveCount(1);
      await expect(boardHighlight(page)).toBeHidden();
    },
  });
  expect(await writeCount(page)).toBe(0);
});

test('a week reveals today even when the previous view left a scroll offset', async ({ page }) => {
  await page.getByRole('button', { name: 'Vier Wochen', exact: true }).click();
  const scroller = boardScroller(page);
  await scroller.evaluate((element) => {
    element.style.width = '600px';
    element.scrollLeft = 300;
  });
  await expect(scroller).toHaveJSProperty('scrollLeft', 300);
  await page.getByRole('button', { name: 'Eine Woche', exact: true }).click();
  const corner = await page.getByRole('columnheader', { name: 'Mitarbeiter' }).boundingBox();
  const today = await boardHead(page, '2026-09-08').boundingBox();
  if (!corner || !today) throw new Error('Missing week header');
  expect(today.x).toBeGreaterThanOrEqual(corner.x + corner.width);
});

test('a narrow week opens on today and leaves a manual scroll alone', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Telefonansicht' });
  await toggle.click();
  // Remount the desktop grid in a pane too narrow even for the first two days.
  const scroller = boardScroller(page);
  await scroller.evaluate((element) => {
    element.style.width = '360px';
  });
  await toggle.click();
  const head = boardHead(page, '2026-09-08');
  await expect(head).toBeInViewport({ ratio: 1 });
  const date = await head.getByText('Di 08.09.', { exact: true }).boundingBox();
  const badge = await head.getByText('Heute').boundingBox();
  if (!date || !badge) throw new Error('Missing date or today marker');
  expect(badge.y).toBe(date.y);
  await scroller.evaluate((element) => {
    element.scrollLeft = 0;
  });
  await page.getByRole('button', { name: 'Kompakte Zeilen' }).click();
  await expect(scroller).toHaveJSProperty('scrollLeft', 0);
});

test('a name says the planned hours of the week', async ({ page }) => {
  const name = page.getByRole('rowheader', { name: /Alex Test/ });
  await expect(name).toContainText('2/56 Std.');
  await expect(name).toContainText('2 von 56 Std. geplant');
});

test('today is one frame around its column, from the head through the rows, and takes no pointer', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Vier Wochen', exact: true }).click();
  const head = boardHead(page, '2026-09-08');
  await expect(head).toContainText('Heute');
  const cell = boardCell(page, 'r2', '2026-09-08');
  const frames = page.getByRole('grid', { name: 'Plantafel' }).locator('.border-primary-text');
  await expect(frames).toHaveCount(2);
  const column = await head.boundingBox();
  const cellBox = await cell.boundingBox();
  if (!column || !cellBox) throw new Error('Missing board geometry');
  for (const frame of await frames.all()) {
    const box = await frame.boundingBox();
    expect(box?.x).toBeCloseTo(column.x, 0);
    expect(box?.width).toBeCloseTo(column.width, 0);
  }
  const hit = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-board-cell]')?.getAttribute('data-date'),
    { x: cellBox.x + 1, y: cellBox.y + cellBox.height / 2 },
  );
  expect(hit).toBe('2026-09-08');
});

test('the head and the names stay in view while four weeks scroll', async ({ page }) => {
  await page.getByRole('button', { name: 'Vier Wochen', exact: true }).click();
  const name = page.getByRole('rowheader', { name: /Alex Test/ });
  const before = await name.boundingBox();
  const scroller = boardScroller(page);
  const moved = await scroller.evaluate((element) => {
    element.scrollLeft = 900;
    return element.scrollLeft;
  });
  expect(moved).toBe(900);
  expect((await name.boundingBox())?.x).toBe(before?.x);
  const hit = await name.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(x + width - 4, y + height / 2));
  });
  expect(hit, 'a card or a day cell covers the name').toBe(true);
});

test('an absence bar paints above the day cells: its label is the hit-test target at its center', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Abwesenheiten', exact: true }).click();
  for (const label of [
    'Urlaub – Alex Test',
    'Urlaub – Bea Zwei (angefragt)',
    'Abwesend – Bea Zwei (bis auf Weiteres)',
  ]) {
    const text = page.getByRole('region', { name: 'Kalenderansicht' }).getByText(label, { exact: true });
    await expect(text).toBeVisible();
    const box = await text.boundingBox();
    if (!box) throw new Error(`Missing geometry for ${label}`);
    const hit = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-calendar-bar]')?.textContent ?? null,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    expect(hit, `${label} is covered at its center`).toBe(label);
  }
});

test('the phone list shows each absence under every day it covers', async ({ page }) => {
  await page.getByRole('button', { name: 'Abwesenheiten', exact: true }).click();
  await page.getByRole('button', { name: 'Telefonansicht', exact: true }).click();
  const day = (label: string) => page.getByRole('region', { name: label, exact: true });
  const bea = (label: string) => day(label).getByRole('group', { name: /^Bea Zwei/ });
  await expect(bea('Mo 7.9.').getByText('Urlaub (angefragt)', { exact: true })).toBeVisible();
  await expect(day('Mi 9.9.').locator('[data-calendar-bar]')).toHaveCount(0);
  for (const label of ['Do 10.9.', 'Fr 11.9.']) {
    await expect(bea(label).getByText('Abwesend (bis auf Weiteres)', { exact: true })).toBeVisible();
  }
  const alex = day('Fr 11.9.').getByRole('group', { name: /^Alex Test/ });
  await expect(alex.getByText('Urlaub', { exact: true })).toBeVisible();
});

test('leaving a saving calendar disposes only its own progress feedback', async ({ page }) => {
  await dragPointer(page, card(page, TITLE), boardCell(page, 'r2', '2026-09-09'));
  await expect(page.getByRole('alert')).toContainText('gespeichert');
  await page.getByRole('button', { name: 'Kalender verlassen', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('disposing calendar progress cannot dismiss a newer page message', async ({ page }) => {
  await dragPointer(page, card(page, TITLE), boardCell(page, 'r2', '2026-09-09'));
  await expect(page.getByRole('alert')).toContainText('gespeichert');
  await page.getByRole('button', { name: 'Mit neuem Hinweis wechseln', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Neuer Bereich');
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect(page.getByRole('alert')).toContainText('Neuer Bereich');
});

for (const width of [320, 375]) {
  test(`the ${width} px week reserves the strip, person header and visit while loading`, async ({ page }) => {
    await page.getByRole('button', { name: 'Kompakte Zeilen' }).click();
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('button', { name: 'Telefonansicht', exact: true }).click();
    await page.getByRole('button', { name: 'Ladeansicht', exact: true }).click();
    const loading = page.getByRole('status', { name: 'Kalender wird geladen' });
    const list = page.getByRole('region', { name: 'Kalenderansicht' }).locator('[data-plantafel]');
    const sizes = async (root: Locator) =>
      root.evaluate((element) => {
        const top = element.getBoundingClientRect().y;
        return [...element.querySelectorAll('[data-week-part]')]
          .filter((el) => el.getBoundingClientRect().height > 0)
          .slice(0, 3)
          .map((el) => {
            const box = el.getBoundingClientRect();
            return [box.x, box.y - top, box.width, box.height];
          });
      });
    const placeholders = await sizes(loading);
    const ready = await sizes(list);
    const planned = await loading.locator('[data-loading-visit="planned"]').evaluateAll((elements) =>
      elements.map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return { width, height };
      }),
    );
    const visit = await card(page, TITLE).boundingBox();
    if (!visit) throw new Error('Missing visit');
    expect(planned).toHaveLength(5);
    for (const first of planned) {
      expect(Math.abs(first.height - visit.height)).toBeLessThanOrEqual(8);
      expect(Math.abs(first.width - visit.width)).toBeLessThanOrEqual(8);
    }
    expect(placeholders).toHaveLength(3);
    expect(ready).toHaveLength(3);
    expect(
      Math.max(...ready.flat().map((n, i) => Math.abs(n - (placeholders.flat()[i] ?? 0)))),
    ).toBeLessThanOrEqual(8);
  });
}

test('recorded work prevents a free day even with actual hours hidden across four weeks', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Parken beginnen', exact: true }).click();
  await page.getByRole('button', { name: 'Vier Wochen', exact: true }).click();
  await page.getByRole('button', { name: 'Telefonansicht', exact: true }).click();
  const tuesday = page.getByRole('region', { name: 'Di 8.9.', exact: true });
  await expect(tuesday).toContainText('Arbeitszeit erfasst');
  await expect(tuesday).not.toContainText('Ganzer Tag frei');
});

test('the phone groups visits by person with the week total and only calls an unfiltered workday free', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Telefonansicht', exact: true }).click();
  const monday = page.getByRole('region', { name: 'Mo 7.9.', exact: true });
  const tuesday = page.getByRole('region', { name: 'Di 8.9.', exact: true });
  await expect(monday.getByText('Ganzer Tag frei')).toHaveCount(2);
  await expect(tuesday.getByText('Alex Test', { exact: true })).toHaveCount(1);
  await expect(tuesday).toContainText('2 von 56 Std.');
  await page.getByRole('button', { name: 'Nach Prüfauftrag suchen' }).click();
  await expect(monday).not.toContainText('Ganzer Tag frei');
  await expect(tuesday).toContainText('Keine Termine für diese Auswahl.');
});
