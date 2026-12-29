import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { appFonts } from './app-fonts';

let script: string;
test.beforeAll(() => {
  assertWorkspaceTestLock();
  script = execFileSync('bun', [join(__dirname, 'calendar-undated-boundary-bundle.ts')], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
});

async function openWeek(page: Page, width: number, pane: string) {
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Missing contract stylesheet');
  await page.setViewportSize({ width, height: 844 });
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.route('http://localhost/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="de"><body></body></html>' }),
  );
  await page.goto('http://localhost/?' + pane);
  await page.addStyleTag({ path: css });
  // Leave the app sidebar its share of the viewport.
  await page.addStyleTag({
    content: appFonts() + 'body{height:100dvh}@media(min-width:768px){body{margin-left:248px}}',
  });
  await page.route('http://localhost/week.js', (route) =>
    route.fulfill({ body: script, contentType: 'text/javascript; charset=utf-8' }),
  );
  await page.addScriptTag({ url: 'http://localhost/week.js' });
  await expect(page.getByRole('status', { name: 'Kalender wird geladen' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function positions(page: Page) {
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  await expect(queue).toHaveCount(1);
  return queue.evaluate((element) => {
    const plan = document.querySelector('[data-scroll-region="calendar"]');
    if (!plan) throw new Error('Missing calendar surface');
    if (element.scrollWidth > element.clientWidth) throw new Error('Queue overflows its pane');
    const { x, y, height } = element.getBoundingClientRect();
    const box = plan.getBoundingClientRect();
    return { x, y, height, planX: box.x, planY: box.y };
  });
}

for (const width of [320, 375, 768, 1280, 1920]) {
  for (const pane of ['calendar', 'start']) {
    test(`${pane} at ${width} px keeps the undated queue and plan in place`, async ({ page }) => {
      await openWeek(page, width, pane);
      const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
      const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
      for (const [index, total] of [null, 0, 1, 6].entries()) {
        if (index > 0) await page.evaluate(() => window.renderQueue('loading'));
        await expect(page.getByRole('status', { name: 'Kalender wird geladen' })).toBeVisible();
        const loading = await positions(page);
        await page.evaluate((count) => window.renderQueue(count), total);
        if (total === null) {
          await expect(queue.getByRole('alert').getByRole('button')).toBeInViewport({ ratio: 1 });
        } else if (total === 0) {
          await expect(queue.getByText(/Nichts einzuplanen/)).toBeVisible();
        } else {
          await expect(queue.getByRole('link')).toBeVisible();
        }
        const rail = width === 1920 && pane === 'calendar';
        await expect(queue.getByRole('button', { name: /^Einplanen:/ })).toHaveCount(
          Math.min(total ?? 0, width < 768 ? 2 : rail ? 6 : 4),
        );
        await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(index + 1);
        await page.evaluate((i) => window.calendarContract.resolveRead(i, 'Rohrprüfung'), index);
        await expect(plan.getByText('Rohrprüfung')).toBeVisible();
        const ready = await positions(page);
        for (const key of ['x', 'y', 'height', 'planX', 'planY'] as const) {
          if (key === 'height' && rail) continue;
          expect
            .soft(
              Math.abs(ready[key] - loading[key]),
              `${total} results, ${key}: ${loading[key]} → ${ready[key]}`,
            )
            .toBeLessThanOrEqual(8);
        }
      }
    });
  }
}

test('the queue retries independently and holds stale jobs inert until recovery', async ({ page }) => {
  await openWeek(page, 375, 'start');
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  const retry = queue.getByRole('button', { name: 'Erneut versuchen', exact: true });
  const job = queue.getByRole('button', { name: /^Einplanen:/ });
  await page.evaluate(() => {
    window.addEventListener('ui-contract:route-refresh', () => window.renderQueue(1));
    window.renderQueue(null);
  });
  await expect(retry).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await retry.press('Enter');
  await expect(job).toBeEnabled();
  await page.evaluate(() => window.renderQueue(null));
  await expect(queue.getByRole('status')).toBeVisible();
  await expect(job).toBeVisible();
  // Stale jobs remain visible. Neither keyboard focus nor a pointer can reach them.
  expect(
    await job.evaluate((el) => {
      el.focus();
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return {
        inert: Boolean(el.closest('[inert]')),
        focused: document.activeElement === el,
        hit: el.contains(hit),
      };
    }),
  ).toEqual({ inert: true, focused: false, hit: false });
  await expect(queue.getByTestId('dispatch-panel-toggle')).toBeEnabled();
  await retry.click();
  await expect(retry).toHaveCount(0);
  await job.focus();
  await expect(job).toBeFocused();
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  expect(await page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
});
