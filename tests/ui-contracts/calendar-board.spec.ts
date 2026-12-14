import { expect, test } from '@playwright/test';
import {
  boardCell,
  boardHighlight,
  boardRowCard,
  card,
  dragGhost,
  dragPointer,
  expectBanner,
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
  await expect(day('Mo 7.9.')).toContainText('Urlaub – Bea Zwei (angefragt)');
  await expect(day('Mi 9.9.').locator('[data-calendar-bar]')).toHaveCount(0);
  for (const label of ['Do 10.9.', 'Fr 11.9.']) {
    await expect(day(label)).toContainText('Abwesend – Bea Zwei (bis auf Weiteres)');
  }
  await expect(day('Fr 11.9.')).toContainText('Urlaub – Alex Test');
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
