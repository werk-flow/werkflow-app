import { expect, test, type Locator } from '@playwright/test';
import {
  clockDock,
  clockStatus,
  openRunningClockSheet,
  runningClockLauncher,
} from '../golden/support/steps/time-clock';
import { appFonts } from './app-fonts';
import { RUNNING_CLOCK_STATE } from './clock-state-fixture';
import { mountClock, setNetwork } from './clock-unsent-support';

const job = {
  id: '40000000-0000-4000-8000-000000000001',
  title: 'Heizungsanlage im Hinterhaus prüfen und Umwälzpumpe im Technikraum austauschen',
  jobNumber: 'A-2026-0142',
  status: 'in_bearbeitung',
  projectName: null,
  clientName: 'Hausverwaltung am Marktplatz',
};

test.describe('employee clock on touch', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test('at 844 px the touch minimum preserves the 48 px clock actions', async ({ page }) => {
    const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
    if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
    await mountClock(page, RUNNING_CLOCK_STATE);
    await page.addStyleTag({ path: css });
    await clockDock(page).evaluate((dock) => dock.setAttribute('data-field-worker', ''));
    const sheet = await openRunningClockSheet(page);
    const pause = sheet.getByRole('button', { name: 'Pause', exact: true });
    await expect(pause).toBeVisible();
    await expect
      .poll(() => pause.evaluate((button) => button.getBoundingClientRect().height))
      .toBeGreaterThanOrEqual(48);
  });
});

async function expectDockFit(dock: Locator, width: number) {
  const rail = width >= 768 ? 248 : 0;
  const bottom = rail ? 900 : 900 - 72;
  await expect
    .poll(() =>
      dock.evaluate((element) => {
        const { left, right, bottom, height } = element.getBoundingClientRect();
        const reserve = getComputedStyle(document.documentElement).getPropertyValue('--clock-dock-height');
        return {
          left,
          right,
          bottom,
          overflow: element.scrollWidth - element.clientWidth,
          reserved: reserve === `${height}px`,
        };
      }),
    )
    .toEqual({ left: rail, right: width, bottom, overflow: 0, reserved: true });

  const targets = await dock.getByRole('button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return {
        label: button.textContent || button.getAttribute('aria-label'),
        y,
        size: Math.min(width, height),
        reachable: button.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
        clipped: [...button.querySelectorAll('span')].some((label) => label.scrollWidth > label.clientWidth),
      };
    }),
  );
  expect(targets, `Clock actions at ${width}px`).toHaveLength(3);
  const actions = targets.filter(({ label }) => label === 'Pause' || label === 'Fahrt starten');
  expect(actions, `Running actions at ${width}px`).toHaveLength(2);
  expect(actions[0]?.y, `Keep actions together at ${width}px`).toBe(actions[1]?.y);
  for (const target of targets) {
    const context = `${target.label} at ${width}px`;
    expect(target.size, context).toBeGreaterThanOrEqual(44);
    expect(target, context).toMatchObject({ reachable: true, clipped: false });
  }
}

test('a long running job leaves both clock actions legible across the sidebar breakpoint', async ({
  page,
}) => {
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  const server = await mountClock(page, {
    ...RUNNING_CLOCK_STATE,
    activeJobId: job.id,
    activeJobInfo: job,
    currentActivity: { kind: 'work', allocationKind: 'job', jobId: job.id },
  });
  await page.addStyleTag({ path: css });
  await page.addStyleTag({ content: appFonts() });
  await page.evaluate(() => document.fonts.ready);
  const dock = clockDock(page);
  await expect(clockStatus(page)).toContainText(job.title);
  await expect(runningClockLauncher(page)).toBeEnabled();
  for (const name of ['Pause', 'Fahrt starten']) {
    await expect(dock.getByRole('button', { name, exact: true })).toBeEnabled();
  }
  const marker = dock.getByText('Ohne Netz', { exact: true });
  for (const offline of [false, true]) {
    if (offline) {
      await setNetwork(page, server, false);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    }
    for (const width of [768, 769, 767, 320, 375, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      if (offline) await expect(marker).toBeInViewport({ ratio: 1 });
      await expectDockFit(dock, width);
      await expect(clockStatus(page)).toBeInViewport({ ratio: 1 });
    }
  }
});

for (const [width, height] of [
  [844, 390],
  [667, 375],
  [1024, 768],
] as const)
  test(`the running clock's dialog stays on a screen of ${width} x ${height}`, async ({ page }) => {
    const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
    if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
    await page.setViewportSize({ width, height });
    await mountClock(page, RUNNING_CLOCK_STATE);
    await page.addStyleTag({ path: css });
    await page.addStyleTag({ content: '*, ::before, ::after { animation: none !important; }' });
    await runningClockLauncher(page).click();
    const dialog = page.getByRole('dialog');
    const close = dialog.getByRole('button', { name: 'Schließen', exact: true });
    await expect(close).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('heading')).toBeInViewport({ ratio: 1 });
    for (const action of await dialog.getByRole('button').all()) {
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport({ ratio: 1 });
    }
    await close.click();
    await expect(dialog).toHaveCount(0);
  });
