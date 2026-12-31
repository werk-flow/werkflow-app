import { expect, test, type Locator, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { recordRenders } from './render-recorder';
import {
  card,
  dragGhost,
  dragPointer,
  expectBanner,
  isDragging,
  monthCell,
  monthDay,
  monthDayPopover,
  openCalendarContract,
  saving,
  writeCount,
} from './calendar-views-support';

// The month grid against the real engine and optimistic owner (P1-24a,
// package D): a date drop writes the planning entry optimistically, the
// overflow of a day opens in a popover, and releasing on the source cell
// writes nothing.

test.beforeEach(async ({ page }) => {
  await recordRenders(page, { name: 'MonthDayCell', prop: 'index' });
  await openCalendarContract(page, 'calendar-month');
  await expect(card(page, 'Monatsauftrag')).toBeVisible();
  await expect(card(page, 'Monatsauftrag')).not.toHaveAttribute('data-locked', '');
});

test('month weeks fill a tall desktop without collapsing their content', async ({ page }) => {
  const scroller = page
    .getByRole('region', { name: 'Kalenderansicht' })
    .locator('[data-calendar-scroll-container]');
  await scroller.evaluate((element) => {
    element.style.height = '1000px';
  });
  await expect
    .poll(() =>
      scroller.evaluate((element) => {
        const grid = element.querySelector('[data-month-view]');
        return grid !== null && Math.abs(grid.getBoundingClientRect().height - element.clientHeight) <= 1;
      }),
    )
    .toBe(true);
  await expect(card(page, 'Monatsauftrag')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('desktop-month.png'), fullPage: true });
});

test('a date drop moves the visit optimistically and a refusal restores it', async ({ page }) => {
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-16'));
  await expect(
    monthDay(page, '2026-06-16').locator('[data-calendar-card]').filter({ hasText: 'Monatsauftrag' }),
  ).toBeVisible();
  await expect.poll(() => writeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.calendarWriteContract.calls[0]?.input)).toMatchObject({
    plannedDate: '2026-06-16',
  });
  await expect(saving(page)).toHaveText('aktiv');
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'failure', 'stale_occurrence'));
  await expectBanner(page, 'Der Termin wurde inzwischen geändert. Die aktuelle Ansicht wurde geladen.');
  await expect(
    monthDay(page, '2026-06-15').locator('[data-calendar-card]').filter({ hasText: 'Monatsauftrag' }),
  ).toBeVisible();
  await expect(saving(page)).toHaveText('frei');
});

test('a day with more visits than fit shows „+n mehr" and lists them all in a popover', async ({ page }) => {
  const day = monthDay(page, '2026-06-17');
  await expect(day.locator('[data-calendar-card]')).toHaveCount(3);
  await expect(card(page, 'Erster Termin')).toHaveAttribute('data-visit-family', 'problem');
  await expect(card(page, 'Monatsauftrag')).toHaveAttribute('data-visit-family', 'planned');
  await day.getByRole('button', { name: '+1 mehr' }).click();
  const popover = monthDayPopover(page, '2026-06-17');
  await expect(popover.locator('[data-calendar-card]')).toHaveCount(4);
  await expect(popover.getByText('Vierter Termin')).toBeVisible();
  await expect(popover.getByRole('button', { name: /Vierter Termin.*Konflikt/ })).toHaveAttribute(
    'data-visit-family',
    'problem',
  );
});

test('a failed first write cancels dependent queued moves and allows a fresh gesture', async ({ page }) => {
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-16'));
  await expect.poll(() => writeCount(page)).toBe(1);
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-18'));
  await expect(
    monthDay(page, '2026-06-18').locator('[data-calendar-card]').filter({ hasText: 'Monatsauftrag' }),
  ).toBeVisible();
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'failure'));
  await expect(saving(page)).toHaveText('frei');
  expect(await writeCount(page)).toBe(1);
  await expect(
    monthDay(page, '2026-06-15').locator('[data-calendar-card]').filter({ hasText: 'Monatsauftrag' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('nicht');
  await expect(page.getByRole('button', { name: 'Rückgängig', exact: true })).toHaveCount(0);
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-18'));
  await expect.poll(() => writeCount(page)).toBe(2);
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'success'));
  await expect(saving(page)).toHaveText('frei');
  await expect(
    monthDay(page, '2026-06-18').locator('[data-calendar-card]').filter({ hasText: 'Monatsauftrag' }),
  ).toBeVisible();
});

