import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

// The person's own vacation section: a refused step says so and keeps what is there, and the request
// fits the phone and the desktop without moving while the days are counted.

const WITHDRAW = 'Urlaubsantrag vom 02.11.2026 – 06.11.2026 zurückziehen';

test('a refused withdrawal keeps the request and says why, an accepted one shows its new state', async ({
  page,
}) => {
  await openContractFixture(page, 'own-vacation');
  const requests = page.getByRole('listitem');
  await expect(requests).toHaveText([/Ganztägig · 5 Tage \(vorläufig\)/]);
  await page.evaluate(() => {
    window.uiContractOwnVacation.refusal = 'load_failed';
  });
  await page.getByRole('button', { name: WITHDRAW }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: WITHDRAW })).toBeEnabled();

  await page.evaluate(() => {
    window.uiContractOwnVacation.refusal = null;
  });
  await page.getByRole('button', { name: WITHDRAW }).click();
  await expect(requests).toHaveText([/Zurückgezogen/]);
  await expect(page.getByRole('button', { name: WITHDRAW })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const width of [375, 1280]) {
  test(`at ${width} px the request keeps its height while the days are counted, and lands in the list`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.clock.setFixedTime(new Date('2026-10-29T10:00:00Z'));
    await openContractFixture(page, 'own-vacation', { stylesheet: true });
    await page.getByRole('button', { name: 'Urlaub beantragen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Urlaub beantragen' });
    const form = dialog.locator('form');
    const height = async () => (await form.boundingBox())?.height;

    await expect(dialog.getByText('Urlaubstage werden berechnet…')).toBeVisible();
    const counting = await height();
    await page.evaluate(() => window.uiContractOwnVacation.count?.());
    await expect(dialog.getByText('Berechnete Urlaubstage: 1 Tag')).toBeVisible();
    expect(await height()).toBe(counting);

    const start = await dialog.getByRole('group', { name: 'Von' }).boundingBox();
    const end = await dialog.getByRole('group', { name: 'Bis' }).boundingBox();
    if (!start || !end) throw new Error('Both dates must be visible in the form');
    const leave = dialog.getByRole('button', { name: 'Abbrechen' });
    if (width === 375) {
      expect(end.y).toBeGreaterThan(start.y + start.height);
      // The phone's sheet closes at its corner; its one button takes the whole width.
      await expect(leave).toBeHidden();
    } else {
      expect(end.y).toBeCloseTo(start.y);
      await expect(leave).toBeVisible();
    }

    await dialog.getByRole('button', { name: 'Antrag einreichen' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('listitem')).toHaveText([/29\.10\.2026/, /02\.11\.2026/]);
  });
}
