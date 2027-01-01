import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { isJsonRecord } from '@/lib/supabase/json';
import {
  boardScroller,
  card,
  dayTimeline,
  dragHandleBy,
  expectBanner,
  openCalendarContract,
  saving,
  trailingResizeHandle,
  writeCount,
} from './calendar-views-support';

// The day view's resize handle against the real engine and optimistic owner
// (P1-24a, package C): the write waits for persistence, a rejection restores
// the duration and releases refresh ownership, a confirmed write offers Undo.

const TITLE = 'Prüfauftrag ziehen';

test.beforeEach(async ({ page }) => {
  await openCalendarContract(page, 'calendar-day');
  await expect(card(page, TITLE)).toBeVisible();
});

test('a resize waits for persistence and a rejected write restores the duration and releases ownership', async ({
  page,
}) => {
  await dragHandleBy(page, trailingResizeHandle(card(page, TITLE)), 60);
  await expect.poll(() => writeCount(page)).toBe(1);
  const call = await page.evaluate(() => window.calendarWriteContract.calls[0]);
  expect(call?.kind).toBe('planning');
  const input = call?.input;
  const minutes =
    isJsonRecord(input) && typeof input.estimatedDurationMinutes === 'number'
      ? input.estimatedDurationMinutes
      : 0;
  expect(minutes).toBeGreaterThan(60);
  await expect(saving(page)).toHaveText('aktiv');
  await expectBanner(page, 'Änderung wird gespeichert');
  await expect(page.getByRole('button', { name: 'Rückgängig', exact: true })).toHaveCount(0);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'reject'));
  await expectBanner(page, 'Prüfe die Verbindung');
  await expect(saving(page)).toHaveText('frei');
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBeGreaterThan(0);
});

test('a visit without a time stays readable beside the sticky name column', async ({ page }) => {
  const region = page.getByRole('region', { name: 'Kalenderansicht' });
  const scroller = region.locator('[data-calendar-scroll-container]');
  // The day opens at the working hours, so the timeline is scrolled away from midnight.
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const row = region.locator('[data-day-row-user="worker-2"]');
  const names = await row.getByRole('rowheader').boundingBox();
  const allDay = await card(page, 'Ganztägige Baustelle').boundingBox();
  if (!names || !allDay) throw new Error('Missing row header or all-day card');
  expect(allDay.x).toBeGreaterThanOrEqual(names.x + names.width - 1);
});

test('an earlier failure stays visible without hiding the later entry Undo', async ({ page }) => {
  await dragHandleBy(page, trailingResizeHandle(card(page, TITLE)), 60);
  await expect.poll(() => writeCount(page)).toBe(1);
  const timeline = await dayTimeline(page, 'worker-2').boundingBox();
  if (!timeline) throw new Error('Missing timeline');
  await dragHandleBy(page, trailingResizeHandle(card(page, 'Kurzer Termin')), timeline.width / 24 / 2);
  await expect.poll(() => writeCount(page)).toBe(2);
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'success'));
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'failure'));
  await expect(page.getByRole('alert')).toContainText('nicht');
  await page.getByRole('button', { name: 'Letzte Änderung rückgängig', exact: true }).click();
  await expect.poll(() => writeCount(page)).toBe(3);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[2]?.id)).toBe(
    await page.evaluate(() => window.calendarWriteContract.calls[1]?.id),
  );
  await page.evaluate(() => window.calendarWriteContract.complete(2, 'success'));
});

test('a confirmed resize offers Undo whose returned failure is visible and releases ownership', async ({
  page,
}) => {
  await dragHandleBy(page, trailingResizeHandle(card(page, TITLE)), 60);
  await expect.poll(() => writeCount(page)).toBe(1);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expectBanner(page, 'Termin dauert jetzt');
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect.poll(() => writeCount(page)).toBe(2);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[1]?.input)).toMatchObject({
    estimatedDurationMinutes: 60,
  });
  await expect(saving(page)).toHaveText('aktiv');
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'failure'));
  await expectBanner(page, 'Rückgängig war nicht möglich');
  await expect(saving(page)).toHaveText('frei');
});

test('resizing an expanded short visit follows its actual endpoint', async ({ page }) => {
  await expect(card(page, 'Kurzer Termin')).toHaveAccessibleName(/Kurzer Termin, 12:00–12:02/);
  await card(page, 'Kurzer Termin').press('Enter');
  expect(await page.evaluate(() => window.calendarViewContract.opened)).toContain('Kurzer Termin');
  const timeline = await dayTimeline(page, 'worker-2').boundingBox();
  if (!timeline) throw new Error('Missing timeline');
  await dragHandleBy(page, trailingResizeHandle(card(page, 'Kurzer Termin')), timeline.width / 24 / 2);
  await expect.poll(() => writeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[0]?.input)).toMatchObject({
    estimatedDurationMinutes: 30,
  });
});