test('a failed second move restores the last confirmed position', async ({ page }) => {
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-16'));
  await expect.poll(() => writeCount(page)).toBe(1);
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-18'));
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect.poll(() => writeCount(page)).toBe(2);
  // The queued move names the version the first one was saved as, or the user's own save would refuse it.
  expect(await page.evaluate(() => window.calendarWriteContract.calls[1]?.input)).toMatchObject({
    shown: { version: 4 },
  });
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'failure'));
  await expect(saving(page)).toHaveText('frei');
  await expect(
    monthDay(page, '2026-06-16').locator('[data-calendar-card]').filter({ hasText: 'Monatsauftrag' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('nicht');
});

test('the same date is not a change: releasing on the source cell writes nothing', async ({ page }) => {
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-15'));
  await expect(isDragging(page)).toHaveCount(0);
  expect(await writeCount(page)).toBe(0);
});

test('failed Undo cancels a dependent gesture and preserves the confirmed position', async ({ page }) => {
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-16'));
  await expect.poll(() => writeCount(page)).toBe(1);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect.poll(() => writeCount(page)).toBe(2);
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-18'));
  await page.evaluate(() => window.calendarWriteContract.complete(1, 'failure'));
  await expect(saving(page)).toHaveText('frei');
  expect(await writeCount(page)).toBe(2);
  await expect(
    monthDay(page, '2026-06-16').locator('[data-calendar-card]').filter({ hasText: 'Monatsauftrag' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('nicht');
});

test('dragging across dates paints a valid target without rendering the day cells again', async ({
  page,
}) => {
  const renders = () => page.evaluate(() => window.uiContractRenders.length);
  const initial = await renders();
  expect(initial).toBe(35);
  const before = await page.evaluate(() => window.calendarViewContract.commits);
  await dragPointer(page, card(page, 'Monatsauftrag'), monthCell(page, '2026-06-16'), {
    release: false,
    moves: 25,
  });
  const highlight = page.getByRole('grid', { name: 'Monatskalender' }).locator('[data-month-highlight]');
  await expect(highlight).toBeVisible();
  await expect(highlight).toHaveAttribute('data-state', 'valid');
  expect(await page.evaluate(() => window.calendarViewContract.commits)).toBe(before);
  expect(await renders()).toBe(initial);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(highlight).toBeHidden();
  expect(await writeCount(page)).toBe(0);
});

test('at 768 the locked visit leaves room for its title and overflow still shows job numbers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 900 });
  const visit = card(page, 'Solarthermie');
  await expect(visit).toHaveAttribute('data-locked', '');
  const title = visit.getByText('Solarthermie', { exact: true });
  expect(await title.evaluate((element) => element.clientWidth)).toBeGreaterThan(30);
  await expect(visit).toHaveAccessibleName(/Solarthermie.*A-126/);
  await expect(visit.getByText('A-126')).toBeHidden();
  await page.getByRole('button', { name: 'Parkplatz öffnen' }).click();
  await expect(page.getByRole('complementary', { name: 'Parkplatz' })).toBeVisible();
  expect(await title.evaluate((element) => element.clientWidth)).toBeGreaterThan(30);
  const rows = await weekBoxes(page.getByRole('grid', { name: 'Monatskalender' }));
  expect(new Set(rows.map((row) => row.width)).size).toBe(1);
  await monthDay(page, '2026-06-17').getByRole('button', { name: '+1 mehr' }).click();
  await expect(monthDayPopover(page, '2026-06-17').getByText('A-125')).toBeVisible();
});

test('a started span takes the first free lane after a crowded day and stays locked in both places', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Überschneidung' }).click();
  await expect(monthDay(page, '2026-06-10').getByRole('button', { name: /mehr/ })).toHaveCount(0);
  const span = card(page, 'Badsanierung');
  await expect(page.getByRole('gridcell').filter({ hasText: 'Badsanierung' })).toHaveAttribute(
    'aria-colspan',
    '3',
  );
  await expect(span).toHaveAttribute('data-locked', '');
  await expect(span).toHaveAccessibleName(/begonnen oder vergangen/);
  await monthDay(page, '2026-06-09').getByRole('button', { name: '+1 mehr' }).click();
  const copy = monthDayPopover(page, '2026-06-09').getByRole('button', { name: /Badsanierung/ });
  await expect(copy).toHaveAttribute('data-locked', '');
  await expect(copy).toHaveAccessibleName(/begonnen oder vergangen/);
});

async function reserveDesktopRail(page: Page) {
  // Reserve the desktop rail alongside the same CalendarColumn and ParkplatzPanel used in the app.
  await page.addStyleTag({ content: appFonts() + 'body { padding-left: 248px; }' });
  await page.evaluate(() => document.fonts.ready);
}

test('at 1280 the sidebar and parking panel leave the visit title legible', async ({ page }) => {
  await reserveDesktopRail(page);
  const numbered = card(page, 'Heizkreis');
  await expect(numbered).toHaveAccessibleName(/Heizkreis.*AUF-2026-001/);
  const title = numbered.getByText('Heizkreis', { exact: true });
  expect(await title.evaluate((element) => element.clientWidth)).toBeGreaterThan(30);
  await expect(numbered.getByText('AUF-2026-001')).not.toBeInViewport();
  await page.getByRole('button', { name: 'Parkplatz öffnen' }).click();
  const short = card(page, 'Solarthermie').getByText('Solarthermie', { exact: true });
  expect(await short.evaluate((element) => element.clientWidth)).toBeGreaterThan(30);
  await page.getByRole('button', { name: 'Parkplatz schließen' }).click();
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect(card(page, 'Solarthermie').getByText('A-126')).toBeInViewport();
});

test('at 1280 the parking panel cannot squeeze the name out of a work block', async ({ page }) => {
  await reserveDesktopRail(page);
  const block = monthDay(page, '2026-06-03').getByRole('button', { name: /Alex Test/ });
  const range = block.getByText(/^\d\d:\d\d–\d\d:\d\d$/);
  await expect(range).toBeInViewport();
  await page.getByRole('button', { name: 'Parkplatz öffnen' }).click();
  expect(await block.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(block.getByText('Alex Test')).toBeInViewport();
  await expect(range).not.toBeInViewport();
});

test('the time range fits at 1280 and gives way to the name at 768', async ({ page }) => {
  const block = monthDay(page, '2026-06-03').getByRole('button', { name: /Alex Test/ });
  const range = block.getByText(/^\d\d:\d\d–\d\d:\d\d$/);
  await expect(range).toBeVisible();
  expect(await block.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(range).toBeHidden();
  await expect(block.getByText('Alex Test')).toBeVisible();
});

test('the planning shortcut appears on hover and on keyboard focus', async ({ page }) => {
  const cell = monthCell(page, '2026-06-15');
  const plan = cell.getByRole('button', { name: 'Termin am 15.6. planen' });
  await expect(plan).toHaveCSS('opacity', '0');
  await cell.hover();
  await expect(plan).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await cell.focus();
  await page.keyboard.press('Tab');
  await expect(plan).toBeFocused();
  await expect(plan).toHaveCSS('opacity', '1');
});

test.describe('month on touch screens', () => {
  test.use({ hasTouch: true });

  test('the phone day list keeps a 44 px recorded hour at a 14 px default font', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: 14 } });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Persönlich' }).tap();
    const calendar = page.getByRole('region', { name: 'Kalenderansicht' });
    await calendar.evaluate((element) => element.setAttribute('data-field-worker', ''));
    await monthCell(page, '2026-06-03').tap();
    const hour = calendar.getByRole('button', { name: /Arbeit.*08:00/ });
    await expect(hour).toBeVisible();
    expect(await hour.evaluate((item) => item.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  });

  test('an employee can tap the bottom edge of a month appointment at 844 px', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.getByRole('button', { name: 'Persönlich' }).tap();
    const grid = page.getByRole('grid', { name: 'Monatskalender' });
    await grid.evaluate((element) => element.setAttribute('data-field-worker', ''));
    const first = card(page, 'Erster Termin');
    await first.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    expect(
      await first.evaluate((element) => {
        const { left, width, bottom } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(left + width / 2, bottom - 2));
      }),
      'the next appointment must not intercept the bottom of the first',
    ).toBe(true);
  });

  test('an employee’s untimed appointment fits its tray after rotation to 844 px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Persönlich' }).tap();
    await page.getByRole('region', { name: 'Kalenderansicht' }).evaluate((element) => {
      element.setAttribute('data-field-worker', '');
    });
    await monthCell(page, '2026-06-09').tap();
    const visit = card(page, 'Badsanierung');
    await expect(visit).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    const tray = page.getByLabel('Ohne Uhrzeit', { exact: true }).filter({ hasText: 'Badsanierung' });
    await expect(tray).toBeVisible();
    const bounds = await tray.boundingBox();
    const box = await visit.boundingBox();
    if (!bounds || !box) throw new Error('Missing untimed appointment or tray');
    expect(box.y).toBeGreaterThanOrEqual(bounds.y);
    expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height);
  });

  for (const standard of [14, 16, 18]) {
    test(`at 320 with a ${standard}px default font every date stays in its loading column`, async ({
      page,
    }) => {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Page.setFontSizes', { fontSizes: { standard } });
      await page.setViewportSize({ width: 320, height: 812 });
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
        `${standard}px`,
      );
      const grid = page.getByRole('grid', { name: 'Monatskalender' });
      const loading = page.getByRole('status', { name: 'Kalender wird geladen' });
      await page.getByRole('button', { name: 'Monat laden' }).tap();
      const headers = loading.locator('[role="columnheader"]');
      await expect(headers).toHaveCount(7);
      const columns = await horizontalBounds(headers);
      const tracks = Array.from({ length: 5 }, () => columns).flat();
      expect(await horizontalBounds(loading.locator('[role="gridcell"]'))).toEqual(tracks);
      expect(await loading.evaluate((element) => element.scrollWidth)).toBe(320);

      await page.getByRole('button', { name: 'Monat zeigen' }).tap();
      await expect(grid.getByRole('button')).toHaveCount(35);
      await expect(grid.locator('[aria-current="date"]')).toHaveAttribute('data-month-cell', '2026-06-15');
      expect(await horizontalBounds(grid.getByRole('columnheader'))).toEqual(columns);
      expect(await horizontalBounds(grid.getByRole('gridcell'))).toEqual(tracks);
      for (const personal of [false, true]) {
        if (personal) {
          await page.getByRole('button', { name: 'Persönlich' }).tap();
          // The contract mounts the calendar without the employee shell's target sizing.
          await grid.evaluate((element) => element.setAttribute('data-field-worker', ''));
        }
        const buttons = await grid.getByRole('button').evaluateAll((items) =>
          items.map((item) => {
            const { left, right, width, height } = item.getBoundingClientRect();
            return { left, right, width, height, date: item.getAttribute('data-month-day-number') };
          }),
        );
        expect(buttons).toHaveLength(35);
        for (const [index, button] of buttons.entries()) {
          const track = tracks[index];
          if (!track) throw new Error(`Missing loading cell at index ${index}`);
          expect(Math.min(button.width, button.height), `Target for ${button.date}`).toBeGreaterThanOrEqual(
            44,
          );
          expect(button.left).toBeGreaterThanOrEqual(0);
          expect(button.right).toBeLessThanOrEqual(320);
          expect(button.left).toBeGreaterThanOrEqual(track.left);
          expect(button.right).toBeLessThanOrEqual(track.right);
          const previous = buttons[index - 1];
          if (previous && index % 7 !== 0) expect(previous.right).toBeLessThanOrEqual(button.left);
        }
        expect(await grid.evaluate((element) => element.scrollWidth)).toBe(320);
      }
    });
  }

  for (const width of [375, 768]) {
    test(`at ${width} releasing a long press inside the parking panel cannot schedule a job underneath`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.getByRole('button', { name: 'Parkplatz öffnen' }).tap();
      const source = page.getByRole('complementary', { name: 'Parkplatz' }).getByText('Geparkter Auftrag');
      await source.tap({ trial: true });
      const box = await source.boundingBox();
      if (!box) throw new Error('Missing parked job');
      const point = {
        pointerId: 7,
        pointerType: 'touch',
        button: 0,
        clientX: box.x + 10,
        clientY: box.y + 8,
      };
      await source.dispatchEvent('pointerdown', { ...point, buttons: 1 });
      await expect(dragGhost(page)).toBeVisible();
      await source.dispatchEvent('pointerup', point);
      await expect(dragGhost(page)).toBeHidden();
      expect(await writeCount(page)).toBe(0);
    });
  }

  for (const width of [320, 375, 390]) {
    test(`at ${width} the month fits seven day targets with marks and no hidden cards`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      const grid = page.getByRole('grid', { name: 'Monatskalender' });
      await expect(grid.locator('[data-calendar-card]')).toHaveCount(0);
      await expect(grid.getByRole('button')).toHaveCount(35);
      await expect(monthCell(page, '2026-06-17')).toContainText('+1');
      expect(
        await grid.evaluate(
          (element) =>
            element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().right <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await grid.getByRole('button').evaluateAll((buttons) =>
          buttons.every((button) => {
            const { width, height } = button.getBoundingClientRect();
            return width >= 44 && height >= 44;
          }),
        ),
      ).toBe(true);
      await page.getByRole('button', { name: 'Mit Abwesenheit' }).tap();
      const closure = monthCell(page, '2026-06-17');
      await expect(closure).toHaveAccessibleName(/Betriebsruhe, 5 Einträge/);
      await expect(closure.getByText('17', { exact: true })).toHaveCSS('text-decoration-line', 'underline');
      await expect(closure.getByRole('button')).toHaveCSS('text-decoration-line', 'none');
      await expect(closure.getByRole('button')).toContainText('+2');
      await expect(closure.locator('[aria-hidden="true"]')).toHaveCount(3);
      await page.getByRole('button', { name: 'Persönlich' }).tap();
      await monthCell(page, '2026-06-17').tap();
      await expect(card(page, 'Vierter Termin')).toBeVisible();
    });
  }

  test('the label of a closure day takes no press of its own and shows its full text on hover', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: 'Mit Abwesenheit' }).click();
    const day = monthCell(page, '2026-06-17');
    await expect(day.getByText('Betriebsruhe', { exact: true })).toHaveCSS('pointer-events', 'none');
    await expect(day).toHaveAttribute('title', 'Betriebsruhe');
  });

  test('at 768 the office can plan without hover and employees see no planning control', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(card(page, 'Monatsauftrag')).toBeVisible();
    const plan = page.getByRole('button', { name: 'Termin am 15.6. planen' });
    await expect(plan).toHaveCSS('opacity', '1');
    await page.getByRole('button', { name: 'Persönlich' }).tap();
    await expect(plan).toHaveCount(0);
  });

  test('at 375 the day list moves the same visit to a new date and confirms the save', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await monthCell(page, '2026-06-15').tap();
    await card(page, 'Monatsauftrag').tap();
    await page.getByRole('button', { name: 'Verschieben …' }).tap();
    await page.getByRole('button', { name: 'Kalender öffnen' }).tap();
    await page.getByRole('button', { name: 'Dienstag, 16. Juni 2026' }).tap();
    await page.getByRole('button', { name: 'Verschieben', exact: true }).tap();
    await expect.poll(() => writeCount(page)).toBe(1);
    expect(await page.evaluate(() => window.calendarWriteContract.calls[0])).toMatchObject({
      id: 'm1',
      input: { plannedDate: '2026-06-16' },
    });
    await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
    await expectBanner(page, 'Termin wurde auf 16.6. verschoben.');
    await expect(card(page, 'Monatsauftrag')).toHaveCount(0);
    await expect(saving(page)).toHaveText('frei');
  });
});

