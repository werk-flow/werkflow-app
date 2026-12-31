import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const role of ['admin', 'employee'] as const) {
  test(`${role} pages the complete history without splitting an activity or losing its day`, async ({
    page,
  }) => {
    const office = role === 'admin';
    await page.setViewportSize({ width: office ? 1280 : 375, height: 800 });
    await page.addInitScript(() => {
      window.longHistory = true;
    });
    await openContractFixture(page, `entry-history-${role}`, { stylesheet: true });
    const history = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
    const pages = history.getByRole('navigation', { name: 'Zeiteinträge' });
    const rows = history.locator('[data-time-entry]:visible');
    await expect(pages).toContainText(office ? '1–50 von 102' : '1–50 von 51');
    await expect(rows).toHaveCount(50);
    const day = history.getByRole('heading', { level: 3 });
    if (!office) await expect(day).toHaveCount(1);
    const heading = office ? '' : await day.innerText();
    await pages.getByRole('button', { name: 'Weiter' }).click();
    if (office) await pages.getByRole('button', { name: 'Weiter' }).click();
    await expect(pages).toContainText(office ? '101–102 von 102' : '51–51 von 51');
    await expect(rows).toHaveCount(office ? 2 : 1);
    if (!office) await expect(day).toHaveText(heading);
    for (const row of await rows.all()) {
      await expect(row.getByRole('button', { name: 'Korrigieren', exact: true })).toBeEnabled();
    }
    await pages.getByRole('button', { name: 'Zurück' }).click();
    await expect(rows).toHaveCount(50);
    if (office) {
      // Page two disappears during a refresh. Its return must not move the reader.
      const refresh = history.getByRole('button', { name: 'Einträge aktualisieren' });
      await page.evaluate(() => {
        window.longHistory = false;
      });
      await refresh.click();
      await expect(rows).toHaveCount(6);
      await page.evaluate(() => {
        window.longHistory = true;
      });
      await refresh.click();
      await expect(pages).toContainText('1–50 von 102');
    }
  });
}

function firstRowTop(nodes: Element[]) {
  return Math.min(...nodes.map((node) => node.getBoundingClientRect().top));
}

test('the employee day stays above its activities and the first row keeps its loading position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => {
    window.holdHistory = true;
    window.longHistory = true;
  });
  await openContractFixture(page, 'entry-history-employee', { stylesheet: true, extraCss: appFonts() });
  const history = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
  const loadingRows = history.locator('[data-slot="list-row"][data-skeleton]');
  await expect(loadingRows).toHaveCount(5);
  await page.evaluate(() => document.fonts.ready);
  const loadingDays = history.locator('h3');
  await expect(loadingDays).toHaveCount(2);
  expect(
    await loadingDays.evaluateAll((days) =>
      days.map((day) => ({
        height: day.getBoundingClientRect().height,
        activities: day.nextElementSibling?.childElementCount,
      })),
    ),
  ).toEqual([
    { height: 34, activities: 3 },
    { height: 34, activities: 2 },
  ]);
  const actions = loadingRows.locator(':scope > :last-child > [data-slot="skeleton"]:first-child');
  await expect(actions).toHaveCount(5);
  for (const action of await actions.all()) await expect(action).toHaveCSS('height', '44px');
  expect(
    await actions.evaluateAll((buttons) =>
      buttons.map((button) => button.nextElementSibling?.getBoundingClientRect().height ?? 0),
    ),
  ).toEqual([44, 0, 0, 44, 0]);
  const loadingTop = await loadingRows.evaluateAll(firstRowTop);
  await page.evaluate(() => window.releaseHistory());
  const day = history.getByRole('heading', { level: 3 });
  await expect(day).toHaveText('Montag, 7. September 2026');
  await expect(day).toHaveCSS('height', '34px');
  await expect(day).toHaveCSS('font-size', '12px');
  await expect(day).toHaveCSS('font-weight', '500');
  // The heading face only ships at 600. The day needs the variable text face.
  await expect(day).toHaveCSS('font-family', /--font-text/);
  const rows = history.locator('[data-time-entry]');
  await expect(rows).toHaveCount(50);
  const firstTop = await rows.evaluateAll(firstRowTop);
  expect(Math.abs(firstTop - loadingTop)).toBeLessThanOrEqual(4);
  await history.getByRole('navigation', { name: 'Zeiteinträge' }).scrollIntoViewIfNeeded();
  await expect(day).toBeInViewport();
});

