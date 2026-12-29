import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { card, openCalendarContract } from './calendar-views-support';

test('week visits scale the title and time together without covering the place or series mark', async ({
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
  const time = visit.getByText('09:00–11:00', { exact: true });
  const series = visit.getByRole('img', { name: 'Serientermin' });
  await expect(title).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const compact of [false, true]) {
    if (compact) await page.getByRole('button', { name: 'Kompakte Zeilen' }).click();
    for (const width of [768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const wide = width === 1920;
      await expect(title).toHaveCSS('font-size', wide ? '13px' : '12px');
      await expect(title).toHaveCSS('font-weight', '600');
      await expect(place).toHaveCSS('font-size', '12px');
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
  }
});
