import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { isJsonRecord } from '@/lib/supabase/json';
import {
  beginDragToPoint,
  boardScroller,
  card,
  dayTimeline,
  dragGhost,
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

test('desktop rows grow with the available height and keep readable cards', async ({ page }) => {
  const region = page.getByRole('region', { name: 'Kalenderansicht' });
  const scroller = region.locator('[data-calendar-scroll-container]');
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const viewportWidth = await scroller.evaluate((element) => element.clientWidth);
  await expect
    .poll(async () => (await dayTimeline(page, 'worker').boundingBox())?.width ?? 0)
    .toBeGreaterThanOrEqual(((viewportWidth - 160) / 13) * 24 - 1);
  const employeeRow = region.locator('[data-day-row-user="worker"]');
  const before = await employeeRow.boundingBox();
  if (!before) throw new Error('Missing employee row');
  expect(before.height).toBeGreaterThanOrEqual(96);
  await scroller.evaluate((element) => {
    element.style.height = '1000px';
  });
  await expect
    .poll(async () => (await employeeRow.boundingBox())?.height ?? 0)
    .toBeGreaterThan(before.height);
  // A sparse calendar must not turn one employee's card into a full-height column.
  expect((await employeeRow.boundingBox())?.height ?? 0).toBeLessThanOrEqual(288);
  const fits = await scroller.evaluate((element) => {
    const grid = element.querySelector('[data-day-view]');
    return grid !== null && grid.getBoundingClientRect().height >= element.clientHeight;
  });
  expect(fits).toBe(true);
  const bounds = await card(page, TITLE).boundingBox();
  expect(bounds?.height ?? 0).toBeGreaterThanOrEqual(90);
  await page.screenshot({ path: test.info().outputPath('desktop-day.png'), fullPage: true });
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

test('a card dropped past midnight is refused at the pointer and never written', async ({ page }) => {
  const source = await card(page, TITLE).boundingBox();
  const bounds = await dayTimeline(page, 'worker').boundingBox();
  if (!source || !bounds) throw new Error('The card or the timeline has no layout.');
  await beginDragToPoint(page, card(page, TITLE), {
    x: bounds.x + bounds.width - 4,
    y: source.y + source.height / 2,
  });
  await expect(dragGhost(page)).toHaveAttribute('data-state', 'refused');
  await expect(dragGhost(page)).toContainText('über Mitternacht');
  const contained = await dragGhost(page).evaluate((element) => {
    const message = element.querySelector('[data-ghost-message]');
    if (!message) return false;
    const box = element.getBoundingClientRect();
    const text = message.getBoundingClientRect();
    return (
      text.bottom <= box.bottom &&
      text.right <= box.right &&
      box.right <= innerWidth &&
      box.bottom <= innerHeight
    );
  });
  expect(contained).toBe(true);
  await page.mouse.up();
  expect(await writeCount(page)).toBe(0);
});

test('resizing an expanded short visit follows its actual endpoint', async ({ page }) => {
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

test('the phone day list exposes short activities and visits without a cropped timeline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Telefonansicht', exact: true }).click();
  const region = page.getByRole('region', { name: 'Kalenderansicht' });
  const travel = region.getByRole('button', { name: /Fahrt.*07:00–07:02/ });
  await expect(travel).toBeVisible();
  const pending = region.getByRole('button', { name: /Fahrt.*10:00–10:02.*Freigabe ausstehend/ });
  await expect(pending).toBeVisible();
  for (const width of [390, 375]) {
    await page.setViewportSize({ width, height: 812 });
    const box = await pending.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeLessThanOrEqual(52);
    expect(await boardScroller(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  const bounds = await travel.boundingBox();
  expect(bounds?.height).toBeGreaterThanOrEqual(44);
  expect(bounds?.width).toBeGreaterThan(250);
  await travel.click();
  expect(await page.evaluate(() => window.calendarViewContract.opened.length)).toBe(1);
  await expect(card(page, 'Kurzer Termin')).toHaveAccessibleName(/2 min/);
  await card(page, 'Kurzer Termin').click();
  expect(await page.evaluate(() => window.calendarViewContract.opened)).toContain('Kurzer Termin');
  expect(
    await region
      .locator('[data-calendar-scroll-container]')
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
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
  // A minimum-width card may clip its chip; its title line carries the warning icon, clear of the end
  // resize handle that covers the card's last 16 px, so the icon itself takes the pointer.
  const short = card(page, 'Kurz zu zweit');
  // The icon's <title> is its only text.
  const icon = short.locator('svg').filter({ hasText: left });
  await expect(icon).toBeVisible();
  const [cardBox, iconBox] = await Promise.all([short.boundingBox(), icon.boundingBox()]);
  if (!cardBox || !iconBox) throw new Error('The short card or its warning icon has no box.');
  expect(iconBox.x + iconBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width - 16);
  expect(
    await icon.evaluate((svg) => {
      const box = svg.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return hit === svg || svg.contains(hit);
    }),
  ).toBe(true);

  await page.getByRole('button', { name: 'Telefonansicht', exact: true }).click();
  await expect(card(page, 'Heizung zu zweit am Tag')).toContainText(left);
  await expect(card(page, 'Baustelle zu zweit ganztägig')).toContainText(left);
});

test('the whole now dot stays centred below the pinned hour axis through zoom and scroll', async ({
  page,
}) => {
  const grid = page.getByRole('grid', { name: 'Tageskalender' });
  const scroller = boardScroller(page);
  const axis = grid.getByRole('columnheader', { name: 'Uhrzeit' });
  const indicator = grid.locator('[data-calendar-now]');
  const measure = async () => {
    const bottom = await axis.evaluate((el) => el.getBoundingClientRect().bottom);
    return indicator.evaluate((el, edge) => {
      const line = el.getBoundingClientRect();
      const dot = el.lastElementChild?.getBoundingClientRect();
      if (!dot) throw new Error('Missing now dot');
      return {
        size: [dot.width, dot.height],
        top: dot.top - edge,
        aligned: Math.abs(dot.x + dot.width / 2 - line.x - line.width / 2) * devicePixelRatio <= 1,
      };
    }, bottom);
  };
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const expected = { size: [8, 8], top: 0, aligned: true };
  expect(await measure()).toEqual(expected);
  const initial = await axis.evaluate((el) => el.clientWidth);
  await scroller.evaluate((el) => {
    el.style.height = '160px';
    el.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -25, clientX: 450 }));
    el.scrollTop = 80;
    el.scrollLeft += 40;
  });
  await expect.poll(() => axis.evaluate((el) => el.clientWidth)).toBeGreaterThan(initial);
  expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await measure()).toEqual(expected);

  // The bounding box alone misses a sticky name cell painting over the disc.
  const rail = grid.getByRole('columnheader', { name: 'Mitarbeiter' });
  const edge = await rail.evaluate((cell) => cell.getBoundingClientRect().right);
  const x = await indicator.evaluate((el) => el.getBoundingClientRect().x + 1);
  await scroller.evaluate((el, shift) => {
    el.scrollLeft += shift;
  }, x - edge);
  const marker = indicator.locator('div');
  const dot = await marker.boundingBox();
  if (!dot) throw new Error('Missing now dot at the name column');
  expect(dot.x + 4).toBeCloseTo(edge, 0);
  const strip = await page.screenshot({
    clip: { x: dot.x, y: dot.y + 3, width: 8, height: 1 },
    scale: 'css',
  });
  const painted = await page.evaluate(
    async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const context = new OffscreenCanvas(8, 1).getContext('2d');
      if (!context) throw new Error('Missing pixel reader');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, 8, 1).data;
      return pixels.filter((red, i) => i % 4 === 0 && red > (pixels[i + 1] ?? 0)).length;
    },
    `data:image/png;base64,${strip.toString('base64')}`,
  );
  expect(painted).toBe(8);
  // One pixel puts the line's right edge exactly against the rail, with no visible area.
  for (const shift of [1, 20]) {
    await scroller.evaluate((el, dx) => el.scrollBy(dx, 0), shift);
    await expect(marker).toBeHidden();
    await scroller.evaluate((el, dx) => el.scrollBy(dx, 0), -shift);
    await expect(marker).toBeVisible();
  }
});