async function horizontalBounds(items: Locator) {
  return items.evaluateAll((elements) =>
    elements.map((element) => {
      const { left, right } = element.getBoundingClientRect();
      return { left, right };
    }),
  );
}

async function weekBoxes(region: Locator) {
  return region.locator('[role="row"]').evaluateAll((rows) =>
    rows.map((row) => {
      const { width, height } = row.getBoundingClientRect();
      return { width, height };
    }),
  );
}

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`at ${width} loading and ready share the weekday line and week heights with and without a date`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const ready = page.getByRole('grid', { name: 'Monatskalender' });
    const loading = page.getByRole('status', { name: 'Kalender wird geladen' });
    await page.getByRole('button', { name: 'Ohne Datum laden' }).click();
    await expect(loading.locator('[role="gridcell"]')).toHaveCount(35);
    const five = await weekBoxes(loading);
    await page.getByRole('button', { name: 'Monat zeigen' }).click();
    await expect.poll(() => weekBoxes(ready)).toEqual(five);
    await page.getByRole('button', { name: 'März' }).click();
    await expect(ready.locator('[data-month-cell]')).toHaveCount(42);
    const six = await weekBoxes(ready);
    expect(new Set(six.slice(1).map((row) => Math.round(row.height))).size).toBe(1);
    await page.getByRole('button', { name: 'Monat laden' }).click();
    await expect(loading.locator('[role="gridcell"]')).toHaveCount(42);
    expect(await weekBoxes(loading)).toEqual(six);
  });
}

test('a closure with a spanning absence keeps three lanes, and overflow lists the whole day', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Mit Abwesenheit' }).click();
  const day = monthCell(page, '2026-06-17');
  await expect(day).toHaveAccessibleName(/Betriebsruhe, 5 Einträge/);
  await expect(day.locator('[data-calendar-card]')).toHaveCount(2);
  await expect(page.getByRole('gridcell').filter({ hasText: 'Berufsschule' })).toHaveAttribute(
    'aria-colspan',
    '3',
  );
  await day.getByRole('button', { name: '+2 mehr' }).click();
  const all = monthDayPopover(page, '2026-06-17');
  await expect(all.getByText(/Berufsschule/)).toBeVisible();
  await expect(all.locator('[data-calendar-card]')).toHaveCount(4);
});
