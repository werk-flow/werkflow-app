import { expect, test, type Locator, type Page } from '@playwright/test';
import { frameBreaches, type LoadingFrame } from '@/lib/testing/skeleton-geometry/geometry';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

// Include the sidebar, page insets and scrollbar. The office pane at 768 px is only 446 px wide.
const officePane = '@media (min-width: 768px) { main { padding-inline: 280px 42px; } }';

/** A resize resolves before the page has its new width, so a measurement must wait for that width. */
async function resizeTo(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
}

async function historyFrame(corrections: Locator, entries: Locator): Promise<LoadingFrame> {
  const box = (locator: Locator) =>
    locator.evaluateAll(([first]) => {
      if (!first) throw new Error('Missing history frame part');
      const { x, y, width, height } = first.getBoundingClientRect();
      return { x, y, width, height };
    });
  const results = entries.locator('[data-slot="list-row"]:visible, tbody tr:visible');
  const [columns, correctionBox, heading, refresh, firstRow] = await Promise.all([
    results.evaluateAll(([first]) => {
      if (!(first instanceof HTMLTableRowElement)) return {};
      const heads = first.closest('table')?.tHead?.rows[0]?.cells;
      if (!heads || heads.length !== 7 || first.cells.length !== heads.length)
        throw new Error('Expected all seven office history columns');
      return Object.fromEntries(
        Array.from(heads, (head) => {
          const { x, y, width, height } = head.getBoundingClientRect();
          const cell = first.cells[head.cellIndex]?.getBoundingClientRect();
          if (cell?.x !== x || cell.width !== width)
            throw new Error(`Misaligned column: ${head.textContent}`);
          return [head.textContent, { x, y, width, height }];
        }),
      );
    }),
    box(corrections),
    box(entries.getByRole('heading', { name: 'Zeiteinträge', exact: true })),
    box(entries.getByRole('button', { name: 'Einträge aktualisieren' })),
    box(results),
  ]);
  return {
    headerRetained: true,
    skeletons: {},
    rowCountDependentParts: ['corrections', 'first'],
    parts: { ...columns, corrections: correctionBox, heading, refresh, first: firstRow },
  };
}