test('a short visit keeps its true extent and a keyboard path at 768', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 812 });
  const visit = card(page, 'Kurzer Termin');
  await expect(visit).toHaveAccessibleName(/Kurzer Termin, 12:00–12:02/);
  const title = visit.getByText('Kurzer Termin', { exact: true });
  await expect(title).toHaveCSS('overflow-wrap', 'normal');
  await expect(title).toHaveCSS('text-overflow', 'ellipsis');
  await expect(visit.locator('svg')).toHaveCSS('width', '12px');
  await expect(visit.locator('span[aria-hidden=true]')).toHaveCSS('width', '2px');
  await visit.press('Enter');
  expect(await page.evaluate(() => window.calendarViewContract.opened)).toContain('Kurzer Termin');
});

test('moving the pointer during a drag commits no day rows', async ({ page }) => {
  const box = await card(page, TITLE).boundingBox();
  if (!box) throw new Error('Missing visit');
  const y = box.y + box.height / 2;
  await beginDragToPoint(page, card(page, TITLE), { x: box.x + 100, y });
  await expect(dragGhost(page)).toBeVisible();
  const before = await page.evaluate(() => window.calendarViewContract.commits);
  await page.mouse.move(box.x + 220, y, { steps: 10 });
  expect(await page.evaluate(() => window.calendarViewContract.commits)).toBe(before);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await writeCount(page)).toBe(0);
});

for (const width of [72, 86, 129]) {
  test(`a ${width} px day visit shows its time, customer and address inside the shortest lane`, async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Mit Ausgeschiedenem' }).click();
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.addStyleTag({ content: appFonts() });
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
      const bounds = await marked.getByText(title, { exact: true }).boundingBox();
      expect(bounds?.width, title).toBeGreaterThanOrEqual(32);
    }
    const box = await visit.boundingBox();
    if (!box) throw new Error('Missing visit');
    expect(box.height).toBeLessThanOrEqual(90);
    for (const text of [TITLE, '09:00 · 1 h', 'Musterkunde', 'Musterstraße 12']) {
      const field = visit.getByText(text, { exact: true });
      expect(await field.count(), text).toBe(1);
      const bounds = await field.boundingBox();
      if (!bounds) throw new Error(`Missing ${text}`);
      expect(bounds.x).toBeGreaterThanOrEqual(box.x);
      expect(bounds.y).toBeGreaterThanOrEqual(box.y);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(box.x + box.width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(box.y + box.height);
      expect(bounds.width).toBeGreaterThanOrEqual(text === TITLE ? 32 : 50);
      expect(bounds.height).toBeGreaterThanOrEqual(14);
      expect(bounds.height).toBeLessThanOrEqual(text === TITLE ? 32 : 16);
      if (text.startsWith('09:00'))
        expect(await field.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(field).toHaveCSS('overflow', 'hidden');
      await expect(field).toHaveCSS('text-overflow', 'ellipsis');
    }
  });
}
