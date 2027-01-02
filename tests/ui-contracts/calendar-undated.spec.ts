import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { textInDom } from '../golden/support/steps/shared';
import { nextFrames } from '../audit/support/layout-measure';
import { interactionTargets } from '../../lib/testing/interaction-audit/browser';
import { interactionRoot } from '../../lib/testing/interaction-audit/measure';
import { appFonts } from './app-fonts';
import { recordRenders } from './render-recorder';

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
  const today = new URLSearchParams(pane).get('date') ?? '2026-09-08';
  await page.clock.setFixedTime(new Date(today + 'T10:00:00Z'));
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
  if (!pane.includes('filtered') && !pane.includes('populated'))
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
      for (const [index, total] of [null, 0, 1, 6, 23].entries()) {
        if (index > 0) await page.evaluate(() => window.renderQueue('loading'));
        await expect(page.getByRole('status', { name: 'Kalender wird geladen' })).toBeVisible();
        const loading = await positions(page);
        // The queue's own first read holds the place of the page's placeholder.
        await page.evaluate((count) => {
          window.calendarContract.holdParked = true;
          window.renderQueue(count);
        }, total);
        await expect.poll(() => page.evaluate(() => window.calendarContract.parkedReads)).toBe(index + 1);
        await expect(queue.locator('[data-slot="skeleton"]:visible')).not.toHaveCount(0);
        const waiting = await positions(page);
        await page.evaluate(() => window.calendarContract.resolveParked('Kessel warten'));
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
          for (const [state, value] of [
            ['waiting', waiting[key]],
            ['ready', ready[key]],
          ] as const)
            expect
              .soft(
                Math.abs(value - loading[key]),
                `${total} results, ${state} ${key}: ${loading[key]} → ${value}`,
              )
              .toBeLessThanOrEqual(2);
        }
      }
    });
  }
}

/** One job event, answered with the same week and the given queue. */
async function changeJobs(
  page: Page,
  read: number,
  total: number | null,
  table: 'jobs' | 'clients' | 'job_assignments' | 'projects' | 'work_blockers' = 'jobs',
) {
  await page.evaluate(
    ([count, source]) => {
      window.undatedOnServer = count;
      window.calendarContract.emit(source);
    },
    [total, table] as const,
  );
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(read + 1);
  await page.evaluate((index) => window.calendarContract.resolveRead(index, 'Rohrprüfung'), read);
}

async function controlPosition(control: Locator) {
  return control.evaluate((element) => {
    const { x, y, height } = element.getBoundingClientRect();
    return { x, y, height };
  });
}

test('the wide rail keeps its panel controls and list link in place through refusal and recovery', async ({
  page,
}) => {
  await openWeek(page, 1920, 'calendar-admin');
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const skeleton = queue.locator('[data-slot="skeleton"]');
  const dispatch = await controlPosition(skeleton.filter({ hasText: 'Einsätze' }));
  const parking = await controlPosition(skeleton.filter({ hasText: 'geparkt' }));
  const list = await controlPosition(skeleton.filter({ hasText: 'ansehen' }));
  const link = queue.getByRole('link');
  const retry = queue.getByRole('button', { name: 'Erneut versuchen', exact: true });

  async function checkControls(state: string, hasJobs: boolean) {
    if (hasJobs) {
      await expect(link).toBeVisible();
      expect.soft(await controlPosition(link), state + ' list link').toEqual(list);
    } else {
      await expect(link).toHaveCount(0);
    }
    const toggle = queue.getByTestId('dispatch-panel-toggle');
    const park = queue.getByRole('button', { name: /^Parkplatz/ });
    await expect(toggle).toBeEnabled();
    await expect(park).toBeEnabled();
    expect.soft(await controlPosition(toggle), state + ' dispatch').toEqual(dispatch);
    expect.soft(await controlPosition(park), state + ' parking').toEqual(parking);
  }

  await page.evaluate(() => window.renderQueue(null));
  await expect(retry).toBeVisible();
  await checkControls('failed', false);
  await page.evaluate(() => (window.undatedOnServer = 1));
  await retry.press('Enter');
  await checkControls('one', true);
  await page.evaluate(() => window.renderQueue(0));
  await checkControls('empty', false);
  await page.evaluate(() => window.renderQueue(6));
  await checkControls('full', true);
  await page.evaluate(() => window.renderQueue(null));
  await expect(queue.getByRole('status')).toBeVisible();
  await checkControls('stale', false);
  await page.evaluate(() => (window.undatedOnServer = 1));
  await retry.click();
  await checkControls('recovered', true);
});