for (const [role, width] of [
  ['employee', 320],
  ['buero', 375],
] as const) {
  test(`the ${role} phone filter keeps its icon and touch target as history downloads at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      window.holdApprovalDownloads = [];
    });
    await openContractFixture(page, `entry-history-${role}`, {
      stylesheet: true,
      extraCss: appFonts() + 'main { padding-inline: 1rem; }',
    });
    const history = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
    const placeholder = history.locator('[data-slot="skeleton"]:visible').filter({ hasText: /^Filter$/ });
    await expect(placeholder).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const waiting = await placeholder.boundingBox();
    const icon = await placeholder.locator('svg').boundingBox();
    expect(icon).toMatchObject({ width: 15, height: 15 });
    expect(waiting?.height).toBe(44);
    await page.evaluate(() => {
      for (const release of window.holdApprovalDownloads ?? []) release();
    });
    const filter = history.getByRole('button', { name: 'Filter', exact: true });
    await expect(filter).toBeVisible();
    expect(await filter.boundingBox()).toEqual(waiting);
    expect(await filter.locator('svg').boundingBox()).toEqual(icon);
    expect(await history.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  });
}

test('the phone shows the active status after the sheet closes and clears it from the chip', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openContractFixture(page, 'entry-history-employee', { stylesheet: true });
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  await sheet.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Abgelehnt' }).click();
  await sheet.getByRole('button', { name: 'Ergebnisse anzeigen' }).click();
  await expect(page.getByRole('main').getByText('Keine Einträge gefunden', { exact: true })).toBeVisible();
  const counted = page.getByRole('button', { name: /^Filter\s*1$/ });
  await expect(counted).toBeFocused();
  await expect(counted).toHaveCSS('height', '44px');
  expect(await counted.locator('svg').boundingBox()).toMatchObject({ width: 15, height: 15 });
  await page.getByRole('button', { name: 'Status: Abgelehnt entfernen' }).click();
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
  await expect(page.getByRole('heading', { level: 3 })).toBeVisible();
});

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the history holds its heading, toolbar and first result at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      window.holdHistory = true;
    });
    await openContractFixture(page, 'entry-history-admin', { stylesheet: true, extraCss: appFonts() });
    const history = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
    const results =
      width >= 768 ? history.getByRole('table') : history.locator('[data-slot="list-row"]:visible');
    const rows = width >= 768 ? results.locator('tbody tr') : results;
    await expect(results).not.toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    const positions = () =>
      Promise.all([
        history
          .getByRole('heading', { name: 'Zeiteinträge', exact: true })
          .evaluate((node) => node.getBoundingClientRect().top),
        history
          .getByRole('button', { name: 'Einträge aktualisieren' })
          .evaluate((node) => node.getBoundingClientRect().top),
        results.evaluateAll(firstRowTop),
      ]);
    const waiting = await positions();
    const loadingTop = await rows.evaluateAll(firstRowTop);
    await page.evaluate(() => window.releaseHistory());
    await expect(history.getByText('6 Einträge gefunden')).toBeVisible();
    const ready = await positions();
    // Leave the other half of the 8 px allowance for the correction above the list.
    expect(Math.abs((await rows.evaluateAll(firstRowTop)) - loadingTop)).toBeLessThanOrEqual(4);
    expect(
      Math.max(...ready.map((y, index) => Math.abs(y - (waiting[index] ?? Infinity)))),
    ).toBeLessThanOrEqual(8);
  });
}

// The isolated fixture has a bare main. Give it PageBody's scrollport and responsive padding
// before the rows mount, leaving room above it for the time area's navigation.
async function scrollHistory(page: Page, role: 'employee' | 'admin', width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript(() => {
    window.holdHistory = true;
    window.longHistory = true;
  });
  await openContractFixture(page, `entry-history-${role}`, { stylesheet: true, extraCss: appFonts() });
  const body = page.getByRole('main');
  const history = body.getByRole('region', { name: 'Zeiteinträge', exact: true });
  await expect.poll(() => page.evaluate(() => typeof window.releaseHistory)).toBe('function');
  const top = await body.evaluate((node) => {
    node.dataset.pageBody = '';
    node.classList.add('p-4', 'sm:p-6', 'overflow-y-auto', 'overflow-x-hidden');
    node.style.height = '650px';
    node.style.marginTop = '100px';
    window.releaseHistory();
    return node.getBoundingClientRect().top;
  });
  await expect(history.locator('[data-time-entry]:visible')).toHaveCount(50);
  await body.evaluate((node) => node.scrollTo(0, 600));
  return { history, top };
}

for (const width of [320, 375, 640]) {
  test(`the sticky day covers the top of the scrolling history at ${width} px`, async ({ page }) => {
    const { history, top } = await scrollHistory(page, 'employee', width);
    const day = history.getByRole('heading', { name: 'Montag, 7. September 2026', exact: true });
    expect(await day.evaluate((node) => node.getBoundingClientRect().top)).toBe(top);
    expect(
      await day.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(box.left + 5, box.top + 1));
      }),
    ).toBe(true);
  });
}

test('office headings stay with their columns when the history scrolls on both axes', async ({ page }) => {
  const { history, top } = await scrollHistory(page, 'admin', 768);
  const region = history.getByRole('region', { name: 'Tabelle', exact: true });
  const heading = region.getByRole('columnheader', { name: 'Aktionen' });
  await region.press('ArrowRight');
  await expect.poll(() => region.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  await region.evaluate((node) => node.scrollTo(node.scrollWidth, 0));
  await expect.poll(() => heading.evaluate((node) => node.getBoundingClientRect().top)).toBe(top);
  await expect(heading).toBeInViewport();
  const actions = region.getByRole('cell', { name: 'Korrigieren', exact: true });
  const left = await heading.evaluate((node) => node.getBoundingClientRect().left);
  expect(
    await actions.evaluateAll((cells) => [
      ...new Set(cells.map((cell) => cell.getBoundingClientRect().left)),
    ]),
  ).toEqual([left]);
  await page.setViewportSize({ width: 1280, height: 800 });
  const table = history.getByRole('table');
  await expect
    .poll(() =>
      table
        .getByRole('columnheader', { name: 'Aktionen' })
        .evaluate((node) => node.getBoundingClientRect().top),
    )
    .toBe(top);
  await page.getByRole('main').evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await expect(history.getByRole('navigation', { name: 'Zeiteinträge' })).toBeInViewport();
});

test('the full employee name wraps within 200 px even in a wide history table', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 800 });
  await openContractFixture(page, 'entry-history-admin', { stylesheet: true, extraCss: appFonts() });
  const cell = page
    .getByRole('table')
    .locator('[data-time-entry="correction:day:start"]')
    .getByRole('cell', { name: 'Alex Test', exact: true });
  await expect(cell).toHaveText('Alex Test');
  const name = 'Alexandria-Maria Musterperson-Beispielfamilie Test';
  const lines = await cell.evaluate(async (node, value) => {
    await document.fonts.ready;
    // Keep the rendered markup intact while exercising a longer profile than the fixture's.
    const text = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode();
    if (!text) throw new Error('Missing employee name');
    text.nodeValue = value;
    const range = document.createRange();
    range.selectNodeContents(text);
    return Array.from(range.getClientRects(), (line) => line.width);
  }, name);
  await expect(page.getByRole('table').getByRole('cell', { name, exact: true })).toBeVisible();
  expect(Math.max(...lines)).toBeLessThanOrEqual(200);
  expect(lines.length).toBeGreaterThan(1);
});
