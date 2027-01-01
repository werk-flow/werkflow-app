import { expect, test } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

const days = [
  ['2026-12-18', 'Freitag'],
  ['2026-12-25', '1. Weihnachtstag'],
] as const;

for (const [date, label] of days) {
  test(`employee day keeps its loading geometry on ${date} in light`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${date}T09:00:00Z`));
    await page.setViewportSize({ width: 375, height: 812 });
    await switchScheme(page, 'light');
    await openContractFixture(page, 'calendar-day-loading', {
      stylesheet: true,
      extraCss: appFonts(),
      heading: 'Tagesansicht',
    });
    await expect(page.getByRole('status', { name: 'Kalender wird geladen' })).toBeVisible();
    await startSkeletonGeometry(page);
    const loading = await readSkeletonGeometry(page);
    await page.getByRole('button', { name: 'Einträge zeigen' }).click();
    const day = page.getByRole('main').locator(`[data-day-view="${date}"]`);
    await expect(day.getByText('Keine Einträge für diesen Tag.')).toBeVisible();
    const ready = await readSkeletonGeometry(page);
    await stopSkeletonGeometry(page);
    expect(frameBreaches(loading, ready)).toEqual([]);
    expect(loading.skeletons['content:0']?.[0]?.height).toBe(20);
    expect(loading.parts['content:0']?.height).toBe(ready.parts['content:0']?.height);
    await expect(day.getByText(label, { exact: true })).toBeVisible();
    await expect(day.locator('[data-slot=empty-state]')).toHaveText(
      date === '2026-12-18'
        ? 'Keine Einträge für diesen Tag. Der Tag ist frei.'
        : 'Keine Einträge für diesen Tag.',
    );
  });
}

test('an employee sees Saturday marked as a non-working day', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T09:00:00Z'));
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'calendar-day-loading', { stylesheet: true, heading: 'Tagesansicht' });
  await page.getByRole('button', { name: 'Einträge zeigen' }).click();
  await expect(page.getByRole('main').getByText('Kein Arbeitstag', { exact: true })).toBeVisible();
});

for (const [date, note, holidays] of [
  ['2026-12-26', 'Urlaub', ['2. Weihnachtstag']],
  ['2026-12-19', 'Kein Arbeitstag', []],
] as const) {
  test(`office phone names the holiday once and keeps personal context on ${date}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${date}T09:00:00Z`));
    await page.setViewportSize({ width: 375, height: 812 });
    await openContractFixture(page, 'calendar-day-loading', { stylesheet: true, heading: 'Tagesansicht' });
    await page.getByRole('button', { name: 'Büro' }).click();
    await page.getByRole('button', { name: 'Einträge zeigen' }).click();
    const day = page.getByRole('main');
    const person = day.getByRole('region', { name: 'Alex Test' });
    await expect(person.getByText(note)).toBeVisible();
    expect(await day.getByText(/Weihnachtstag/).allTextContents()).toEqual(holidays);
    await expect(person.locator('[data-slot=empty-state]')).toHaveText('Keine Einträge für diesen Tag.');
  });
}

test('the loading day opens at the same hour with the same person rail and lane at 1280', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-18T09:00:00Z'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await switchScheme(page, 'light', { reducedMotion: 'reduce' });
  await openContractFixture(page, 'calendar-day-loading', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Tagesansicht',
  });
  const main = page.getByRole('main');
  await main.evaluate((el) => {
    const viewport = el.closest<HTMLElement>('[data-calendar-scroll-container]');
    if (viewport) viewport.style.width = '100%';
  });
  await expect.poll(() => main.evaluate((el) => el.clientWidth)).toBe(1280);
  const positions = () =>
    main.evaluate((el) => {
      const rail = el.querySelector('[role=rowheader]')?.getBoundingClientRect();
      const five = el.querySelector('[aria-label=Uhrzeit]')?.children[5]?.getBoundingClientRect();
      if (!rail || !five) throw new Error('Missing day rail or 05:00');
      return [rail.x, rail.width, rail.y, rail.height, Math.round(five.x)];
    });
  const loading = await positions();
  await page.getByRole('button', { name: 'Einträge zeigen' }).click();
  await expect(main.getByRole('grid', { name: 'Tageskalender' })).toBeVisible();
  await expect.poll(positions).toEqual(loading);
});