test('resizing recorded time opens a reason-required correction without changing the saved block', async ({
  page,
}) => {
  const timeline = await dayTimeline(page, 'worker-2').boundingBox();
  if (!timeline) throw new Error('Missing timeline');
  const block = page
    .getByRole('region', { name: 'Kalenderansicht' })
    .getByRole('button', { name: /Arbeitszeit 07:00 bis 07:02/ });
  await dragHandleBy(page, trailingResizeHandle(block), timeline.width / 24 / 2);
  const dialog = page.getByRole('dialog', { name: 'Arbeitszeit korrigieren' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('07:30');
  expect(await writeCount(page)).toBe(0);
  await dialog.getByRole('button', { name: 'Korrektur einreichen' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Grund');
  await dialog.getByLabel('Grund').fill('Endzeit falsch erfasst');
  await dialog.getByRole('button', { name: 'Korrektur einreichen' }).click();
  await expect.poll(() => writeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[0])).toMatchObject({
    kind: 'entries',
    id: 'correction',
    input: {
      reason: 'Endzeit falsch erfasst',
      calendarAdjustment: [
        { timestamp: '2026-09-08T05:00:00.000Z' },
        { timestamp: '2026-09-08T05:30:00.000Z' },
      ],
    },
  });
  await expect(dialog.getByRole('button', { name: 'Korrektur einreichen' })).toBeDisabled();
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'failure', 'period_closed'));
  await expect(dialog.getByRole('alert')).toContainText('abgeschlossen');
  await expect(dialog.getByLabel('Grund')).toHaveValue('Endzeit falsch erfasst');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(block).toBeVisible();
});

test('the phone day list exposes short activities and visits', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Telefonansicht', exact: true }).click();
  const region = page.getByRole('region', { name: 'Kalenderansicht' });
  const travel = region.getByRole('button', { name: /Fahrt.*07:00–07:02/ });
  await expect(travel).toBeVisible();
  const pending = region.getByRole('button', { name: /Fahrt.*10:00–10:02.*Freigabe ausstehend/ });
  await expect(pending).toBeVisible();
  await travel.click();
  expect(await page.evaluate(() => window.calendarViewContract.opened.length)).toBe(1);
  await expect(card(page, 'Kurzer Termin')).toHaveAccessibleName(/2 min/);
  await card(page, 'Kurzer Termin').click();
  expect(await page.evaluate(() => window.calendarViewContract.opened)).toContain('Kurzer Termin');
  expect(await writeCount(page)).toBe(0);
});

test('every day card names a person who left, on the timeline, in the all-day tray and on a phone', async ({
  page,
}) => {
  const left = 'Ausgeschieden: Erik Lindner';
  await page.getByRole('button', { name: 'Mit Ausgeschiedenem', exact: true }).click();
  // The timed card shows the warning; the compact all-day card says it in its name.
  await expect(card(page, 'Heizung zu zweit am Tag')).toContainText(left);
  await expect(card(page, 'Baustelle zu zweit ganztägig')).toHaveAccessibleName(new RegExp(`${left}$`));
  // A minimum-width card may clip its chip; its title line carries the warning icon.
  const short = card(page, 'Kurz zu zweit');
  // The icon's <title> is its only text.
  const icon = short.locator('svg').filter({ hasText: left });
  await expect(icon).toBeVisible();
  expect(
    await icon.evaluate((svg) => {
      const box = svg.getBoundingClientRect();
      return svg.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }),
  ).toBe(true);

  await page.getByRole('button', { name: 'Telefonansicht', exact: true }).click();
  await expect(card(page, 'Heizung zu zweit am Tag')).toContainText(left);
  await expect(card(page, 'Baustelle zu zweit ganztägig')).toContainText(left);
});

test('a 72 px day visit shows its time, customer and address inside the shortest lane', async ({ page }) => {
  await page.getByRole('button', { name: 'Mit Ausgeschiedenem' }).click();
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.addStyleTag({ content: appFonts() });
  const width = 72;
  await boardScroller(page).evaluate((el, hour) => {
    el.style.width = `${160 + 13 * hour}px`;
    el.style.height = '200px';
  }, width);
  const visit = card(page, TITLE);
  await expect.poll(async () => (await visit.boundingBox())?.width).toBe(width);
  await visit.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const title of ['Entfallener Termin', 'Frühe Kontrolle']) {
    const marked = card(page, title);
    await expect(marked).toHaveAccessibleName(
      title === 'Frühe Kontrolle' ? /begonnen.*Ausgeschieden/ : /Entfallener Termin/,
    );
    if (title === 'Entfallener Termin') await expect(marked.getByText('Abgesagt')).toBeVisible();
  }
  const box = await visit.boundingBox();
  if (!box) throw new Error('Missing visit');
  for (const text of [TITLE, '09:00 · 1 h', 'Musterkunde', 'Musterstraße 12']) {
    const field = visit.getByText(text, { exact: true });
    expect(await field.count(), text).toBe(1);
    const bounds = await field.boundingBox();
    if (!bounds) throw new Error(`Missing ${text}`);
    expect(bounds.x).toBeGreaterThanOrEqual(box.x);
    expect(bounds.y).toBeGreaterThanOrEqual(box.y);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(box.x + box.width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(box.y + box.height);
    if (text.startsWith('09:00'))
      expect(await field.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});
