import { expect, test, type Locator } from '@playwright/test';
import { frameBreaches, type LoadingFrame } from '@/lib/testing/skeleton-geometry/geometry';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

async function historyFrame(corrections: Locator, entries: Locator): Promise<LoadingFrame> {
  const box = (locator: Locator) =>
    locator.evaluateAll(([first]) => {
      if (!first) throw new Error('Missing history frame part');
      const { x, y, width, height } = first.getBoundingClientRect();
      return { x, y, width, height };
    });
  const results = entries.locator('[data-slot="list-row"]:visible, tbody tr:visible');
  return {
    headerRetained: true,
    skeletons: {},
    rowCountDependentParts: ['corrections', 'first'],
    parts: {
      corrections: await box(corrections),
      heading: await box(entries.getByRole('heading', { name: 'Zeiteinträge', exact: true })),
      refresh: await box(entries.getByRole('button', { name: 'Einträge aktualisieren' })),
      first: await box(results),
    },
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
        window.correctionHistory = data;
      }, corrections);
      await openContractFixture(page, `entry-history-${role}`, {
        stylesheet: true,
        extraCss: appFonts() + 'main { padding-inline: 1rem; }',
      });
      const requests = page.getByRole('region', { name: 'Zeitkorrekturen', exact: true });
      const entries = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
      await expect(requests.locator('[aria-busy=true]')).toBeVisible();
      await expect(entries.locator('[data-skeleton]:visible')).not.toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      const measure = async () => {
        const frames = new Map<number, LoadingFrame>();
        for (const width of [320, 375, 640, 768, 1280, 1920]) {
          await page.setViewportSize({ width, height: 800 });
          frames.set(width, await historyFrame(requests, entries));
        }
        return frames;
      };
      const loading = await measure();
      await page.evaluate(() => window.releaseHistory());
      await expect(entries.locator('[data-time-entry]:visible')).not.toHaveCount(0);
      const entriesOnly = await measure();
      await page.evaluate(() => window.releaseCorrections());
      await expect(requests.locator('[aria-busy=true]')).toHaveCount(0);
      await expect(requests.locator('[data-testid^="time-correction-"]')).toHaveCount(corrections.total);
      const ready = await measure();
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