test('the queue retries independently and holds stale jobs inert until recovery', async ({ page }) => {
  await openWeek(page, 375, 'start');
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  const retry = queue.getByRole('button', { name: 'Erneut versuchen', exact: true });
  const job = queue.getByRole('button', { name: /^Einplanen:/ });
  await page.evaluate(() => window.renderQueue(null));
  await expect(retry).toBeVisible();
  await page.evaluate(() => (window.undatedOnServer = 1));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await retry.press('Enter');
  await expect(job).toBeEnabled();
  await changeJobs(page, 1, null);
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
  await page.evaluate(() => (window.undatedOnServer = 1));
  await retry.click();
  await expect(retry).toHaveCount(0);
  await job.focus();
  await expect(job).toBeFocused();
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  expect(await page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
});

test('one planning change reads both queues once without a page reload', async ({ page }) => {
  await openWeek(page, 1920, 'calendar');
  await page.evaluate(() => {
    window.addEventListener('ui-contract:route-refresh', () => {
      throw new Error('The calendar reloaded its page');
    });
    window.renderQueue(6);
  });
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const jobs = queue.getByRole('button', { name: /^Einplanen:/ });
  const parkedReads = () => page.evaluate(() => window.calendarContract.parkedReads);
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  await expect(jobs).toHaveCount(6);
  expect(await parkedReads()).toBe(1);

  // The live-table check cannot follow the queue's read through a ref, so each source counts here.
  const tables = ['jobs', 'clients', 'job_assignments', 'projects', 'work_blockers'] as const;
  for (const [index, table] of tables.entries()) {
    const total = 5 - (index % 2);
    await changeJobs(page, index + 1, total, table);
    await expect(jobs).toHaveCount(total);
    expect(await parkedReads()).toBe(index + 2);
  }

  // A saved dialog updates the queue even while Realtime delivers nothing.
  await page.evaluate(() => {
    window.undatedOnServer = 3;
    window.calendarContract.planningSaved?.();
  });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(7);
  await page.evaluate(() => window.calendarContract.resolveRead(6, 'Rohrprüfung'));
  await expect(jobs).toHaveCount(3);
  expect(await parkedReads()).toBe(7);
  expect(errors).toEqual([]);
});

// Only the dialogs hold what is open, so a click on a visit leaves every row of the week as it is.
test('opening a visit renders neither the toolbar nor the week', async ({ page }) => {
  await recordRenders(page, { root: 'ScopedCalendarContainer' });
  await openWeek(page, 1280, 'calendar&populated&busy');
  await page.evaluate(() => window.hydrateWeek());
  const visit = page.getByRole('button', { name: /^Wartung/ });
  await expect(page.getByRole('button', { name: 'Nächste Woche', exact: true })).toBeEnabled();
  await nextFrames(page);
  await page.evaluate(() => {
    window.uiContractRenders = [];
  });
  await visit.click();
  await expect(page.getByLabel('Offener Termin')).toHaveText('Wartung');
  expect(await page.evaluate(() => window.uiContractRenders)).toEqual(['CalendarDialogs']);
});

for (const [width, places, closed, normal] of [
  [375, [1, 2], [3, 2], [2, 3]],
  [700, [1, 2], [3, 2], [2, 3]],
  [1280, [1, 2, 3, 4], [5, 2, 3, 4], [2, 3, 4, 5]],
  [1920, [1, 2, 3, 4, 5, 6], [7, 2, 3, 4, 5, 6], [2, 3, 4, 5, 6, 7]],
] as const) {
  test(`a planned job leaves its place to the next one and moves nothing else at ${width} px`, async ({
    page,
  }) => {
    await openWeek(page, width, 'calendar');
    await page.evaluate(() => window.renderQueue(2501));
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
    await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
    const jobs = page.getByRole('button', { name: /^Einplanen:/ });
    const names = (numbers: readonly number[]) =>
      numbers.map((number) => new RegExp(`prüfen ${number}Testbau`));
    await expect(jobs).toHaveText(names(places));
    await expect(
      page.getByRole('region', { name: 'Kalenderansicht' }).getByText('Rohrprüfung'),
    ).toBeVisible();
    await page.evaluate(() => {
      window.plannedJob = 0;
      const moved: string[] = [];
      window.movedText = moved;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const sources: unknown[] = 'sources' in entry && Array.isArray(entry.sources) ? entry.sources : [];
          for (const source of sources)
            if (typeof source === 'object' && source && 'node' in source && source.node instanceof Node)
              moved.push(source.node.textContent ?? '');
        }
      }).observe({ type: 'layout-shift' });
    });
    await changeJobs(page, 1, 2500);
    await expect(jobs).toHaveText(names(closed));
    // The move is undone: the job returns to its own place.
    await page.evaluate(() => (window.plannedJob = undefined));
    await changeJobs(page, 2, 2501);
    await expect(jobs).toHaveText(names(places));
    await nextFrames(page);
    expect(await page.evaluate(() => window.movedText)).toEqual([]);
    // The next visit shows the list's own order again.
    await page.evaluate(() => {
      window.plannedJob = 0;
      window.renderQueue('loading');
    });
    await expect(jobs).toHaveCount(0);
    await page.evaluate(() => window.renderQueue(2500));
    await expect(jobs).toHaveText(names(normal));
  });
}

test('a first read that never arrives offers a retry instead of an empty queue', async ({ page }) => {
  await openWeek(page, 375, 'calendar');
  await page.evaluate(() => {
    window.calendarContract.rejectParked = true;
    window.renderQueue(6);
  });
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const retry = queue.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeVisible();
  await expect(queue.getByText(/Nichts einzuplanen/)).toHaveCount(0);
  await page.evaluate(() => (window.calendarContract.rejectParked = false));
  await retry.click();
  await expect(queue.getByRole('button', { name: /^Einplanen:/ })).toHaveCount(2);
});

