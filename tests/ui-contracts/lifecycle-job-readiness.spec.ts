import { expect, test, type Locator, type Page } from '@playwright/test';
import { composeReadiness, type MaterialReadinessFacts } from '@/lib/dispatch/readiness';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { nextStepPanel, openContractFixture } from './open-fixture';

function assessment(material: MaterialReadinessFacts) {
  const { dimensions, unplannedReason } = composeReadiness({
    planning: { state: 'assessed', localDate: '2027-01-15', conflicts: [] },
    site: { known: true, name: 'Hof', accessNotes: null },
    travelNotes: [],
    material,
  });
  // The card reads the dimensions. Its audit snapshot is recursive JSON in Playwright's argument type.
  return { dimensions, unplannedReason, snapshot: [] };
}

async function openReadiness(page: Page, material: MaterialReadinessFacts | 'loading') {
  await page.addInitScript(
    (readiness) => {
      window.uiContractJobRecord = readiness ? 'ready' : 'loading';
      if (readiness) window.uiContractLifecycleSeed = { readiness };
    },
    material === 'loading' ? null : assessment(material),
  );
  await openContractFixture(page, 'edit-job', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return page.getByRole('region', { name: 'Einsatzbereitschaft', exact: true });
}

function box(locator: Locator) {
  return locator.evaluate((node) => node.getBoundingClientRect());
}

test('job readiness keeps short values beside their labels and follows the record spacing', async ({
  page,
}) => {
  const region = await openReadiness(page, { state: 'no_demand' });
  await expect(region.getByText('4 von 6 erfüllt', { exact: true })).toBeVisible();
  await expect(region.getByText('Nicht bewertet', { exact: true })).toHaveCount(2);
  const markers = region.locator('[data-slot="marker"]');
  await expect(markers).toHaveCount(6);
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const desktop = width >= 1280;
    const next = await box(nextStepPanel(page));
    const section = await box(region);
    expect(section.top - next.bottom, 'section spacing at ' + width).toBe(desktop ? 30 : 26);
    const site = await box(region.getByText('Einsatzort', { exact: true }));
    const value = await box(region.getByText('Hof', { exact: true }));
    const travel = await box(region.getByText('Fahrzeit', { exact: true }));
    expect(site.x > travel.x, 'three columns at desktop widths').toBe(desktop);
    expect(value.y, 'site and its value at ' + width).toBe(site.y);
    if (desktop) expect(value.left - site.right).toBeCloseTo(7, 0);
    else expect(section.right - value.right).toBeCloseTo(0, 0);
  }
});

test('each stock warning stays visible across the full width below the short checks', async ({ page }) => {
  const lines = ['Ausdehnungsgefäß für Heizungsanlage', 'Anschlussverschraubung mit Dichtung'].map(
    (itemName) => ({
      itemName,
      unit: 'piece',
      reservations: [],
      plannedQuantity: 3,
      takenQuantity: 1,
      availableQuantity: 0,
    }),
  );
  const material = { state: 'demand', lines } as const;
  const region = await openReadiness(page, material);
  const stock = assessment(material).dimensions.find((dimension) => dimension.key === 'material');
  if (!stock) throw Error('Missing material check');
  await expect(region.getByText('3 von 6 erfüllt', { exact: true })).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const bounds = await box(region);
    const checksBottom = await region
      .locator('[data-slot="marker"]')
      .evaluateAll((markers) => Math.max(...markers.map((marker) => marker.getBoundingClientRect().bottom)));
    for (const text of stock.details) {
      const warning = region.getByText(text, { exact: true });
      await expect(warning).toBeVisible();
      const detail = await box(warning);
      expect(detail.top).toBeGreaterThanOrEqual(checksBottom);
      expect(detail.width).toBeCloseTo(bounds.width, 0);
    }
  }
});

test('retrying a failed material check restores the assessment and its start action', async ({ page }) => {
  const region = await openReadiness(page, { state: 'unknown' });
  const start = nextStepPanel(page).getByRole('button', { name: 'Ausführung starten', exact: true });
  const retry = region.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeEnabled();
  await expect(start).toHaveCount(0);
  await page.evaluate(
    (readiness) => {
      const state = window.uiContractLifecycle;
      state.snapshot = { ...state.snapshot, readiness };
    },
    assessment({ state: 'no_demand' }),
  );
  await retry.press('Enter');
  await expect(region.getByText('4 von 6 erfüllt', { exact: true })).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(start).toBeEnabled();
});

