import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

/** The phone week, and a person who opens a job from it and comes back. */
async function openWeek(page: Page, role: 'admin' | 'employee', width: number) {
  await page.setViewportSize({ width, height: 640 });
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.addInitScript((hash) => {
    location.hash = hash;
  }, role);
  await openContractFixture(page, 'calendar-return', { stylesheet: true, heading: 'Kalender' });
  const pane = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  const visit = (title: string) => pane.getByRole('button', { name: title });
  const openAndReturn = async (job: string, title: string) => {
    const top = async () => (await visit(title).boundingBox())?.y ?? Infinity;
    // The person leaves right after the scroll, before the browser has reported it to the page.
    const before = await visit(title).evaluate((element, number) => {
      element.scrollIntoView({ block: 'nearest' });
      const { y } = element.getBoundingClientRect();
      window.openCalendarJob(number);
      return y;
    }, job);
    await expect(page.getByRole('heading', { name: 'Auftrag', exact: true })).toBeVisible();
    await page.goBack();
    await expect(pane).toBeVisible();
    await expect
      .poll(async () => Math.abs((await top()) - before), { message: `${title} after ${job}` })
      .toBeLessThanOrEqual(1);
  };
  return { pane, visit, openAndReturn };
}

for (const role of ['admin', 'employee'] as const) {
  for (const width of [320, 375]) {
    test(`the ${role}'s ${width} px week stands where the person left it after every return from a job`, async ({
      page,
    }) => {
      const { visit, openAndReturn } = await openWeek(page, role, width);
      await openAndReturn('A-1', 'Wartung 10. früh');
      // The router sorts the hidden pages anew from the second departure on.
      await openAndReturn('A-2', 'Wartung 10. früh');
      await openAndReturn('A-1', 'Wartung 11. spät');
    });

    test(`a date the ${role} chose at ${width} px replaces the place the week kept`, async ({ page }) => {
      const { pane, visit, openAndReturn } = await openWeek(page, role, width);
      // Near the week's end: a pane that is shorter for a moment when it shows again loses this place.
      await openAndReturn('A-1', 'Wartung 11. spät');
      await page.getByRole('button', { name: 'Heute', exact: true }).click();
      await expect(visit('Wartung 8. früh')).toBeInViewport();
      await expect(visit('Wartung 11. spät')).not.toBeInViewport();
      await openAndReturn('A-2', 'Wartung 8. früh');
      const sunday = pane.getByRole('button', { name: 'So 13.9.', exact: true });
      const sundayVisits = pane.getByRole('region', { name: 'So 13.9.', exact: true });
      await expect(sundayVisits).not.toBeInViewport();
      await sunday.click();
      await expect(sunday).toBeInViewport({ ratio: 1 });
      await expect(sundayVisits).toBeInViewport();
      await openAndReturn('A-1', 'Wartung 11. spät');
      await expect(sunday).toHaveAttribute('aria-pressed', 'true');
      await expect(sunday, 'the date strip still shows the chosen day').toBeInViewport({ ratio: 1 });
    });
  }
}
