import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

test.describe('wrapped fractional balance', () => {
  previewContract(1280, 13, true);
});

test.describe('touch desktop', () => {
  test.use({ hasTouch: true });
  previewContract(1280, 2);
});

for (const [width, count] of [
  [1280, 0],
  [1280, 1],
  [375, 13],
  [320, 13],
] as const)
  previewContract(width, count);

function previewContract(width: number, count: number, fractional = false) {
  test(`the vacation preview keeps the next section in place at ${width}px with ${count} requests`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.addInitScript(() => {
      window.vacationRead = Promise.withResolvers<void>();
    });
    await openContractFixture(page, 'own-vacation', {
      stylesheet: true,
      extraCss:
        appFonts() +
        'main {padding-inline:16px;container:detail / inline-size} @media(min-width:768px){main{width:352px}}',
    });
    const section = page.getByRole('region', { name: 'Urlaub & Abwesenheit' });
    await expect(section.locator('[data-slot=skeleton]')).not.toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    const bottom = () => section.evaluate((node) => node.getBoundingClientRect().bottom);
    const before = await bottom();
    await page.evaluate(
      ({ length, fractional }) => {
        const vacation = window.uiContractOwnVacation;
        vacation.entitlementDays = fractional ? 33 : 30;
        vacation.fractionalDays = fractional;
        const [request] = vacation.requests;
        if (!request) throw new Error('Expected one request');
        vacation.requests = Array.from({ length }, (_, i) => ({
          ...request,
          id: String(i),
          status: i === 0 || i === 1 ? 'pending' : 'withdrawn',
        }));
        window.vacationRead?.resolve();
      },
      { length: count, fractional },
    );
    await expect(section.getByRole('button', { name: 'Urlaub beantragen' })).toBeEnabled();
    const rows = section.getByRole('listitem');
    await expect(rows).toHaveCount(Math.min(count, 1));
    expect(await bottom()).toBe(before);
    if (width === 1280) return;
    const toggle = section.getByRole('button', { name: 'Alle 13 anzeigen · 1 offen', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const button = await toggle.boundingBox();
    const heading = await section.getByRole('heading', { name: 'Meine Urlaubsanträge' }).boundingBox();
    if (!button || !heading) throw new Error('Expected the vacation heading and the disclosure');
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    expect(heading.y + heading.height).toBeLessThanOrEqual(button.y + button.height);
    await toggle.click();
    await expect(rows).toHaveCount(count);
    const less = section.getByRole('button', { name: 'Weniger anzeigen' });
    await expect(less).toHaveAttribute('aria-expanded', 'true');
    await less.click();
    await expect(rows).toHaveCount(1);
    expect(await bottom()).toBe(before);
  });
}

// The person's own vacation section: a refused step says so and keeps what is there, and the request
// fits the phone and the desktop without moving while the days are counted.

const WITHDRAW = 'Urlaubsantrag vom 02.11.2026 – 06.11.2026 zurückziehen';

/** Answers the page's write number `count`, the only one sent since the last answer. */
async function answerWrite(page: Page, count: number, refusal: string | null) {
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls.length)).toBe(count);
  await page.evaluate((answer) => window.uiContractWrites.answer?.(answer), refusal);
}

test('a refused withdrawal keeps the request and says why, an accepted one shows its new state', async ({
  page,
}) => {
  await openContractFixture(page, 'own-vacation');
  const requests = page.getByRole('listitem');
  await expect(requests).toHaveText([/Ganztägig · 5 Tage \(vorläufig\)/]);
  await page.getByRole('button', { name: WITHDRAW }).click();
  await answerWrite(page, 1, 'load_failed');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: WITHDRAW })).toBeEnabled();

  await page.getByRole('button', { name: WITHDRAW }).click();
  await answerWrite(page, 2, null);
  await expect(requests).toHaveText([/Zurückgezogen/]);
  await expect(page.getByRole('button', { name: WITHDRAW })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('only a person with a personnel record reads that a request is possible', async ({ page }) => {
  await openContractFixture(page, 'own-vacation');
  const section = page.getByRole('region', { name: 'Urlaub & Abwesenheit' });
  const request = section.getByRole('button', { name: 'Urlaub beantragen' });
  await expect(section).toContainText('Anträge sind trotzdem möglich');
  await expect(request).toBeEnabled();

  // The section reads again after a withdrawal and finds no record.
  await page.evaluate(() => {
    window.uiContractOwnVacation.employeeRecordId = null;
  });
  await page.getByRole('button', { name: WITHDRAW }).click();
  await answerWrite(page, 1, null);
  await expect(request).toBeDisabled();
  await expect(section).toContainText('Zu deinem Zugang wurde keine Personalakte gefunden.');
  await expect(section).not.toContainText('Anträge sind trotzdem möglich');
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
    await answerWrite(page, 1, null);
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('listitem')).toHaveText([/02\.11\.2026/]);
    await page.getByRole('button', { name: 'Alle 2 anzeigen · 1 offen' }).click();
    await expect(page.getByRole('listitem')).toHaveText([/02\.11\.2026/, /29\.10\.2026/]);
    await page.getByRole('button', { name: /Urlaubsantrag vom 29\.10\.2026/ }).click();
    await answerWrite(page, 2, null);
    await expect(page.getByRole('listitem')).toHaveText([/02\.11\.2026/, /Zurückgezogen/]);
    await page.getByRole('button', { name: 'Weniger anzeigen' }).click();
    await expect(page.getByRole('button', { name: 'Alle 2 anzeigen', exact: true })).toBeVisible();
  });
}