const pipe = {
  itemName: 'Kupferrohr',
  unit: 'meter',
  reservations: [],
  plannedQuantity: 2,
  takenQuantity: 0.625,
  availableQuantity: 3,
};
const ring = {
  itemName: 'Dichtring',
  unit: 'piece',
  reservations: [],
  plannedQuantity: 1,
  takenQuantity: 1,
  availableQuantity: 0,
};
const supplied = { state: 'demand', lines: [pipe] } satisfies MaterialReadinessFacts;

const reserved = {
  state: 'demand',
  lines: [
    {
      ...pipe,
      plannedQuantity: 8,
      takenQuantity: 2,
      availableQuantity: 6,
      reservations: [
        { locationId: 'a', quantity: 4 },
        { locationId: 'b', quantity: 2 },
      ],
    },
  ],
} satisfies MaterialReadinessFacts;

async function recordFrame(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  // Match the space taken by the office sidebar and phone actions in the app shell.
  return page.getByRole('main').evaluate((main, width) => {
    main.style.marginInlineStart = width >= 768 ? '248px' : '0';
    main.style.setProperty('--shell-actions', width >= 768 ? '0px' : '80px');
    function measure(selector: string) {
      const element = main.querySelector(selector);
      if (!element) throw Error(selector);
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    }
    const parts = {
      next: measure('[data-pattern-region="next"]'),
      main: measure('[data-pattern-region="main"]'),
      visit: measure('section[aria-label="Einsätze"]'),
    };
    return { parts, skeletons: {}, headerRetained: false };
  }, width);
}

test.describe('office stock checks', () => {
  test.use({ deviceScaleFactor: 2 });
  for (const scheme of ['light', 'dark'] as const) {
    test(`the panel and visit stay in place with and without demand in ${scheme}`, async ({
      page,
      context,
    }) => {
      const demand = await context.newPage();
      const none = await context.newPage();
      const held = await context.newPage();
      const views = [page, demand, none, held];
      await Promise.all(views.map((view) => view.clock.setFixedTime(new Date('2026-12-29T10:00:00Z'))));
      const [, withStock, withoutStock, withReservation] = await Promise.all([
        openReadiness(page, 'loading'),
        openReadiness(demand, supplied),
        openReadiness(none, { state: 'no_demand' }),
        openReadiness(held, reserved),
      ]);
      await Promise.all(views.map((view) => switchScheme(view, scheme)));
      await expect(
        demand.getByRole('region', { name: 'Einsätze', exact: true }).getByText('08:30', { exact: true }),
      ).toBeVisible();
      await expect(withStock.getByText('Material (nicht reserviert)', { exact: true })).toBeVisible();
      const reservation = { name: 'Material und Reservierung', exact: true };
      await expect(withReservation.getByRole('link', reservation)).toBeVisible();
      const breakdown = held.getByRole('region', reservation);
      await expect(
        breakdown.getByText('Kupferrohr: 8 m geplant, 6 m offen, 6 m verfügbar, davon 6 m reserviert.', {
          exact: true,
        }),
      ).toBeVisible();
      await expect(withoutStock.getByText('Kein Materialbedarf geplant.', { exact: true })).toBeVisible();
      for (const width of [320, 375, 768, 1280, 1920]) {
        const [loading, stock, empty, booked] = await Promise.all([
          recordFrame(page, width),
          recordFrame(demand, width),
          recordFrame(none, width),
          recordFrame(held, width),
        ]);
        expect.soft(frameBreaches(loading, stock), 'demand at ' + width).toEqual([]);
        expect.soft(frameBreaches(loading, booked), 'reserved at ' + width).toEqual([]);
        expect.soft(frameBreaches(loading, empty), 'no demand at ' + width).toEqual([]);
      }
    });
  }
});