for (const role of ['employee', 'buero'] as const) {
  const own = role === 'employee';
  for (const corrections of [
    { total: 0 },
    { total: own ? 1 : 2, submitted: own ? 'own' : 'office' },
    { total: 4 },
  ] as const) {
    test(`${role} history stays in place as ${corrections.total} corrections arrive`, async ({ page }) => {
      await page.addInitScript((data) => {
        window.holdHistory = true;
        // A full office page has only the short action. The other cases include two stacked actions.
        window.longHistory = 'submitted' in data && data.submitted === 'office';
        window.correctionHistory = data;
      }, corrections);
      await openContractFixture(page, `entry-history-${role}`, {
        stylesheet: true,
        extraCss: appFonts() + 'main { padding-inline: 1rem; }' + (own ? '' : officePane),
      });
      const requests = page.getByRole('region', { name: 'Zeitkorrekturen', exact: true });
      const entries = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
      await expect(requests.locator('[aria-busy=true]')).toBeVisible();
      await expect(entries.locator('[data-skeleton]:visible')).not.toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      const measure = async (state: 'loading' | 'entriesOnly' | 'ready') => {
        const frames = new Map<number, LoadingFrame>();
        for (const width of [320, 375, 640, 768, 1280, 1920]) {
          await resizeTo(page, width);
          const frame = await historyFrame(requests, entries);
          frames.set(width, frame);
          if (!('submitted' in corrections)) continue;
          if (state !== 'ready') {
            const summaries = requests.locator('li[data-skeleton]:visible');
            await expect(summaries).toHaveCount(3);
            await expect(requests.getByRole('button', { includeHidden: true })).toHaveCount(0);
            if (width <= 768)
              await expect(summaries.locator('[data-slot="skeleton"]:visible')).toHaveCount(6);
          }
          // Narrow office review buttons start below the scroll pane. The wide pane shows one set.
          if (!own && width <= 768) continue;
          const placeholderRow = own
            ? entries.locator('#history-day-loading-0 + div > [data-skeleton]:first-child')
            : requests.locator('li[data-skeleton]:visible');
          const readyRow = own
            ? entries.locator('[data-time-entry="correction:day:start"]')
            : requests.getByTestId('time-correction-history-1');
          const actions = (own ? state === 'loading' : state !== 'ready')
            ? placeholderRow.locator(':scope > :last-child > [data-slot="skeleton"]:visible')
            : readyRow.getByRole('button');
          const boxes = await actions.evaluateAll((buttons) =>
            buttons.map((button) => {
              const { x, y, width, height } = button.getBoundingClientRect();
              return { x, y, width, height };
            }),
          );
          expect(boxes, `${state} at ${width} px`).toHaveLength(own ? 2 : 4);
          for (const [index, box] of boxes.entries()) frame.parts[`action ${index}`] = box;
        }
        return frames;
      };
      const loading = await measure('loading');
      await page.evaluate(() => window.releaseHistory());
      await expect(entries.locator('[data-time-entry]:visible')).not.toHaveCount(0);
      const entriesOnly = await measure('entriesOnly');
      await page.evaluate(() => window.releaseCorrections());
      await expect(requests.locator('[aria-busy=true]')).toHaveCount(0);
      await expect(requests.locator('[data-testid^="time-correction-"]')).toHaveCount(corrections.total);
      const ready = await measure('ready');
      for (const [width, frame] of ready) {
        for (const [state, before] of Object.entries({ loading, entriesOnly })) {
          const previous = before.get(width);
          if (!previous) throw new Error('Missing history measurement');
          expect.soft(frameBreaches(previous, frame), `${width} px from ${state}`).toEqual([]);
        }
      }
      if (corrections.total === 4) {
        await page.setViewportSize({ width: 375, height: 812 });
        const more = requests.getByRole('button', { name: 'Alle anzeigen', exact: true });
        // End must scroll the collapsed phone preview, even when the media query changes after resize.
        await expect(more).toBeVisible();
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        const list = requests.getByRole('region', { name: 'Korrekturliste' });
        await list.focus();
        await page.keyboard.press('End');
        await expect(more).toBeInViewport({ ratio: 1 });
        await more.press('Enter');
        await page.keyboard.press('Tab');
        const fourth = requests.getByTestId('time-correction-history-4');
        const answer = fourth.getByRole('textbox', { name: 'Antwort' });
        await expect(answer).toBeFocused();
        await expect(answer).toBeInViewport({ ratio: 1 });
        await answer.press('Tab');
        await page.keyboard.press('Tab');
        await expect(fourth.getByRole('button', { name: 'Erneut einreichen' })).toBeInViewport({ ratio: 1 });
      }
    });
  }
}

test('the narrow office table keeps both times and the long correction action inside their columns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openContractFixture(page, 'entry-history-admin', {
    stylesheet: true,
    extraCss: appFonts() + officePane,
  });
  const region = page.getByRole('region', { name: 'Tabelle', exact: true });
  const row = region.locator('[data-time-entry="correction:day:drive"]');
  const action = row.getByRole('button', { name: 'Tätigkeit danach korrigieren' });
  await expect(action).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  expect(await region.evaluate((node) => node.clientWidth)).toBe(446);
  const cells = row.getByRole('cell');
  for (const name of ['07.09.2026, 09:00', '08.09.2026, 12:00']) {
    const time = row.getByRole('cell', { name, exact: true });
    expect(
      await time.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
      }),
      name,
    ).toBe(1);
  }
  expect(
    await cells.evaluateAll((nodes) =>
      nodes.filter((cell) => cell.scrollWidth > cell.clientWidth).map((cell) => cell.textContent),
    ),
  ).toEqual([]);
  await region.evaluate((node) => node.scrollTo(node.scrollWidth, 0));
  await expect(action).toBeInViewport({ ratio: 1 });
  expect(await action.evaluate((node) => node.scrollHeight - node.clientHeight)).toBe(0);
});

