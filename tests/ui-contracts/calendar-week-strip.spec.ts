import { expect, test } from '@playwright/test';
import { EMPTY_CALENDAR_BOARD } from '@/lib/calendar/board';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const width of [320, 375]) {
  test(`the ${width} px personal week keeps the date legible and keyboard focus inside the scrolling strip`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
    await page.addInitScript(() => {
      location.hash = 'week::employee';
    });
    await openContractFixture(page, 'office-start', { stylesheet: true, extraCss: appFonts() });
    const main = page.getByRole('main').getByRole('main');
    const calendar = main.getByRole('region', { name: 'Kalenderansicht', exact: true });
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
    await page.evaluate((empty) => {
      window.calendarContract.plan = {
        jobs: [],
        board: {
          ...empty,
          rows: [
            {
              employeeRecordId: 'kim',
              userId: 'contract-caller',
              displayName: 'Kim Test',
              role: 'employee',
              hasLogin: true,
              teamId: null,
              teamName: null,
              entryDate: null,
              exitDate: null,
              accessEndDate: null,
            },
          ],
        },
      };
      window.calendarContract.resolveRead(0, '', false);
    }, EMPTY_CALENDAR_BOARD);
    await calendar.getByRole('button', { name: 'Erneut versuchen', exact: true }).press('Enter');
    const monday = calendar.getByRole('button', { name: 'Mo 7.9.', exact: true });
    const today = calendar.getByRole('button', { name: 'Heute, Di 8.9.', exact: true });
    const sunday = calendar.getByRole('button', { name: 'So 13.9.', exact: true });
    await expect(monday).toHaveAttribute('aria-pressed', 'true');
    await expect(today).toHaveAttribute('aria-current', 'date');
    await expect(sunday).not.toBeInViewport();
    await monday.press('Tab');
    await expect(today).toBeFocused();
    for (let day = 0; day < 5; day++) await page.keyboard.press('Tab');
    await expect(sunday).toBeFocused();
    await expect(sunday).toBeInViewport({ ratio: 1 });
    const outline = await sunday.evaluate((button) => {
      const style = getComputedStyle(button);
      const edge = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      const rect = button.getBoundingClientRect();
      const bounds = button.closest('[data-scroll-region]')?.getBoundingClientRect();
      if (!bounds) throw new Error('Missing date strip');
      return {
        visible: style.outlineStyle !== 'none',
        inside:
          rect.top - edge >= bounds.top &&
          rect.bottom + edge <= bounds.bottom &&
          rect.left - edge >= bounds.left &&
          rect.right + edge <= bounds.right,
      };
    });
    expect(outline).toEqual({ visible: true, inside: true });
    // A turned phone or a resized window keeps the focused date, then the selected one, with room for its outline.
    const staysInStrip = async () => {
      for (const next of [width + 55, width]) {
        await page.setViewportSize({ width: next, height: 812 });
        await expect
          .poll(() =>
            sunday.evaluate((button) => {
              const strip = button.closest('[data-scroll-region]');
              if (!strip) throw new Error('Missing date strip');
              return strip.getBoundingClientRect().right - button.getBoundingClientRect().right;
            }),
          )
          .toBeGreaterThanOrEqual(4);
        await expect(sunday).toBeInViewport({ ratio: 1 });
      }
    };
    await staysInStrip();
    await expect(sunday).toBeFocused();
    await expect(monday).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Enter');
    const section = calendar.getByRole('region', { name: 'So 13.9.', exact: true });
    await expect(section).toBeFocused();
    await expect(sunday).toHaveAttribute('aria-pressed', 'true');
    await staysInStrip();
    await expect(sunday).toHaveCSS('font-weight', '400');
    await expect(sunday.getByText('13', { exact: true })).toHaveCSS('font-weight', '700');
    const labels = main.getByText('So 13.9.', { exact: true });
    await expect(labels).toHaveCount(2);
    for (const label of await labels.all()) {
      await expect(label).toHaveCSS('font-size', '15px');
      await expect(label).toHaveCSS('font-weight', '700');
    }
    const jump = main.getByRole('button', { name: 'Heute', exact: true });
    await jump.press('Enter');
    await expect(today).toHaveAttribute('aria-pressed', 'true');
    const tuesday = calendar.getByRole('region', { name: 'Di 8.9.', exact: true });
    await expect(tuesday).toBeFocused();
    // Scroll away from today's date without selecting another day.
    await sunday.focus();
    await expect(today).not.toBeInViewport();
    await jump.press('Enter');
    await expect(tuesday).toBeFocused();
    await expect(today).toBeInViewport();
    // Today keeps the focus while a finger moves its date out of the strip.
    await sunday.evaluate((date) => date.scrollIntoView({ inline: 'end', block: 'nearest' }));
    await expect(today).not.toBeInViewport();
    await expect(tuesday).toBeFocused();
    await page.keyboard.press('t');
    await expect(today).toBeInViewport();
    await expect(tuesday).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  });
}