test('stock quantities stay in the open and the readiness link lands on them', async ({ page }) => {
  const material: MaterialReadinessFacts = {
    state: 'demand',
    lines: [ring, ...supplied.lines],
  };
  const checks = await openReadiness(page, material);
  const stock = assessment(material).dimensions.find((check) => check.key === 'material');
  if (!stock) throw Error('Missing material check');
  const section = page.getByRole('region', { name: stock.label, exact: true });
  await expect(checks.getByText('4 von 6 erfüllt', { exact: true })).toBeVisible();
  for (const text of stock.details) await expect(section.getByText(text, { exact: true })).toBeVisible();
  await checks.getByRole('link', { name: stock.label, exact: true }).press('Enter');
  await expect(section).toBeFocused();
  await expect(section).toBeInViewport();
});

function fourLines(availableQuantity: number) {
  return {
    state: 'demand',
    lines: [
      ring,
      { ...ring, itemName: 'Absperrventil', plannedQuantity: 2, takenQuantity: 2 },
      { ...pipe, availableQuantity },
      { ...pipe, itemName: 'Rohrdämmung', plannedQuantity: 6, takenQuantity: 0, availableQuantity: 6 },
    ],
  } satisfies MaterialReadinessFacts;
}

async function changeStock(page: Page, availableQuantity: number) {
  await page.evaluate(
    (readiness) => {
      const live = window.uiContractLifecycle;
      live.snapshot = { ...live.snapshot, readiness };
      window.calendarContract.emit('inventory_stock_levels');
    },
    assessment(fourLines(availableQuantity)),
  );
}

async function openStockRecord(page: Page) {
  await page.setViewportSize({ width: 375, height: 667 });
  const checks = await openReadiness(page, fourLines(3));
  const main = page.getByRole('main');
  await main.evaluate((node) => {
    node.style.height = '100dvh';
  });
  const start = nextStepPanel(page).getByRole('button', { name: 'Ausführung starten', exact: true });
  return { checks, start, body: main.locator('[data-page-body]') };
}

for (const from of ['link', 'breakdown'] as const) {
  test(`a live shortage moves focus from the ${from} to the inline quantities and back on restock`, async ({
    page,
  }) => {
    const { checks, start } = await openStockRecord(page);
    const shortage = assessment(fourLines(1)).dimensions.find((check) => check.key === 'material');
    if (!shortage) throw Error('Missing material check');
    const name = { name: shortage.label, exact: true };
    const link = checks.getByRole('link', name);
    const breakdown = page.getByRole('region', name);
    const warning = checks.getByRole('group', name);
    await start.press('Tab');
    await expect(link).toBeFocused();
    if (from === 'breakdown') {
      await page.keyboard.press('Enter');
      await expect(breakdown).toBeFocused();
      await expect(link).not.toBeInViewport();
    }

    await changeStock(page, 1);
    await expect(checks.getByText('3 von 6 erfüllt', { exact: true })).toBeVisible();
    await expect(link).toHaveCount(0);
    await expect(breakdown).toHaveCount(0);
    await expect(warning).toBeFocused();
    expect(await warning.evaluate((node) => node.matches(':focus-visible'))).toBe(true);
    await expect(warning).toBeInViewport({ ratio: 1 });
    for (const text of shortage.details) await expect(warning.getByText(text, { exact: true })).toBeVisible();

    await changeStock(page, 3);
    await expect(checks.getByText('4 von 6 erfüllt', { exact: true })).toBeVisible();
    await expect(warning).toHaveCount(0);
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(breakdown).toBeFocused();
  });
}

test('live material changes leave unrelated focus and scroll alone', async ({ page }) => {
  const { checks, start, body } = await openStockRecord(page);
  await checks.getByRole('link').press('Shift+Tab');
  await expect(start).toBeFocused();
  await body.evaluate((node) => {
    node.scrollTop = 100;
  });
  const scroll = () => body.evaluate((node) => node.scrollTop);
  const position = await scroll();
  expect(position).toBeGreaterThan(0);
  for (const [quantity, summary] of [
    [1, '3 von 6 erfüllt'],
    [3, '4 von 6 erfüllt'],
  ] as const) {
    await changeStock(page, quantity);
    await expect(checks.getByText(summary, { exact: true })).toBeVisible();
    await expect(start).toBeFocused();
    expect(await scroll()).toBe(position);
  }
});