function correctionBounds(buttons: Locator) {
  return buttons.evaluateAll((nodes) => {
    const first = nodes[0]?.getBoundingClientRect();
    const last = nodes.at(-1)?.getBoundingClientRect();
    const box = nodes[0]?.closest('[data-slot="list-row"], tr')?.getBoundingClientRect();
    if (!first || !last || !box) throw new Error('Missing correction target or row');
    return {
      left: first.left,
      right: last.right,
      lastLeft: last.left,
      height: first.height,
      top: first.top - box.top,
      rowHeight: box.height,
    };
  });
}

for (const role of ['employee', 'buero'] as const) {
  test(`${role} history keeps correction targets aligned as the row content changes`, async ({ page }) => {
    const own = role === 'employee';
    await page.addInitScript(() => {
      window.holdHistory = true;
    });
    await openContractFixture(page, `entry-history-${role}`, {
      stylesheet: true,
      extraCss: appFonts() + 'main { padding-inline: 1rem; }' + officePane,
    });
    const entries = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
    const placeholder = entries.locator(
      own
        ? '#history-day-loading-0 + div > [data-skeleton]:first-child'
        : '[data-slot="list-row"][data-skeleton]:first-child:visible, tbody tr:first-child:visible',
    );
    await expect(placeholder).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const places = placeholder.locator(
      ':scope > :last-child [data-slot="skeleton"], :scope > [data-slot="skeleton"]:last-child',
    );
    const loading = new Map<number, Awaited<ReturnType<typeof correctionBounds>>>();
    for (const width of [320, 375, 768, 1280, 1920]) {
      await resizeTo(page, width);
      await expect(places).toHaveCount(own ? 2 : 1);
      loading.set(width, await correctionBounds(places));
    }
    await page.evaluate(() => window.releaseHistory());
    const start = entries.locator('[data-time-entry="correction:day:start"]');
    const row = start.filter({ visible: true });
    const buttons = row.getByRole('button');
    await expect(buttons).toHaveCount(own ? 2 : 1);
    // Compare the same content as the loading card, without the optional review date.
    if (!own) {
      await page.setViewportSize({ width: 375, height: 800 });
      await row.getByText(/^Bearbeitet am/).evaluate((node) => node.remove());
    }
    for (const [width, before] of loading) {
      await resizeTo(page, width);
      const ready = await correctionBounds(buttons);
      expect(ready.height).toBe(width < 768 ? 44 : 30);
      expect(before.height).toBe(ready.height);
      for (const edge of ['left', 'right', 'top'] as const)
        expect.soft(Math.abs(ready[edge] - before[edge]), `${edge} at ${width}`).toBeLessThanOrEqual(8);
    }
    // Hold the first action constant. Only the optional end or the name length changes.
    if (own) {
      await row
        .getByRole('button', { name: 'Ende korrigieren', exact: true })
        .evaluate((node) => node.remove());
    } else {
      // The office renders both a card and a table row.
      const names = start.getByText('Alex Test', { exact: true });
      await expect(names).toHaveCount(2);
      await names.evaluateAll((nodes) => {
        for (const name of nodes) name.textContent = 'Alex ' + 'W'.repeat(80);
      });
    }
    await expect(buttons).toHaveCount(1);
    for (const [width, before] of loading) {
      await resizeTo(page, width);
      const single = await correctionBounds(buttons);
      const phone = width < 768;
      const edge = phone ? 'left' : 'right';
      expect(single[edge]).toBe(before[edge]);
      if (!phone && own) expect(single.left).toBeGreaterThanOrEqual(before.lastLeft);
      const growth = single.rowHeight - before.rowHeight;
      if (!own) expect(growth).toBeGreaterThan(0);
      // A card flows below its text. A table or activity row centers the action.
      expect(Math.abs(single.top - before.top - (phone ? growth : growth / 2))).toBeLessThanOrEqual(1);
    }
  });
}
