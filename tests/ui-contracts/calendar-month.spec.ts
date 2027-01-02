import { expect, test, type Locator } from '@playwright/test';
import { armPress, releasePress, samplePress } from '../../lib/testing/interaction-audit/browser';
import { measureInteractions } from '../../lib/testing/interaction-audit/measure';
import { switchScheme } from '../../lib/testing/scheme';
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
  await openCalendarContract(page, 'calendar-month');
  await expect(card(page, 'Monatsauftrag')).toBeVisible();
  await expect(card(page, 'Monatsauftrag')).not.toHaveAttribute('data-locked', '');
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

test('a started span takes the first free lane after a crowded day and stays locked in both places', async ({
  page,
}) => {
  await expect(card(page, 'Solarthermie')).toHaveAttribute('data-locked', '');
  // Two appointments with the same title and time differ only by their job number.
  await expect(card(page, 'Solarthermie')).toHaveAccessibleName(
    /Solarthermie, A-126.*begonnen oder vergangen/,
  );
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

test('recorded time in the month names the employee', async ({ page }) => {
  const block = monthDay(page, '2026-06-03').getByRole('button', { name: /Alex Test/ });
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

  test("today's number owns its press, and its fill answers a touch in the first frame", async ({ page }) => {
    const today = monthCell(page, '2026-06-15');
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      const identity = { role: 'admin', id: 'calendar-month', width: 1280, scheme };
      expect(await measureInteractions(page, identity, today)).toEqual([]);
    }

    // The fill covers its button, so the button's own paint would pass a press nobody sees.
    const fill = today.getByText('15', { exact: true });
    const box = await fill.boundingBox();
    if (!box) throw new Error("Missing today's fill");
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const layers = '[role=dialog]';
    expect((await armPress(fill, { ...point, layers })).point).toEqual(point);
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    const { before, after } = await samplePress(page, { cancelMouse: false });
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await releasePress(page, layers);
    expect(after).not.toBe(before);
  });

  test('an employee opens a day from the month and sees their recorded hour', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Persönlich' }).tap();
    await monthCell(page, '2026-06-03').tap();
    const own = page.getByRole('region', { name: 'Alex Test', exact: true });
    await expect(own.getByRole('button', { name: /Arbeit.*08:00/ })).toBeVisible();
  });

  for (const standard of [14, 18]) {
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

  test('at 320 the month fits seven day targets with marks and no hidden cards', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 812 });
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

for (const width of [375, 1280]) {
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
  await expect(card(page, 'Erster Termin')).toHaveAttribute('data-visit-family', 'problem');
  await expect(card(page, 'Monatsauftrag')).toHaveAttribute('data-visit-family', 'planned');
  await day.getByRole('button', { name: '+2 mehr' }).click();
  const all = monthDayPopover(page, '2026-06-17');
  await expect(all.getByText(/Berufsschule/)).toBeVisible();
  await expect(all.locator('[data-calendar-card]')).toHaveCount(4);
  await expect(all.getByRole('button', { name: /Vierter Termin.*Konflikt/ })).toHaveAttribute(
    'data-visit-family',
    'problem',
  );
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(all.getByText('A-125', { exact: true })).toBeVisible();
});
