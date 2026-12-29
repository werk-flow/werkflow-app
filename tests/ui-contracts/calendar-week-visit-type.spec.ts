import { expect, test, type Locator } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { boardCell, card, loadingRow, openCalendarContract } from './calendar-views-support';

async function loadingVisits(placeholders: Locator) {
  return placeholders.evaluateAll((frames) =>
    frames.map((frame) => {
      const [glyph, text, place, time] = Array.from(
        frame.querySelectorAll('[data-slot="skeleton"]'),
        (part) => part.getBoundingClientRect(),
      );
      const box = frame.getBoundingClientRect();
      if (!glyph || !text || !place || !time) throw new Error('Missing loading visit');
      return {
        height: box.height,
        start: text.x - box.x,
        lines: [text, place, time].map((line) => [line.y - box.y, line.height]),
        icon: glyph.width,
      };
    }),
  );
}

for (const compact of [false, true]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${compact ? 'compact' : 'comfortable'} week in ${scheme} scales the title and time without covering the place or series mark`, async ({
      page,
    }) => {
      await openCalendarContract(page, 'calendar-board');
      await page.addStyleTag({ content: appFonts() });
      const started = card(page, 'Begonnener Termin');
      await expect(started).toHaveAccessibleName(/07:00 · 1 h.*begonnen oder vergangen/);
      await expect(started.getByText('07:00 · 1 h', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Gleichzeitige Termine' }).click();
      const visit = card(page, 'Heizung im Dachgeschoss');
      const title = visit.getByText('Heizung im Dachgeschoss kontrollieren', { exact: true });
      const place = visit.getByText(/Wohnungsbaugesellschaft/);
      const time = visit.getByText('09:00 – 11:00', { exact: true });
      await expect(visit).toHaveAccessibleName(/09:00–11:00.*Konflikt.*Serientermin/);
      await page.getByRole('button', { name: 'Ladeansicht' }).click();
      const loading = page.getByRole('status', { name: 'Kalender wird geladen' });
      const placeholder = loadingRow(loading, 0).locator('[data-loading-visit="week"]');
      const series = visit.getByRole('img', { name: 'Serientermin' });
      await expect(title).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (compact) await page.getByRole('button', { name: 'Kompakte Zeilen' }).click();
      await switchScheme(page, scheme);
      for (const width of [768, 1280, 1535, 1536, 1920, 1535]) {
        await page.setViewportSize({ width, height: 900 });
        const wide = width >= 1536;
        await expect(title).toHaveCSS('font-size', wide ? '13px' : '12px');
        await expect(title).toHaveCSS('font-weight', '600');
        await expect(place).toHaveCSS('font-size', wide ? '12px' : '11px');
        await expect(time).toHaveCSS('font-feature-settings', '"ss20"');
        expect(await time.textContent()).toBe('09:00\u202f–\u202f11:00');
        await expect(time).toHaveCSS('font-size', wide ? '16px' : '14px');
        expect(await time.evaluate((line) => line.scrollWidth <= line.clientWidth)).toBe(true);
        const [heading, address, interval, repeat, frame] = await Promise.all(
          [title, place, time, series, visit].map((element) => element.boundingBox()),
        );
        if (!heading || !address || !interval || !repeat || !frame)
          throw new Error('Missing week visit detail');
        const icon = await visit.evaluate((button) => {
          const bounds = button.querySelector('svg')?.getBoundingClientRect();
          return bounds && { width: bounds.width, right: bounds.right };
        });
        if (!icon) throw new Error('Missing visit icon');
        const height = wide ? 65.5 : 58.9;
        const minimum = compact ? height : wide ? 86.5 : 84;
        const samples = await loadingVisits(placeholder);
        expect(samples.length).toBeGreaterThan(0);
        for (const sample of samples) {
          expect(sample.height).toBeCloseTo(minimum, 1);
          expect(sample.icon).toBe(icon.width);
          expect(sample.start).toBe(heading.x - frame.x);
          expect(sample.lines).toEqual(
            [heading, address, interval].map((line) => [line.y - frame.y, line.height]),
          );
        }
        const cell = await boardCell(page, 'r1', '2026-09-08').boundingBox();
        if (!cell) throw new Error('Missing visit day');
        expect(frame.x - cell.x).toBe(wide ? 7 : 6);
        expect(cell.x + cell.width - frame.x - frame.width).toBe(wide ? 6 : 5);
        expect(heading.height).toBeCloseTo(wide ? 16.9 : 15.6, 1);
        expect(address.height).toBeCloseTo(wide ? 15.6 : 14.3, 1);
        expect(interval.height).toBe(wide ? 16 : 14);
        expect(heading.y - frame.y).toBe(wide ? 7 : 6);
        if (compact) {
          expect(frame.height).toBeCloseTo(height, 1);
          expect(frame.y + frame.height - interval.y - interval.height).toBeCloseTo(wide ? 8 : 7, 1);
        } else {
          expect(frame.height).toBeGreaterThanOrEqual(minimum);
          if (width === 768) expect(frame.height).toBeGreaterThan(minimum);
        }
        expect(icon.width).toBe(13);
        expect(heading.x - icon.right).toBe(5);
        expect(heading.width).toBeGreaterThan(18);
        expect(address.x - frame.x).toBe(wide ? 11 : 9);
        expect(heading.y + heading.height).toBeLessThan(address.y);
        expect(address.y + address.height).toBeLessThan(interval.y);
        expect(address.x + address.width).toBeLessThanOrEqual(repeat.x);
        expect(repeat.x + repeat.width).toBeLessThan(frame.x + frame.width);
        expect(interval.y + interval.height).toBeLessThan(frame.y + frame.height);
      }
    });
  }
}