test('a request that never arrives locks the old queue until its retry', async ({ page }) => {
  await openWeek(page, 1280, 'calendar');
  await page.evaluate(() => window.renderQueue(1));
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const job = queue.getByRole('button', { name: /^Einplanen:/ });
  const retry = queue.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(job).toBeEnabled();
  await page.evaluate(() => (window.calendarContract.rejectParked = true));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  // The last job was planned, but the read that would say so is lost.
  await changeJobs(page, 1, 0);
  await expect(retry).toBeVisible();
  expect(await job.evaluate((node) => Boolean(node.closest('[inert]')))).toBe(true);
  await page.evaluate(() => (window.calendarContract.rejectParked = false));
  await retry.click();
  await expect(queue.getByText(/Nichts einzuplanen/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Erneut versuchen', exact: true })).toHaveCount(0);
});

test('a job planned elsewhere says so while the refresh of its old queue hangs', async ({ page }) => {
  await openWeek(page, 1280, 'calendar');
  await page.evaluate(() => window.renderQueue(1));
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const job = queue.getByRole('button', { name: /^Einplanen:/ });
  await expect(job).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => {
    window.calendarContract.resolveRead(0, 'Rohrprüfung');
    window.calendarContract.holdParked = true;
  });
  await changeJobs(page, 1, 0);
  await expect.poll(() => page.evaluate(() => window.calendarContract.parkedReads)).toBe(2);
  await job.click();
  const dialog = page.getByRole('dialog', { name: 'Termin planen' });
  await expect(dialog.getByText(/Dieser Auftrag hat schon einen Termin/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // The next save's own read overtakes the one that hangs.
  await page.evaluate(() => {
    window.calendarContract.holdParked = false;
    window.undatedOnServer = 2;
    window.calendarContract.planningSaved?.();
  });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung'));
  await expect(job).toHaveCount(2);
  // The late answer is dropped without a trace, so give it two frames to land.
  await page.evaluate(async () => {
    window.calendarContract.resolveParked('Kessel warten');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(job).toHaveCount(2);
});

test('a focused job keeps its focus as the queue moves between the row and the rail', async ({ page }) => {
  const { job } = await focusWeekJob(page, 1280, 'calendar');
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const jobs = queue.getByRole('button', { name: /^Einplanen:/ });
  await page.setViewportSize({ width: 1920, height: 844 });
  await expect(jobs).toHaveCount(6);
  await expect(job).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(jobs).toHaveCount(4);
  await expect(job).toBeFocused();
  // The row leaves out the rail's last two jobs, so the queue itself takes the focus.
  await page.setViewportSize({ width: 1920, height: 844 });
  await queue.getByRole('button', { name: /^Einplanen: .*prüfen 6/ }).focus();
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(jobs).toHaveCount(4);
  await expect(queue).toBeFocused();
  const next = page.getByRole('button', { name: 'Nächste Woche', exact: true });
  await next.focus();
  await page.setViewportSize({ width: 1920, height: 844 });
  await expect(jobs).toHaveCount(6);
  await expect(next).toBeFocused();
});

test('the interaction audit sees the queue’s jobs, not the container React renders them into, as controls', async ({
  page,
}) => {
  await openWeek(page, 1280, 'start');
  await page.evaluate(() => window.renderQueue(2));
  await expect(page.getByRole('button', { name: /^Einplanen:/ })).toHaveCount(2);
  const root = interactionRoot(page);
  const controls = await interactionTargets(root);
  expect(controls.filter(({ name }) => name.startsWith('Einplanen:'))).toHaveLength(2);
  const host = root.locator('[data-portal-host]');
  await expect(host).toHaveCount(1);
  const pressed = await Promise.all(controls.map(({ path }) => root.locator(path).and(host).count()));
  expect(pressed.filter(Boolean)).toEqual([]);
});

test('a failed read during a drag moves nothing until the drag ends', async ({ page }) => {
  await openWeek(page, 1280, 'calendar');
  await page.evaluate(() => window.renderQueue(6));
  const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  const alert = page.getByRole('alert').filter({ hasText: 'Parkplatz konnte nicht aktualisiert' });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  const before = await positions(page);
  await page.evaluate(() => {
    window.calendarContract.holdParked = true;
    window.refuseParkedHalf = true;
  });
  await changeJobs(page, 1, null, 'work_blockers');
  await expect.poll(() => page.evaluate(() => window.calendarContract.parkedReads)).toBe(2);
  await page.evaluate(() => {
    document.body.dispatchEvent(new Event('gotpointercapture', { bubbles: true }));
    window.calendarContract.resolveParked('Kessel warten');
  });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-live-read-held')))
    .toBe('true');
  await expect(alert).toHaveCount(0);
  expect(await positions(page)).toEqual(before);
  // The catch-up after the drag reports what still fails.
  await page.evaluate(() => {
    window.calendarContract.holdParked = false;
    document.body.dispatchEvent(new Event('lostpointercapture', { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung'));
  await expect(alert).toBeVisible();
});

test('the queue and the Parkplatz each update while the other read fails', async ({ page }) => {
  await openWeek(page, 1920, 'calendar');
  await page.evaluate(() => window.renderQueue(6));
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  const jobs = queue.getByRole('button', { name: /^Einplanen:/ });
  const queueRetry = queue.getByRole('button', { name: 'Erneut versuchen', exact: true });
  const parkingAlert = page.getByRole('alert').filter({ hasText: 'Parkplatz konnte nicht aktualisiert' });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  await expect(jobs).toHaveCount(6);

  await page.evaluate(() => (window.refuseParkedHalf = true));
  await changeJobs(page, 1, 5);
  await expect(parkingAlert).toBeVisible();
  await expect(jobs).toHaveCount(5);
  await expect(queueRetry).toHaveCount(0);

  await page.evaluate(() => {
    window.refuseParkedHalf = false;
    window.calendarContract.holdParked = true;
  });
  await changeJobs(page, 2, null);
  await expect.poll(() => page.evaluate(() => window.calendarContract.parkedReads)).toBe(3);
  await page.evaluate(() => window.calendarContract.resolveParked('Heizkörper tauschen'));
  await expect(queueRetry).toBeVisible();
  await expect(jobs).toHaveCount(5);
  await expect(parkingAlert).toHaveCount(0);
  await expect(queue.getByRole('button', { name: /^Parkplatz.*1/ })).toBeEnabled();
});

for (const [pane, width] of [
  ['calendar', 375],
  ['start', 375],
  ['calendar', 1920],
  ['start', 1920],
] as const) {
  test(`${pane} at ${width} px reserves the queue and calendar before hydration`, async ({ page }) => {
    await openWeek(page, width, pane + '-server');
    const before = await positions(page);
    await page.evaluate(() => window.renderQueue(6));
    await expect(page.getByRole('button', { name: /^Einplanen: .*prüfen 1/ })).toBeEnabled();
    const after = await positions(page);
    for (const key of ['x', 'y', 'height', 'planX', 'planY'] as const) {
      expect(Math.abs(after[key] - before[key]), key).toBeLessThanOrEqual(8);
    }
  });
}

test('the phone queue stays usable below the dates while a new week is inert', async ({ page }) => {
  await openWeek(page, 375, 'calendar');
  await page.evaluate(() => window.renderQueue(6));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  const before = await positions(page);
  const dates = plan.locator('button[data-week-date]');
  const monday = dates.and(plan.locator('[aria-label^="Mo"]'));
  const first = await controlPosition(monday);
  await page.getByRole('button', { name: 'Nächste Woche' }).click();
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  await expect(plan).toHaveAttribute('aria-busy', 'true');
  await expect(plan.locator('[inert] [data-plantafel]')).toBeVisible();
  await expect(dates).toHaveCount(5);
  expect(await controlPosition(monday)).toEqual(first);
  expect(await positions(page)).toEqual(before);
  const job = page.getByRole('button', { name: /^Einplanen: .*prüfen 1/ });
  await job.focus();
  await expect(job).toBeFocused();
  await page.evaluate(() => window.calendarContract.resolveRead(1, '', false));
  const retry = plan.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  expect(await positions(page)).toEqual(before);
  await retry.press('Enter');
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung'));
  await expect(plan).toHaveAttribute('data-calendar-state', 'ready');
  await expect(retry).toHaveCount(0);
  await expect(monday).toBeEnabled();
  expect(await positions(page)).toEqual(before);
  // The fixture visit is on 8 September, outside the recovered week.
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(4);
  await page.evaluate(() => window.calendarContract.resolveRead(3, 'Rohrprüfung bestätigt'));
  await expect(plan.getByText('Rohrprüfung bestätigt')).toBeVisible();
});

async function focusWeekJob(page: Page, width: number, pane: string) {
  await openWeek(page, width, pane);
  await page.evaluate(() => window.renderQueue(6));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  const job = page.getByRole('button', { name: /^Einplanen: .*prüfen 1/ });
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await job.focus();
  await expect(job).toBeFocused();
  return { plan, job };
}

async function refuseRefresh(page: Page) {
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  await page.evaluate(() => window.calendarContract.resolveRead(1, '', false));
  const alert = page.getByRole('alert').filter({ hasText: 'Kalender konnte nicht aktualisiert' });
  const retry = alert.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeInViewport({ ratio: 1 });
  return { alert, retry };
}

for (const [pane, width] of [
  ['start', 320],
  ['calendar', 375],
  ['start', 375],
] as const) {
  test(`${pane} at ${width} keeps the phone queue focused and dates and visits together below the failed refresh`, async ({
    page,
  }) => {
    const { plan, job } = await focusWeekJob(page, width, pane);
    const monday = plan.locator('button[data-week-date][aria-label^="Mo"]');
    const before = await positions(page);
    const date = await controlPosition(monday);
    const visit = plan.getByText('Rohrprüfung');
    const readyVisit = await controlPosition(visit);
    const { alert, retry } = await refuseRefresh(page);
    const notice = await controlPosition(alert);
    const shift = notice.height;
    expect(notice.y).toBe(before.planY);
    expect(await positions(page)).toEqual({ ...before, y: before.y + shift, planY: before.planY + shift });
    expect(await controlPosition(monday)).toEqual({ ...date, y: date.y + shift });
    expect(await controlPosition(visit)).toEqual({ ...readyVisit, y: readyVisit.y + shift });
    expect((await controlPosition(retry)).height).toBe(44);
    await expect(plan.locator('[inert] [data-plantafel]')).toContainText('Rohrprüfung');
    await expect(job).toBeFocused();
    // A worker who already scrolled past the queue must still see the retry.
    await plan.evaluate((node) => (node.scrollTop = node.scrollHeight));
    await expect(retry).toBeInViewport({ ratio: 1 });
    await retry.press('Enter');
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
    await expect(retry).toBeDisabled();
    await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung bestätigt'));
    await expect(plan.getByText('Rohrprüfung bestätigt')).toBeVisible();
    await expect(alert).toHaveCount(0);
    await expect(plan).toBeFocused();
    await plan.evaluate((node) => (node.scrollTop = 0));
    await expect(monday).toBeEnabled();
    expect(await positions(page)).toEqual(before);
  });
}

test('a refused refresh leaves the wide rail in place with retry above the board', async ({ page }) => {
  const { plan, job } = await focusWeekJob(page, 1920, 'calendar');
  const before = await positions(page);
  const visit = plan.getByText('Rohrprüfung');
  const staleVisit = textInDom(page, 'Rohrprüfung');
  const readyVisit = await controlPosition(visit);
  const { alert, retry } = await refuseRefresh(page);
  await expect(job).toBeFocused();
  await expect(job).toBeEnabled();
  const notice = await controlPosition(alert);
  expect(notice.y).toBe(before.planY);
  expect((await controlPosition(retry)).height).toBe(30);
  expect(await positions(page)).toEqual({ ...before, planY: before.planY + notice.height });
  expect(await controlPosition(staleVisit)).toEqual({ ...readyVisit, y: readyVisit.y + notice.height });
  expect(await staleVisit.evaluate((node) => Boolean(node.closest('[inert]')))).toBe(true);
});

async function expectUncovered(control: Locator) {
  await expect
    .poll(() =>
      control.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [2, height / 2, height - 2].every((offset) =>
          element.contains(document.elementFromPoint(x + width / 2, y + offset)),
        );
      }),
    )
    .toBe(true);
}

for (const pane of ['calendar', 'start']) {
  test(`a short ${pane} keeps the second job, toolbar and retry reachable`, async ({ page }) => {
    const { plan, job: first } = await focusWeekJob(page, 320, pane);
    // A 480 px phone leaves 356 px above the status row and bottom navigation.
    await page.setViewportSize({ width: 320, height: 356 });
    await first.focus();
    await page.keyboard.press('Tab');
    const job = page.getByRole('button', { name: /^Einplanen: .*prüfen 2/ });
    await expect(job).toBeFocused();
    await expectUncovered(job);
    const { alert, retry } = await refuseRefresh(page);
    await expect(job).toBeFocused();
    await expectUncovered(job);
    await expectUncovered(retry);
    const notice = await controlPosition(alert);
    expect(notice.y + notice.height).toBe((await controlPosition(plan)).y);
    const filters = page.getByRole('button', { name: 'Filter, 1 aktiv', exact: true });
    await filters.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    // On Start the planning action stands beside the arrows; the page's title row belongs to the page.
    if (pane === 'start') await page.keyboard.press('Shift+Tab');
    const next = page.getByRole('button', { name: 'Nächste Woche', exact: true });
    await expect(next).toBeFocused();
    await expectUncovered(next);
    if (pane === 'calendar') {
      // The shell search and report buttons always occupy the title row.
      const title = await controlPosition(page.getByRole('heading', { name: 'Kalender', exact: true }));
      expect(title.y).toBeGreaterThanOrEqual(0);
      expect((await controlPosition(next)).y).toBeGreaterThanOrEqual(title.y + title.height);
    }
    await page.keyboard.press('Shift+Tab');
    await expectUncovered(page.getByRole('button', { name: 'Heute', exact: true }));
    const visit = plan.getByText('Rohrprüfung');
    await visit.scrollIntoViewIfNeeded();
    await expect(visit).toBeInViewport({ ratio: 1 });
    await expectUncovered(retry);
  });
}

test('a recovery while returning to the second job keeps its top clear of the date strip', async ({
  page,
}) => {
  const { plan, job: first } = await focusWeekJob(page, 320, 'calendar');
  await page.setViewportSize({ width: 320, height: 356 });
  await first.focus();
  await page.keyboard.press('Tab');
  const job = page.getByRole('button', { name: /^Einplanen: .*prüfen 2/ });
  await expect(job).toBeFocused();
  const { retry } = await refuseRefresh(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(retry).toBeDisabled();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(job).toBeFocused();
  await expectUncovered(job);
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung'));
  await expect(retry).toHaveCount(0);
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await expect(job).toBeFocused();
  await expectUncovered(job);
});

test('a joint week and parking refusal leaves the first short Start job and one retry clickable', async ({
  page,
}) => {
  const { plan, job } = await focusWeekJob(page, 320, 'start');
  await page.setViewportSize({ width: 320, height: 356 });
  await job.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    window.refuseParkedHalf = true;
    window.calendarContract.emit('jobs');
  });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  await page.evaluate(() => window.calendarContract.resolveRead(1, '', false));
  const alert = page.getByRole('alert').filter({ hasText: /Kalender und Parkplatz/ });
  const retry = page.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(alert).toHaveCount(1);
  await expect(retry).toHaveCount(1);
  await expect(job).toBeFocused();
  await expect(job).toBeInViewport({ ratio: 1 });
  await job.click({ trial: true });
  await retry.click({ trial: true });
  const visit = plan.getByText('Rohrprüfung');
  await visit.scrollIntoViewIfNeeded();
  await expect(visit).toBeInViewport({ ratio: 1 });
  await expect(retry).toBeInViewport({ ratio: 1 });
});

test('a failed refresh leaves a scrolled-away queue job offscreen', async ({ page }) => {
  const { plan, job } = await focusWeekJob(page, 320, 'start');
  await page.setViewportSize({ width: 320, height: 356 });
  const offset = await plan.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
    return node.scrollTop;
  });
  await expect(job).not.toBeInViewport();
  await refuseRefresh(page);
  await expect(job).toBeFocused();
  await expect(job).not.toBeInViewport();
  expect(await plan.evaluate((node) => node.scrollTop)).toBe(offset);
});

test('the phone dates leave the focused queue retry clickable in a short Start pane', async ({ page }) => {
  await openWeek(page, 320, 'start');
  await page.evaluate(() => {
    window.renderQueue(6);
  });
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  const queue = page.getByRole('region', { name: 'Ohne Termin' });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  // On a 320 × 480 phone the Start shell and bottom bar leave 78 px for the week.
  await plan.evaluate((node) => (node.style.maxHeight = '78px'));
  await page.evaluate(() => window.renderQueue(null));
  const retry = queue.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.evaluate(() => (window.undatedOnServer = 1));
  expect(
    await retry.evaluate((button) => {
      const box = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }),
  ).toBe(true);
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(queue).toBeFocused();
});

test('a catch-up after the first week failed keeps the retry and the current queue', async ({ page }) => {
  await openWeek(page, 375, 'start');
  await page.evaluate(() => window.renderQueue(6));
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  const retry = plan.getByRole('button', { name: 'Erneut versuchen' });
  const job = page.getByRole('button', { name: /^Einplanen: .*prüfen 1/ });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, '', false));
  await expect(retry).toBeVisible();
  await job.focus();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  expect(await retry.isVisible()).toBe(true);
  await expect(job).toBeFocused();
  await expect(plan).toHaveAttribute('data-calendar-state', 'unavailable');
  await page.evaluate(() => window.calendarContract.resolveRead(1, '', false));
  await expect(retry).toBeEnabled();
  await retry.press('Enter');
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
  await expect(retry).toBeDisabled();
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await expect(plan).toBeFocused();
});

for (const pane of ['calendar', 'start']) {
  test(`${pane} returns settings retry focus to the week unless the user moved on`, async ({ page }) => {
    await openWeek(page, 375, pane);
    const plan = page.getByRole('region', { name: 'Kalenderansicht' });
    const retry = page.getByRole('button', { name: 'Erneut versuchen' });
    await page.evaluate(() => window.renderQueue('settings'));
    await retry.press('Enter');
    await page.evaluate(() => window.renderQueue(6));
    await expect(plan).toBeVisible();
    expect(await plan.evaluate((node) => node === document.activeElement)).toBe(true);
    if (pane === 'start') {
      await page.evaluate(() => window.renderQueue('settings'));
      await retry.press('Enter');
      const tasks = page.getByRole('tab', { name: 'Aufgaben' });
      await tasks.focus();
      await page.evaluate(() => window.renderQueue(6));
      await expect(retry).toHaveCount(0);
      await expect(tasks).toBeFocused();
    }
  });
}

test('the 768 px legend stays readable while the week reveals Wednesday', async ({ page }) => {
  await openWeek(page, 768, 'calendar');
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await page.evaluate(() => window.renderQueue(6));
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  async function checkWeek() {
    await expect(plan.locator('[data-today]')).toBeVisible();
    const viewport = await plan.boundingBox();
    const today = await plan.locator('[data-today]').boundingBox();
    if (!viewport || !today) throw new Error('Missing week or today');
    const legend = await plan.getByText('Geplant', { exact: true }).boundingBox();
    if (!legend) throw new Error('Missing first week legend entry');
    expect.soft(today.x + today.width).toBe(viewport.x + viewport.width);
    expect.soft(legend.x).toBe(viewport.x);
    const running = await plan.getByText('In Ausführung', { exact: true }).boundingBox();
    if (!running) throw new Error('Missing week legend');
    expect.soft(running.x - legend.x - legend.width).toBe(18);
    const tabs = await page.getByRole('tablist', { name: 'Kalenderansicht' }).boundingBox();
    const back = await page.getByRole('button', { name: 'Vorherige Woche' }).boundingBox();
    if (!tabs || !back) throw new Error('Missing week controls');
    expect.soft(back.x - tabs.x - tabs.width).toBe(10);
  }
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await checkWeek();
  await page.evaluate(() => window.calendarContract.resolveRead(0, '', false));
  const retry = plan.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await checkWeek();
  await retry.press('Enter');
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  await page.evaluate(() => window.calendarContract.resolveRead(1, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await checkWeek();
});

test('a stale office week keeps retry focus until it recovers or the user switches panes', async ({
  page,
}) => {
  await openWeek(page, 768, 'start');
  await page.evaluate(() => window.renderQueue(6));
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  const retry = page.getByRole('button', { name: 'Erneut versuchen', exact: true });
  async function answer(index: number, success: boolean) {
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(index + 1);
    await page.evaluate(([i, ok]) => window.calendarContract.resolveRead(i, 'Rohrprüfung', ok), [
      index,
      success,
    ] as const);
  }
  await answer(0, true);
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await answer(1, false);
  await expect(plan).toHaveAttribute('inert', '');
  await retry.press('Enter');
  await answer(2, false);
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  await retry.press('Enter');
  await answer(3, true);
  await expect(plan).toBeFocused();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await answer(4, false);
  await retry.press('Enter');
  const tasks = page.getByRole('tab', { name: 'Aufgaben' });
  await tasks.focus();
  await answer(5, true);
  await expect(page.getByRole('button', { name: 'Erneut versuchen', includeHidden: true })).toHaveCount(0);
  await expect(tasks).toBeFocused();
});

test('the first wide week reserves the search field before hydration', async ({ page }) => {
  await openWeek(page, 1920, 'calendar&server');
  const first = await page.evaluate(() => {
    const tools = document.querySelector('[data-pattern-region="filters"]');
    if (!tools) throw new Error('Missing calendar filters');
    return tools.getBoundingClientRect().x;
  });
  await page.evaluate(() => window.renderQueue(6));
  const search = page.getByRole('textbox', { name: 'Plantafel durchsuchen' });
  await expect(search).toBeVisible();
  expect((await controlPosition(search)).x).toBe(first);
});

for (const [pane, width] of [
  ['calendar', 320],
  ['start', 375],
  ['calendar', 1280],
  ['calendar', 1920],
  ['start', 1920],
] as const) {
  test(`a populated ${pane} week shows one queue in the same slot through hydration at ${width} px`, async ({
    page,
  }) => {
    await openWeek(page, width, pane + '&populated');
    const before = await positions(page);
    const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
    const jobs = page.getByRole('button', { name: /^Einplanen:/ });
    await expect(jobs).toHaveCount(0);
    await page.evaluate(() => window.hydrateWeek());
    await expect(jobs).toHaveCount(width < 768 ? 2 : width === 1920 && pane === 'calendar' ? 6 : 4);
    await expect(page.getByRole('button', { name: /^Einplanen: .*prüfen 1/ })).toBeEnabled();
    await expect(plan.getByText('Rohrprüfung')).toBeVisible();
    expect(await positions(page)).toEqual(before);
    expect(await page.evaluate(() => window.calendarContract.reads.length)).toBe(0);
  });
}

async function visibleDays(plan: Locator) {
  return plan.evaluate((root) =>
    [...root.querySelectorAll('section:has([data-week-part])')]
      .filter((day) => {
        const { width, top } = day.getBoundingClientRect();
        return width > 0 && top < root.getBoundingClientRect().bottom;
      })
      .map((day) => {
        const { y, height } = day.getBoundingClientRect();
        return [y, height];
      }),
  );
}

for (const [width, week] of [
  [320, 'busy'],
  [375, 'unassigned'],
  [375, 'busy&nomatch'],
] as const) {
  test(`the prefetched ${width} px week reserves visible days through hydration (${week})`, async ({
    page,
  }) => {
    await openWeek(page, width, 'calendar&populated&' + week);
    const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
    const before = await visibleDays(plan);
    const queue = await positions(page);
    await page.evaluate(() => window.hydrateWeek());
    await expect(plan.getByRole('button', { name: 'Heute, Di 8.9.', exact: true })).toBeEnabled();
    const ready = await visibleDays(plan);
    expect(ready.length).toBeGreaterThanOrEqual(week === 'unassigned' ? 3 : 2);
    expect(before).toHaveLength(ready.length);
    expect(await positions(page)).toEqual(queue);
    const values = before.flat();
    for (const [index, value] of ready.flat().entries())
      expect(Math.abs(value - (values[index] ?? Infinity))).toBeLessThanOrEqual(8);
    expect(
      await page.evaluate(() => [
        window.calendarContract.reads.length,
        window.calendarContract.boardSignals.length,
      ]),
    ).toEqual([0, 0]);
  });
}

test('an employee without a board row sees their assigned visit in the day', async ({ page }) => {
  await openWeek(page, 375, 'calendar&populated&today&employee&outside');
  await page.evaluate(() => window.hydrateWeek());
  await expect(page.getByRole('button', { name: /Rohrprüfung/ })).toBeVisible();
});

for (const width of [320, 375]) {
  test(`the first ${width} px frame of an own week holds the days without a name or the desktop grid`, async ({
    page,
  }) => {
    await openWeek(page, width, 'calendar&populated&busy&employee');
    const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
    await expect(plan.getByRole('grid')).toBeHidden();
    await expect(plan.getByText('Alex Test').filter({ visible: true })).toHaveCount(0);
    const before = await visibleDays(plan);
    await page.evaluate(() => window.hydrateWeek());
    await expect(plan.getByRole('button', { name: 'Heute, Di 8.9.', exact: true })).toBeEnabled();
    const ready = await visibleDays(plan);
    expect(ready.length).toBeGreaterThanOrEqual(3);
    expect(before.length).toBeGreaterThanOrEqual(ready.length);
    const values = before.flat();
    for (const [index, value] of ready.flat().entries())
      expect(Math.abs(value - (values[index] ?? Infinity))).toBeLessThanOrEqual(8);
  });

  for (const day of ['ordinary', 'closure'])
    test(`the first ${width} px frame of an own day holds the visit's place instead of the hours (${day})`, async ({
      page,
    }) => {
      await openWeek(page, width, 'calendar&populated&today&employee&' + day);
      const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
      await expect(plan.getByRole('grid')).toBeHidden();
      const waiting = plan.getByRole('status', { name: 'Kalender wird geladen' });
      const place = await waiting.locator('[data-loading-visit="day"]:visible').boundingBox();
      await page.evaluate(() => window.hydrateWeek());
      const visit = plan.getByRole('button', { name: /Rohrprüfung/ });
      await expect(visit).toBeVisible();
      await expect(waiting).toHaveCount(0);
      const card = await visit.boundingBox();
      expect(Math.abs((card?.y ?? 0) - (place?.y ?? Infinity))).toBeLessThanOrEqual(8);
    });
}

for (const width of [320, 375]) {
  for (const visits of [7, 14]) {
    test(`an own Monday with ${visits} visits keeps its place and the next day at ${width} px`, async ({
      page,
    }) => {
      await openWeek(page, width, `calendar&populated&employee&overflow=stack&visits=${visits}`);
      const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
      const before = await visibleDays(plan);
      await page.evaluate(() => window.hydrateWeek());
      await expect(plan.getByRole('button', { name: 'Heute, Di 8.9.', exact: true })).toBeEnabled();
      const ready = await visibleDays(plan);
      expect(before.length).toBeGreaterThanOrEqual(ready.length);
      const values = before.flat();
      for (const [index, value] of ready.flat().entries())
        expect(Math.abs(value - (values[index] ?? Infinity))).toBeLessThanOrEqual(8);
    });
  }
}

// The visit count wraps the first period beside the button. Today's date wraps the second beside the arrows.
for (const [width, date, people] of [
  [768, '2026-09-29', ['office', 'employee', 'office&overlap']],
  [320, '2026-10-28', ['office', 'employee']],
] as const) {
  for (const who of people) {
    test(`a long period keeps the ${who} week in place through hydration at ${width} px`, async ({
      page,
    }) => {
      await openWeek(page, width, `calendar&populated&${who}&date=${date}`);
      const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
      const top = () => plan.evaluate((node) => node.getBoundingClientRect().top);
      const before = await top();
      await page.evaluate(() => window.hydrateWeek());
      await expect(page.getByRole('button', { name: 'Nächste Woche', exact: true })).toBeEnabled();
      await nextFrames(page);
      if (who === 'office&overlap')
        await expect(page.getByRole('banner')).toContainText(/1 Konflikt · 6 ohne Termin/);
      expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
    });
  }
}

for (const width of [320, 1280]) {
  test(`an own week without a row says why and leaves the kept office filters alone at ${width} px`, async ({
    page,
  }) => {
    await openWeek(page, width, 'calendar&filtered&employee&outside');
    await page.evaluate(() => window.hydrateWeek());
    await expect(page.getByRole('button', { name: 'Nächste Woche', exact: true })).toBeEnabled();
    const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
    const empty = plan.locator('[data-slot="empty-state"]').filter({ visible: true });
    await expect(empty).toContainText('Keine Wochenansicht für dich');
    await expect(empty.getByRole('button')).toHaveCount(0);
  });
}

for (const width of [1535, 1536, 1920]) {
  for (const who of ['office', 'employee']) {
    test(`the first ${width} px frame of a busy ${who} week holds every visit in its final lane`, async ({
      page,
    }) => {
      await openWeek(page, width, 'calendar&populated&busy&' + who);
      const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
      const lanes = () =>
        Promise.all(
          ['Wartung', 'Prüfung', 'Einbau'].map((title) =>
            plan.getByRole('button', { name: new RegExp(title) }).boundingBox(),
          ),
        );
      const before = await lanes();
      expect(before).not.toContain(null);
      await page.evaluate(() => window.hydrateWeek());
      await expect(plan.getByRole('button', { name: /Wartung/ })).toBeEnabled();
      await nextFrames(page);
      expect(await lanes()).toEqual(before);
    });
  }
}

for (const width of [320, 1280]) {
  test(`office filters kept from an earlier role hide nothing of an own week at ${width} px`, async ({
    page,
  }) => {
    await openWeek(page, width, 'calendar&filtered&nomatch&employee');
    await page.evaluate(() => window.hydrateWeek());
    const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
    await expect(plan.getByRole('button', { name: /Rohrprüfung/ })).toBeVisible();
    await expect(plan.getByText('Keine Zeilen für diese Auswahl')).toHaveCount(0);
    // The fixture also keeps hidden weekends, which an employee cannot switch back on.
    await expect(
      width < 768
        ? plan.getByRole('button', { name: 'So 13.9.', exact: true })
        : plan.getByRole('columnheader', { name: /^So\b.*13/ }),
    ).toBeAttached();
  });
}

async function mondayLayout(plan: Locator) {
  return plan
    .locator('section:has(> [data-week-part])')
    .filter({ hasText: 'Mo 7.9.' })
    .evaluate((day) => {
      const groups = [...day.children].slice(1);
      return {
        day: day.getBoundingClientRect().height,
        firstGroup: groups[0]?.getBoundingClientRect().height,
        people: groups.length,
        blocks: groups.reduce((count, group) => count + group.childElementCount - 1, 0),
      };
    });
}

for (const width of [320, 375]) {
  for (const [week, people, blocks] of [
    ['large', 16, 16],
    ['stack', 1, 14],
    ['mixed', 13, 25],
  ] as const) {
    test(`a capped week reserves the remaining groups and visits at ${width} px (${week})`, async ({
      page,
    }) => {
      await openWeek(page, width, 'calendar&populated&overflow=' + week);
      const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
      const before = await mondayLayout(plan);
      expect(before).toMatchObject({ people: week === 'large' ? 10 : 1, blocks: 10 });
      await page.evaluate(() => window.hydrateWeek());
      await expect(plan.getByRole('button', { name: 'Heute, Di 8.9.', exact: true })).toBeEnabled();
      expect(await mondayLayout(plan)).toEqual({ ...before, people, blocks });
    });
  }
}

for (const width of [320, 375, 1280]) {
  test(`a saved conflict filter with no matching week rows keeps the queue and the reset in place through hydration at ${width} px`, async ({
    page,
  }) => {
    await openWeek(page, width, 'calendar&filtered');
    const reset = page.getByRole('button', { name: 'Filter zurücksetzen', exact: true });
    await expect(reset).toBeVisible();
    // On the phone the pane holds the queue's placeholder until hydration, so compare what the user sees.
    const seen = async () => {
      const { x, y, height } = await positions(page);
      return { queue: { x, y, height }, reset: await controlPosition(reset) };
    };
    const before = await seen();
    await page.evaluate(() => window.hydrateWeek());
    const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
    const job = page.getByRole('button', { name: /^Einplanen: .*prüfen 1/ });
    await expect(job).toBeEnabled();
    await expect(plan.getByText('Keine Zeilen für diese Auswahl')).toBeVisible();
    expect(await seen()).toEqual(before);
    await job.focus();
    await expect(job).toBeFocused();
    await reset.press('Enter');
    await expect(plan.getByText('Rohrprüfung')).toBeVisible();
    const filter = page.getByRole('button', { name: /^Filter,/ });
    await filter.press('Enter');
    await page.getByRole('checkbox', { name: /Nur Konflikte/ }).press('Space');
    await page.keyboard.press('Escape');
    await expect(filter).toBeFocused();
    await expect(reset).toBeVisible();
    expect(await seen()).toEqual(before);
    expect(
      await page.evaluate(() => [
        window.calendarContract.reads.length,
        window.calendarContract.boardSignals.length,
      ]),
    ).toEqual([0, 0]);
  });
}

for (const pane of ['calendar', 'start', 'calendar&today']) {
  test(`Team finds a person without an account and keeps their shared visit in ${pane}`, async ({ page }) => {
    await openWeek(page, 1280, pane + '&populated&overflow=large&shared');
    await page.evaluate(() => window.hydrateWeek());
    await expect(page.getByRole('button', { name: 'Einsatz planen', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: /^Team:/ }).click();
    const search = page.getByLabel('Mitarbeiter filtern');
    await search.fill('alex@example.org');
    await expect(page.getByRole('checkbox', { name: /Alex Test 01/ })).toHaveCount(1);
    await search.clear();
    await expect(page.getByRole('checkbox', { name: /Alex Test/ })).toHaveCount(16);
    await page.getByRole('button', { name: 'Keine auswählen' }).click();
    await search.fill('Test 02');
    await page.getByRole('checkbox', { name: 'Alex Test 02' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /^Team: 1 / })).toBeVisible();
    const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
    await expect(plan.getByText('Alex Test 02', { exact: true })).toBeVisible();
    await expect(plan.getByText('Alex Test 01', { exact: true })).toHaveCount(0);
    await expect(plan.getByText('Rohrprüfung', { exact: true })).toBeVisible();
  });
}
