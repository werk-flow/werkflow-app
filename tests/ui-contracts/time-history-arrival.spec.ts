import { expect, test, type Locator, type Page } from '@playwright/test';
import { frameBreaches, type LoadingFrame } from '@/lib/testing/skeleton-geometry/geometry';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

// Include the sidebar, page insets and scrollbar. The office pane at 768 px is only 446 px wide.
const officePane = '@media (min-width: 768px) { main { padding-inline: 280px 42px; } }';

/** A resize resolves before the page has its new width and layout, so a measurement must wait for both. */
async function resizeTo(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
  // Across a breakpoint `useMediaQuery` renders again after the width changes, before the next animation frame.
  await page.evaluate(() => new Promise(requestAnimationFrame));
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
    test(`${role} history stays in place around ${corrections.total} corrections`, async ({ page }) => {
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
      const entries = page.getByRole('region', {
        name: 'Zeiteinträge',
        exact: true,
        includeHidden: true,
      });
      await expect(requests.locator('[aria-busy=true]')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const measure = async (widths: readonly number[]) => {
        const frames = new Map<number, LoadingFrame>();
        for (const width of widths) {
          await resizeTo(page, width);
          frames.set(width, await historyFrame(requests, entries));
        }
        return frames;
      };
      // Beside the entries the corrections move nothing, so both load in view. Above them they hold the entries back.
      const beside = own ? [1280, 1920] : [];
      const above = [320, 375, 640, 768, 1280, 1920].filter((width) => !beside.includes(width));
      const early = await measure(beside);
      for (const width of above) {
        await resizeTo(page, width);
        await expect(entries).toBeHidden();
      }
      await page.evaluate(() => window.releaseCorrections());
      await expect(requests.locator('[aria-busy=true]')).toHaveCount(0);
      await expect(requests.locator('[data-testid^="time-correction-"]')).toHaveCount(corrections.total);
      const loading = await measure([...above, ...beside]);
      await page.evaluate(() => window.releaseHistory());
      await expect(entries.locator('[data-time-entry]:visible')).not.toHaveCount(0);
      const ready = await measure([...above, ...beside]);
      for (const [width, frame] of ready)
        for (const [state, before] of Object.entries({ early, loading })) {
          const previous = before.get(width);
          if (previous) expect.soft(frameBreaches(previous, frame), `${width} px from ${state}`).toEqual([]);
        }
    });
  }

  for (const width of [375, 768])
    for (const total of [1, 2])
      test(`${role} history at ${width} px shows ${total} corrections in full above entries that appear in place`, async ({
        page,
      }) => {
        await page.addInitScript(
          ([count, submitted]) => {
            window.holdHistory = true;
            window.correctionHistory = { total: count, submitted };
          },
          [total, own ? 'own' : 'office'] as const,
        );
        await page.setViewportSize({ width, height: 812 });
        await openContractFixture(page, `entry-history-${role}`, {
          stylesheet: true,
          extraCss: appFonts() + 'main { padding-inline: 1rem; }' + officePane,
        });
        const requests = page.getByRole('region', { name: 'Zeitkorrekturen', exact: true });
        const entries = page.getByRole('region', {
          name: 'Zeiteinträge',
          exact: true,
          includeHidden: true,
        });
        await expect(requests.locator('[aria-busy=true]')).toBeVisible();
        await expect(entries.locator('[data-skeleton]')).not.toHaveCount(0);
        await expect.poll(() => page.evaluate(() => typeof window.releaseHistory)).toBe('function');
        // The entries are read first, and still wait for the height above them.
        await page.evaluate(() => window.releaseHistory());
        await expect(entries.locator('[data-time-entry]')).not.toHaveCount(0);
        await expect(entries).toBeHidden();
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => window.releaseCorrections());
        await expect(entries).toBeVisible();
        const top = () => entries.evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
        const appeared = await top();

        const rows = requests.locator('[data-testid^="time-correction-"]');
        await expect(rows).toHaveCount(total);
        const actions = own ? ['Zurückziehen'] : ['Kommentar', 'Rückfrage', 'Ablehnen', 'Freigeben'];
        for (const row of await rows.all()) {
          for (const part of [
            row.getByText('Begründung:', { exact: false }),
            ...actions.map((name) => row.getByRole('button', { name, exact: true })),
          ]) {
            await part.scrollIntoViewIfNeeded();
            await expect(part).toBeInViewport({ ratio: 1 });
          }
        }
        expect(
          await requests.evaluate((region) =>
            [region, ...region.querySelectorAll('*')]
              .filter((node) => /auto|scroll/.test(getComputedStyle(node).overflowY))
              .map((node) => node.className),
          ),
          'nothing scrolls inside the corrections',
        ).toEqual([]);
        expect(Math.abs((await top()) - appeared)).toBeLessThanOrEqual(8);

        // Every entry shows its state and its action without a sideways scroll.
        const shown = entries.locator('[data-time-entry]').filter({ visible: true });
        for (const part of [
          ...(await shown.getByRole('button').all()),
          ...(own ? [] : await shown.locator('[data-slot=badge]').all()),
        ]) {
          await part.scrollIntoViewIfNeeded();
          await expect(part).toBeInViewport({ ratio: 1 });
        }
        expect(
          await entries.evaluate((region) =>
            [region, ...region.querySelectorAll('*')]
              .filter(
                (node) =>
                  node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX),
              )
              .map((node) => node.className),
          ),
        ).toEqual([]);
      });

  for (const width of [375, 768])
    test(`${role} history at ${width} px shows its entries when the corrections above them fail to load`, async ({
      page,
    }) => {
      await page.addInitScript(() => {
        window.holdHistory = true;
        window.correctionHistory = { total: 1, fail: true };
      });
      await page.setViewportSize({ width, height: 812 });
      await openContractFixture(page, `entry-history-${role}`, { stylesheet: true, extraCss: officePane });
      const requests = page.getByRole('region', { name: 'Zeitkorrekturen', exact: true });
      const entries = page.getByRole('region', { name: 'Zeiteinträge', exact: true, includeHidden: true });
      await expect(requests.locator('[aria-busy=true]')).toBeVisible();
      await expect(entries).toBeHidden();
      await expect.poll(() => page.evaluate(() => typeof window.releaseHistory)).toBe('function');
      await page.evaluate(() => window.releaseHistory());
      await page.evaluate(() => window.releaseCorrections());
      await expect(requests).toContainText('Die Zeitkorrekturen konnten nicht geladen werden');
      const shown = entries.locator('[data-time-entry]').filter({ visible: true });
      await expect(shown).not.toHaveCount(0);

      // The entries stay while the retry reads and when it answers.
      await page.evaluate(() => {
        window.correctionHistory = { total: 1 };
        window.releaseCorrections = () => undefined;
      });
      const idle = await page.evaluateHandle(() => window.releaseCorrections);
      await requests.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
      await expect.poll(() => page.evaluate((held) => window.releaseCorrections !== held, idle)).toBe(true);
      await expect(shown).not.toHaveCount(0);
      await page.evaluate(() => window.releaseCorrections());
      await expect(requests.locator('[data-testid^="time-correction-"]')).toHaveCount(1);
      await expect(shown).not.toHaveCount(0);
    });
}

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
      // The office's table needs a wide page. Until then its rows let the action flow below the text.
      const phone = width < (own ? 768 : 1280);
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
