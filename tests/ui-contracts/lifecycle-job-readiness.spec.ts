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

const shortageFacts = {
  state: 'demand',
  lines: ['Ausdehnungsgefäß für Heizungsanlage', 'Anschlussverschraubung mit Dichtung'].map((itemName) => ({
    itemName,
    plannedQuantity: 3,
    takenQuantity: 1,
    availableQuantity: 0,
  })),
} satisfies MaterialReadinessFacts;

test('each stock warning stays visible in full between the visit and the material it is about', async ({
  page,
}) => {
  const checks = await openReadiness(page, shortageFacts);
  const stock = assessment(shortageFacts).dimensions.find((dimension) => dimension.key === 'material');
  if (!stock) throw Error('Missing material check');
  await expect(checks.getByText('3 von 6 erfüllt', { exact: true })).toBeVisible();
  const shortage = page.getByRole('region', { name: stock.label, exact: true });
  const visit = page.getByRole('region', { name: 'Einsätze', exact: true });
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const bounds = await box(shortage);
    if (width === 375) expect(bounds.top).toBeGreaterThanOrEqual((await box(visit)).bottom);
    for (const text of stock.details) {
      await expect(checks.getByText(text, { exact: true })).toHaveCount(0);
      const warning = shortage.getByText(text, { exact: true });
      await expect(warning).toBeVisible();
      expect((await box(warning)).width).toBeCloseTo(bounds.width, 0);
    }
  }
  await checks.getByRole('link', { name: stock.label, exact: true }).press('Enter');
  await expect(shortage).toBeFocused();
  await expect(shortage).toBeInViewport();
});

test('the job record spells out each different conflict once beside a material shortage', async ({
  page,
}) => {
  const north = 'Team Nord: Termin überschneidet sich.';
  const south = 'Team Süd: Termin überschneidet sich.';
  const details = [north, south, north];
  await page.addInitScript((warnings) => {
    window.uiContractJobRecord = 'ready';
    window.uiContractLifecycleSeed = {
      readiness: {
        dimensions: [
          { key: 'capacity', label: 'Kapazität', state: 'warning', details: warnings },
          { key: 'material', label: 'Material', state: 'warning', details: ['Kupferrohr: 2 m fehlen.'] },
        ],
        unplannedReason: null,
        snapshot: [],
      },
    };
  }, details);
  await openContractFixture(page, 'edit-job');
  const region = page.getByRole('region', { name: 'Einsatzbereitschaft', exact: true });
  await expect(region.getByRole('link', { name: 'Material', exact: true })).toBeVisible();
  await expect(region.getByText(north, { exact: true })).toBeVisible();
  await expect(region.getByText(south, { exact: true })).toBeVisible();
  const shortage = page.getByRole('region', { name: 'Material', exact: true });
  await expect(shortage.getByText('Kupferrohr: 2 m fehlen.', { exact: true })).toBeVisible();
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

const supplied = {
  state: 'demand',
  lines: [{ itemName: 'Kupferrohr', plannedQuantity: 2, takenQuantity: 0.625, availableQuantity: 3 }],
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
      const views = [page, demand, none];
      await Promise.all(views.map((view) => view.clock.setFixedTime(new Date('2026-12-29T10:00:00Z'))));
      const [, withStock, withoutStock] = await Promise.all([
        openReadiness(page, 'loading'),
        openReadiness(demand, supplied),
        openReadiness(none, { state: 'no_demand' }),
      ]);
      await Promise.all(views.map((view) => switchScheme(view, scheme)));
      await expect(
        demand.getByRole('region', { name: 'Einsätze', exact: true }).getByText('08:30', { exact: true }),
      ).toBeVisible();
      await expect(withStock.getByText('Material (nicht reserviert)', { exact: true })).toBeVisible();
      await expect(withoutStock.getByText('Kein Materialbedarf geplant.', { exact: true })).toBeVisible();
      for (const width of [320, 375, 768, 1280, 1920]) {
        const [loading, stock, empty] = await Promise.all([
          recordFrame(page, width),
          recordFrame(demand, width),
          recordFrame(none, width),
        ]);
        expect.soft(frameBreaches(loading, stock), 'demand at ' + width).toEqual([]);
        expect.soft(frameBreaches(loading, empty), 'no demand at ' + width).toEqual([]);
      }
    });
  }

  test('a shortage leaves the panel and the visit in place', async ({ page, context }) => {
    const short = await context.newPage();
    const views = [page, short];
    await Promise.all(views.map((view) => view.clock.setFixedTime(new Date('2026-12-29T10:00:00Z'))));
    await Promise.all([openReadiness(page, 'loading'), openReadiness(short, shortageFacts)]);
    await expect(
      short.getByRole('region', { name: 'Material (nicht reserviert)', exact: true }),
    ).toBeVisible();
    for (const width of [320, 375, 768, 1280, 1920]) {
      const [loading, shortage] = await Promise.all(views.map((view) => recordFrame(view, width)));
      if (!loading || !shortage) throw Error('Missing record frame at ' + width);
      expect.soft(frameBreaches(loading, shortage), 'shortage at ' + width).toEqual([]);
    }
  });
});

test('stock quantities stay in the open and the readiness link lands on them', async ({ page }) => {
  const material: MaterialReadinessFacts = {
    state: 'demand',
    lines: [
      { itemName: 'Dichtring', plannedQuantity: 1, takenQuantity: 1, availableQuantity: 0 },
      ...supplied.lines,
    ],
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
      { itemName: 'Dichtring', plannedQuantity: 1, takenQuantity: 1, availableQuantity: 0 },
      { itemName: 'Absperrventil', plannedQuantity: 2, takenQuantity: 2, availableQuantity: 0 },
      { itemName: 'Kupferrohr', plannedQuantity: 2, takenQuantity: 0.625, availableQuantity },
      { itemName: 'Rohrdämmung', plannedQuantity: 6, takenQuantity: 0, availableQuantity: 6 },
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
  test(`a live shortage and its restock keep the keyboard on the material check from the ${from}`, async ({
    page,
  }) => {
    const { checks, start } = await openStockRecord(page);
    const shortage = assessment(fourLines(1)).dimensions.find((check) => check.key === 'material');
    if (!shortage) throw Error('Missing material check');
    const name = { name: shortage.label, exact: true };
    const link = checks.getByRole('link', name);
    const quantities = page.getByRole('region', name);
    await start.press('Tab');
    await expect(link).toBeFocused();
    for (const [available, summary] of [
      [1, '3 von 6 erfüllt'],
      [3, '4 von 6 erfüllt'],
    ] as const) {
      if (from === 'breakdown') {
        await page.keyboard.press('Enter');
        await expect(quantities).toBeFocused();
      }
      await changeStock(page, available);
      await expect(checks.getByText(summary, { exact: true })).toBeVisible();
      // The quantities change their place, so their focus moves to the link that leads there.
      await expect(link).toBeFocused();
      await expect(link).toBeInViewport();
      await expect(quantities).toHaveCount(1);
    }
    await page.keyboard.press('Enter');
    await expect(quantities).toBeFocused();
    await expect(quantities).toBeInViewport();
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
