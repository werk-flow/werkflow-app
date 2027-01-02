import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import type { LiveClockState } from '@/lib/time-tracking/types';
import { expectGone } from '../golden/support/steps/shared';
import { clockDock, clockStatus } from '../golden/support/steps/time-clock';
import { CLOCK_ORGANIZATION_ID, OPENED_JOB_ID, RUNNING_CLOCK_STATE } from './clock-state-fixture';
import { CLOCKED_OUT_STATE } from './clock-unsent-support';
import { appFonts } from './app-fonts';
import { loadContractBundle } from './open-fixture';

declare global {
  interface Window {
    clockReadCancellation: {
      signals: AbortSignal[];
      abortEvents: number;
      releaseOldRead: (() => void) | null;
    };
  }
}

async function mountClock(
  page: Page,
  options: { withStyles?: boolean; fixture?: 'clock' | 'clock-overview' } = {},
): Promise<void> {
  assertWorkspaceTestLock();
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  if (options.withStyles) await page.addStyleTag({ path: css });
  await page.evaluate((fixture) => {
    window.uiContractFixture = fixture;
    window.clockContract = { transitions: [], directResult: null, resolveTransition: null };
  }, options.fixture ?? 'clock');
  await loadContractBundle(page);
}

const RESUME_JOB = {
  id: '40000000-0000-4000-8000-000000000001',
  title: 'Heizungswartung Müller',
  jobNumber: 'A-2026-0142',
  status: 'in_bearbeitung',
  projectName: null,
  clientName: 'Familie Müller',
};
const BREAK_CLOCK_STATE: LiveClockState = {
  ...RUNNING_CLOCK_STATE,
  status: 'on_break',
  isOnBreak: true,
  breakStartTime: RUNNING_CLOCK_STATE.statusStartedAt,
  currentActivity: { kind: 'break', allocationKind: 'none' },
  resumeActivity: { kind: 'work', allocationKind: 'job', jobId: RESUME_JOB.id },
  resumeJobInfo: RESUME_JOB,
};

const RESUMED_CLOCK_STATE: LiveClockState = {
  ...RUNNING_CLOCK_STATE,
  sessionVersion: 8,
  activeJobId: RESUME_JOB.id,
  activeJobInfo: RESUME_JOB,
  currentActivity: { kind: 'work', allocationKind: 'job', jobId: RESUME_JOB.id },
  resumeActivity: { kind: 'work', allocationKind: 'job', jobId: RESUME_JOB.id },
  resumeJobInfo: RESUME_JOB,
};

const LOST_ASSIGNMENT: LiveClockState = {
  ...RESUMED_CLOCK_STATE,
  resumeActivity: RUNNING_CLOCK_STATE.resumeActivity,
  resumeJobInfo: null,
};

async function openMoreActivities(page: Page, state: LiveClockState) {
  await page.route('**/api/time-tracking-state?**', (route) =>
    route.fulfill({ json: { success: true, state } }),
  );
  await mountClock(page);
  await page.getByRole('button', { name: 'Laufende Zeiterfassung öffnen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Weitere Aktivitäten …' }).click();
  return page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Aktivität wechseln' }) });
}

test('the activity dialog keeps the job unallocated after the user clears it and switches activity', async ({
  page,
}) => {
  const dialog = await openMoreActivities(page, RESUMED_CLOCK_STATE);
  await dialog.getByRole('button', { name: 'Lösen' }).click();
  await dialog.getByRole('button', { name: 'Notdienst' }).click();
  await dialog.getByRole('button', { name: 'Aktivität wechseln' }).click();
  await expect
    .poll(() => page.evaluate(() => window.clockContract.transitions))
    .toMatchObject([
      { action: 'switch', selection: { kind: 'callout', allocationKind: 'unallocated', jobId: null } },
    ]);
});

for (const { name, state, initial, jobId } of [
  { name: 'drops an ineligible job', state: LOST_ASSIGNMENT, initial: 'Arbeit', jobId: null },
  { name: 'keeps an eligible job', state: RESUMED_CLOCK_STATE, initial: 'Arbeit', jobId: RESUME_JOB.id },
  {
    name: 'resumes an eligible job after a break',
    state: BREAK_CLOCK_STATE,
    initial: 'Pause',
    jobId: RESUME_JOB.id,
  },
]) {
  test(`switching to travel in the activity dialog ${name}`, async ({ page }) => {
    const dialog = await openMoreActivities(page, state);
    const confirm = dialog.getByRole('button', { name: 'Aktivität wechseln' });
    const running = dialog.getByRole('button', { name: initial, exact: true });
    const travel = dialog.getByRole('button', { name: 'Fahrt', exact: true });
    const job = dialog.getByRole('button', { name: /^Auftrag auswählen:/ });
    await expect(running).toHaveAttribute('aria-pressed', 'true');
    if (initial === 'Arbeit') await expect(job).toContainText(RESUME_JOB.title);
    await expect(confirm).toBeDisabled();
    await travel.click();
    await expect.soft(job).toContainText(jobId ? RESUME_JOB.title : 'Ohne Auftrag');
    await running.click();
    await expect(confirm).toBeDisabled();
    await travel.click();
    await confirm.click();
    await expect
      .poll(() => page.evaluate(() => window.clockContract.transitions))
      .toMatchObject([
        {
          action: 'switch',
          selection: { kind: 'travel', allocationKind: jobId ? 'job' : 'unallocated', jobId },
        },
      ]);
  });
}

async function openFromJobPage(page: Page, state: LiveClockState) {
  await page.route('**/api/time-tracking-state?**', (route) =>
    route.fulfill({ json: { success: true, state } }),
  );
  await mountClock(page);
  await page.getByRole('button', { name: 'Aktivität am Auftrag wählen' }).click();
  return page.getByRole('dialog');
}

for (const { name, state, jobId } of [
  { name: 'takes its job on a break', state: BREAK_CLOCK_STATE, jobId: OPENED_JOB_ID },
  { name: 'takes its job when the running job is ineligible', state: LOST_ASSIGNMENT, jobId: OPENED_JOB_ID },
  { name: 'keeps an eligible running job', state: RESUMED_CLOCK_STATE, jobId: RESUME_JOB.id },
]) {
  test(`switching to travel from a job page ${name}`, async ({ page }) => {
    const dialog = await openFromJobPage(page, state);
    const confirm = dialog.getByRole('button', { name: 'Aktivität wechseln' });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole('button', { name: 'Fahrt', exact: true }).click();
    await confirm.click();
    await expect
      .poll(() => page.evaluate(() => window.clockContract.transitions))
      .toMatchObject([{ action: 'switch', selection: { kind: 'travel', allocationKind: 'job', jobId } }]);
  });
}

for (const { name, state, confirm, action } of [
  {
    name: 'puts work without a job on it',
    state: RUNNING_CLOCK_STATE,
    confirm: 'Aktivität wechseln',
    action: 'switch',
  },
  {
    name: 'recovers work on an ineligible job',
    state: { ...LOST_ASSIGNMENT, recoveryReason: 'open_too_long' },
    confirm: 'Prüfen und fortsetzen',
    action: 'recover_continue',
  },
]) {
  test(`confirming the untouched dialog from a job page ${name}`, async ({ page }) => {
    const dialog = await openFromJobPage(page, state);
    await dialog.getByRole('button', { name: confirm }).click();
    await expect
      .poll(() => page.evaluate(() => window.clockContract.transitions))
      .toMatchObject([{ action, selection: { kind: 'work', allocationKind: 'job', jobId: OPENED_JOB_ID } }]);
  });
}

test('a break resumes its job from the hot key and the sheet, and hot keys wait for readiness', async ({
  page,
}) => {
  let releaseRead: () => void = () => {
    throw new Error('Read barrier was not initialized.');
  };
  const heldRead = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  let resumed = false;
  await page.route('**/api/time-tracking-state?**', async (route) => {
    await heldRead;
    await route.fulfill({
      json: { success: true, state: resumed ? RESUMED_CLOCK_STATE : BREAK_CLOCK_STATE },
    });
  });
  await mountClock(page);
  await expect(page.getByRole('button', { name: 'Zeiterfassung starten', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: /^Weiter: Arbeit/ })).toHaveCount(0);
  releaseRead();
  const resumeHotKey = page.getByRole('button', {
    name: 'Weiter: Arbeit · Heizungswartung Müller · A-2026-0142 · Familie Müller',
    exact: true,
  });
  await expect(resumeHotKey).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Weiter ohne Auftrag', exact: true })).toBeEnabled();
  await expect(clockStatus(page)).toHaveText('Pause');

  await page.getByRole('button', { name: 'Laufende Zeiterfassung öffnen', exact: true }).click();
  const sheet = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Laufende Zeiterfassung' }) });
  await expect(
    sheet.getByRole('button', {
      name: 'Weiter: Arbeit · Heizungswartung Müller · A-2026-0142 · Familie Müller',
      exact: true,
    }),
  ).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Anderer Auftrag …', exact: true })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Erfassung beenden', exact: true })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Weitere Aktivitäten …', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await resumeHotKey.click();
  await expect.poll(() => page.evaluate(() => window.clockContract.transitions.length)).toBe(1);
  expect(await page.evaluate(() => window.clockContract.transitions[0])).toMatchObject({
    action: 'switch',
    expectedSessionId: BREAK_CLOCK_STATE.sessionId,
    expectedVersion: 7,
    selection: { kind: 'work', allocationKind: 'job', jobId: RESUME_JOB.id },
  });
  await expect(resumeHotKey).toBeDisabled();
  resumed = true;
  await page.evaluate(() => {
    window.clockContract.resolveTransition?.();
  });
  await expect(clockStatus(page)).toHaveText(
    'Arbeit · Heizungswartung Müller · A-2026-0142 · Familie Müller',
  );
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
});

for (const width of [320, 375]) {
  test(`at ${width}px the break keeps the dock still and identifies both resume choices`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    let state = RESUMED_CLOCK_STATE;
    await page.route('**/api/time-tracking-state?**', (route) =>
      route.fulfill({ json: { success: true, state } }),
    );
    await mountClock(page, { withStyles: true });
    await page.addStyleTag({ content: appFonts() });
    const dock = clockDock(page);
    await expect(dock.getByRole('button', { name: 'Pause' })).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    const running = await dock.boundingBox();
    // The widest digits in the app font must fit inside the number's own clipping box.
    const jobNumber = 'AUF-2026-88888';
    state = { ...BREAK_CLOCK_STATE, sessionVersion: 9, resumeJobInfo: { ...RESUME_JOB, jobNumber } };
    await page.getByRole('button', { name: 'Nach dem Speichern aktualisieren' }).click();
    await expect(dock.getByRole('button', { name: 'Weiter ohne Auftrag' })).toBeEnabled();
    expect.soft(await dock.boundingBox()).toEqual(running);
    const number = dock.getByText(jobNumber, { exact: true });
    const widths = await number.evaluate((el) => ({ text: el.scrollWidth, visible: el.clientWidth }));
    expect(widths.text).toBeLessThanOrEqual(widths.visible);
    const labels = await dock.getByRole('button', { name: /^Weiter/ }).evaluateAll((buttons) =>
      buttons.map((button) => {
        const words = document.createRange();
        words.selectNodeContents(button);
        const box = button.getBoundingClientRect();
        return {
          text: button.textContent,
          fits: [...words.getClientRects()].every(
            (r) => r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom,
          ),
        };
      }),
    );
    expect(labels).toEqual([
      { text: expect.stringContaining(jobNumber), fits: true },
      { text: expect.stringContaining('ohne Auftrag'), fits: true },
    ]);
  });
}

test('the clock dock publishes its height for the layout reserve, keeps its button still on a late read, and its hot keys share one row on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let releaseRead: () => void = () => {
    throw new Error('Read barrier was not initialized.');
  };
  const heldRead = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  await page.route('**/api/time-tracking-state?**', async (route) => {
    await heldRead;
    await route.fulfill({ json: { success: true, state: BREAK_CLOCK_STATE } });
  });
  await mountClock(page, { withStyles: true });
  const launcher = page.getByRole('button', { name: 'Zeiterfassung starten', exact: true });
  await expect(launcher).toBeDisabled();
  const buttonBox = (name: string): Promise<{ x: number; y: number }> =>
    page.getByRole('button', { name, exact: true }).evaluate((element) => ({
      x: element.getBoundingClientRect().x,
      y: element.getBoundingClientRect().y,
    }));
  const loading = await buttonBox('Zeiterfassung starten');
  releaseRead();
  await expect(page.getByRole('button', { name: 'Weiter ohne Auftrag', exact: true })).toBeEnabled();
  // The read adds the hot keys' row above; the round button stays where the finger expects it.
  expect(await buttonBox('Laufende Zeiterfassung öffnen')).toEqual(loading);
  const dock = clockDock(page);
  const published = (): Promise<string> =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--clock-dock-height'));
  // The layout pads the page column by the published height: it must be the
  // dock's own. The publisher writes the dock's whole-pixel height after the
  // hot keys' row resizes it, so the poll waits for that write.
  const ownHeight = (): Promise<string> =>
    dock.evaluate((element) => (element instanceof HTMLElement ? `${element.offsetHeight}px` : 'no element'));
  await expect.poll(async () => (await published()) === (await ownHeight())).toBe(true);
  const keyTops = await Promise.all(
    ['Weiter: Arbeit · Heizungswartung Müller · A-2026-0142 · Familie Müller', 'Weiter ohne Auftrag'].map(
      async (name) =>
        dock
          .getByRole('button', { name, exact: true })
          .evaluate((element) => Math.round(element.getBoundingClientRect().top)),
    ),
  );
  // Both hot keys sit in one row below the status line, never stacked over the page.
  expect(new Set(keyTops).size).toBe(1);
});

test('with the app stylesheet at phone width every clock action is a 44 px target and the selected tile is not clipped', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/time-tracking-state?**', (route) =>
    route.fulfill({ json: { success: true, state: BREAK_CLOCK_STATE } }),
  );
  await mountClock(page, { withStyles: true });
  const hotKey = page.getByRole('button', {
    name: 'Weiter: Arbeit · Heizungswartung Müller · A-2026-0142 · Familie Müller',
    exact: true,
  });
  await expect(hotKey).toBeEnabled();
  const hotKeyHeight = await hotKey.evaluate((element) => element.getBoundingClientRect().height);
  expect(hotKeyHeight).toBeGreaterThanOrEqual(44);

  await page.getByRole('button', { name: 'Laufende Zeiterfassung öffnen', exact: true }).click();
  const sheet = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Laufende Zeiterfassung' }) });
  const actionHeights = await sheet
    .getByRole('group', { name: 'Nächste Aktion' })
    .getByRole('button')
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
  expect(actionHeights.length).toBeGreaterThan(0);
  for (const height of actionHeights) expect(height).toBeGreaterThanOrEqual(44);

  await sheet.getByRole('button', { name: 'Weitere Aktivitäten …', exact: true }).click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Aktivität wechseln' }) });
  const selectedTile = dialog.getByRole('button', { name: 'Pause', exact: true });
  await expect(selectedTile).toHaveAttribute('aria-pressed', 'true');
  const geometry = await selectedTile.evaluate((element) => {
    const body = element.closest('[data-slot="dialog-body"]');
    if (!body) throw new Error('The activity dialog must scroll inside DialogBody.');
    const tile = element.getBoundingClientRect();
    const scroller = body.getBoundingClientRect();
    return {
      tileTop: tile.top,
      tileBottom: tile.bottom,
      scrollerTop: scroller.top,
      scrollerBottom: scroller.bottom,
    };
  });
  expect(geometry.tileTop).toBeGreaterThanOrEqual(geometry.scrollerTop);
  expect(geometry.tileBottom).toBeLessThanOrEqual(geometry.scrollerBottom);
});

test('unknown clock state blocks real controls and direct calls until the canonical session loads', async ({
  page,
}) => {
  let releaseRead: () => void = () => {
    throw new Error('Read barrier was not initialized.');
  };
  const heldRead = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  let reads = 0;
  await page.route('**/api/time-tracking-state?**', async (route) => {
    expect(route.request().method()).toBe('GET');
    const url = new URL(route.request().url());
    expect(url.searchParams.get('organizationId')).toBe(CLOCK_ORGANIZATION_ID);
    expect(url.searchParams.get('kind')).toBe('clock');
    reads += 1;
    await heldRead;
    await route.fulfill({
      json: { success: true, state: { ...RUNNING_CLOCK_STATE, sessionVersion: reads > 1 ? 8 : 7 } },
    });
  });
  await mountClock(page);
  await expect.poll(() => reads).toBe(1);
  await expect(page.getByRole('button', { name: 'Zeiterfassung starten', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Direkter Startversuch' }).click();
  await expect
    .poll(() => page.evaluate(() => window.clockContract.directResult))
    .toEqual({ success: false, error: 'time_transition_failed' });
  expect(await page.evaluate(() => window.clockContract.transitions)).toEqual([]);
  await page.getByRole('button', { name: 'Aktivitätsdialog prüfen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Starten', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('status')).toHaveText('Zeitstatus wird geladen…');
  releaseRead();
  // The dialog preselects the running activity; confirming that is not a
  // switch and stays disabled until something changes (owner rule, 2026-09-17).
  await expect(dialog.getByRole('button', { name: 'Erfassung beenden', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Aktivität wechseln', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Fahrt', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Aktivität wechseln', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Aktivität wechseln', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.clockContract.transitions.length)).toBe(1);
  expect(await page.evaluate(() => window.clockContract.transitions[0])).toMatchObject({
    organizationId: CLOCK_ORGANIZATION_ID,
    action: 'switch',
    expectedSessionId: RUNNING_CLOCK_STATE.sessionId,
    expectedVersion: 7,
    selection: {
      kind: 'travel',
      allocationKind: 'unallocated',
      jobId: null,
      travelRoute: 'unspecified',
      travelRole: 'unspecified',
    },
  });
  await expect(dialog.getByRole('button', { name: 'Aktivität wechseln', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Erfassung beenden', exact: true })).toBeDisabled();
  await page.evaluate(() => {
    window.clockContract.resolveTransition?.();
  });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Zeitstatus', { exact: true })).toHaveText('Bereit: 8');
});

test('the overview keeps the clock usable while its own time failed to load, and the failed part alone reads again', async ({
  page,
}) => {
  await page.clock.install({ time: new Date(RUNNING_CLOCK_STATE.fetchedAt) });
  let clock: LiveClockState = CLOCKED_OUT_STATE;
  await page.route('**/api/time-tracking-state?**', (route) =>
    route.fulfill({ json: { success: true, state: clock } }),
  );
  await mountClock(page, { fixture: 'clock-overview', withStyles: true });
  const failure = page
    .getByRole('alert')
    .filter({ hasText: 'Deine Arbeitszeit konnte nicht geladen werden' });
  const actions = page.getByRole('group', { name: 'Nächste Aktion' });
  await expect(failure).toBeVisible();
  const answerTransition = async (count: number, next: LiveClockState): Promise<void> => {
    await expect.poll(() => page.evaluate(() => window.clockContract.transitions.length)).toBe(count);
    clock = next;
    await page.evaluate(() => window.clockContract.resolveTransition?.());
  };

  // In and out, with the failure on screen the whole time.
  await actions.getByRole('button', { name: 'Arbeit starten', exact: true }).click();
  await answerTransition(1, RUNNING_CLOCK_STATE);
  await actions.getByRole('button', { name: 'Erfassung beenden', exact: true }).click();
  await answerTransition(2, CLOCKED_OUT_STATE);
  await expect(actions.getByRole('button', { name: 'Arbeit starten', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.clockContract.transitions.map(({ action }) => action))).toEqual([
    'start',
    'end',
  ]);
  await expect(failure).toBeVisible();

  // The retry brings the day and the week; the clock's actions stay the element they were.
  const mounted = await actions.elementHandle();
  if (!mounted) throw new Error('The clock actions must be on the page.');
  await failure.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(
    page.getByRole('main').getByText('Du bist nicht eingestempelt.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel(/^Mo: Anwesenheit/)).toBeVisible();
  await expectGone(failure);
  expect(await actions.evaluate((element, before) => element === before, mounted)).toBe(true);
});

test('the overview says once in words that the clock could not be read, and never shows the error code', async ({
  page,
}) => {
  await page.route('**/api/time-tracking-state?**', (route) =>
    route.fulfill({ status: 503, json: { success: false, error: 'time_state_read_failed' } }),
  );
  await mountClock(page, { fixture: 'clock-overview' });
  const shortcuts = page.getByRole('region', { name: 'Schnellzugriff', exact: true });
  await expect(shortcuts.getByRole('status')).toHaveText(
    'Der Zeitstatus konnte nicht sicher geladen werden.',
  );
  await expect(shortcuts.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeEnabled();
  await expect(page.getByRole('main')).not.toContainText('time_state_read_failed');
});

/** Holds the first clock GET until the test releases it; every later GET answers session version 8. */
async function holdFirstClockRead(page: Page): Promise<void> {
  await page.addInitScript((runningState) => {
    window.clockReadCancellation = { signals: [], abortEvents: 0, releaseOldRead: null };
    // The fixture's service boundary captures this fetch and forwards clock GETs.
    window.fetch = Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
        const request = new Request(
          input instanceof Request ? input : new URL(String(input), location.href),
          init,
        );
        const url = new URL(request.url);
        if (
          request.method !== 'GET' ||
          url.pathname !== '/api/time-tracking-state' ||
          url.searchParams.get('kind') !== 'clock' ||
          url.searchParams.get('organizationId') !== runningState.organizationId
        ) {
          throw new Error('Unexpected request in the clock cancellation contract.');
        }
        const observation = window.clockReadCancellation;
        observation.signals.push(request.signal);
        request.signal.addEventListener(
          'abort',
          () => {
            observation.abortEvents += 1;
          },
          { once: true },
        );
        if (observation.signals.length === 1) {
          // Deliberately allow late completion despite abort, exercising both safeguards.
          return new Promise<Response>((resolve) => {
            observation.releaseOldRead = () => resolve(Response.json({ success: true, state: runningState }));
          });
        }
        return Response.json({ success: true, state: { ...runningState, sessionVersion: 8 } });
      },
      {
        preconnect: () => {
          throw new Error('Unexpected preconnect in the clock cancellation contract.');
        },
      },
    );
  }, RUNNING_CLOCK_STATE);
}

test('clock refresh aborts its obsolete GET and rejects a late response from that read', async ({ page }) => {
  await holdFirstClockRead(page);
  await mountClock(page);
  await expect.poll(() => page.evaluate(() => window.clockReadCancellation.signals.length)).toBe(1);
  await expect(page.getByRole('button', { name: 'Zeiterfassung starten', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => window.clockReadCancellation.signals[0]?.aborted)).toBe(false);
  await page.getByRole('button', { name: 'Zeitstatus aktualisieren', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => ({
        requests: window.clockReadCancellation.signals.length,
        oldAborted: window.clockReadCancellation.signals[0]?.aborted,
        currentAborted: window.clockReadCancellation.signals[1]?.aborted,
        abortEvents: window.clockReadCancellation.abortEvents,
      })),
    )
    .toEqual({ requests: 2, oldAborted: true, currentAborted: false, abortEvents: 1 });
  await expect(page.getByLabel('Zeitstatus', { exact: true })).toHaveText('Bereit: 8');
  await expect(
    page.getByRole('button', { name: 'Laufende Zeiterfassung öffnen', exact: true }),
  ).toBeEnabled();
  await page.evaluate(async () => {
    window.clockReadCancellation.releaseOldRead?.();
    // Flush the response's promise chain and React's next paint before checking state.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(page.getByLabel('Zeitstatus', { exact: true })).toHaveText('Bereit: 8');
  expect(await page.evaluate(() => window.clockContract.transitions)).toEqual([]);
});

test('a save during a clock read lets that read finish and reads exactly once after it', async ({ page }) => {
  await holdFirstClockRead(page);
  await mountClock(page);
  await expect.poll(() => page.evaluate(() => window.clockReadCancellation.signals.length)).toBe(1);
  await page.getByRole('button', { name: 'Nach dem Speichern aktualisieren', exact: true }).click();
  // Flush the click's handlers and React's next paint before checking the read in flight.
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  expect(
    await page.evaluate(() => ({
      requests: window.clockReadCancellation.signals.length,
      firstAborted: window.clockReadCancellation.signals[0]?.aborted,
      abortEvents: window.clockReadCancellation.abortEvents,
    })),
    'A save must not abort the clock read in flight, nor start a second one beside it.',
  ).toEqual({ requests: 1, firstAborted: false, abortEvents: 0 });

  await page.evaluate(() => window.clockReadCancellation.releaseOldRead?.());
  await expect(page.getByLabel('Zeitstatus', { exact: true })).toHaveText('Bereit: 8');
  expect(
    await page.evaluate(() => ({
      requests: window.clockReadCancellation.signals.length,
      abortEvents: window.clockReadCancellation.abortEvents,
    })),
    'The save costs exactly one read after the one in flight.',
  ).toEqual({ requests: 2, abortEvents: 0 });
});

for (const failure of ['http-error', 'wrong-organization'] as const) {
  test(`clock ${failure} keeps controls disabled and retries through the real dialog`, async ({ page }) => {
    let recover = false;
    await page.route('**/api/time-tracking-state?**', (route) =>
      route.fulfill(
        recover
          ? { json: { success: true, state: RUNNING_CLOCK_STATE } }
          : failure === 'http-error'
            ? { status: 503, json: { success: false, error: 'time_state_read_failed' } }
            : {
                json: {
                  success: true,
                  state: { ...RUNNING_CLOCK_STATE, organizationId: '10000000-0000-4000-8000-000000000002' },
                },
              },
      ),
    );
    await mountClock(page);
    await expect(
      page.getByRole('alert').getByText('Der Zeitstatus konnte nicht sicher geladen werden', { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zeiterfassung starten', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Direkter Startversuch' }).click();
    await expect
      .poll(() => page.evaluate(() => window.clockContract.directResult))
      .toEqual({ success: false, error: 'time_transition_failed' });
    expect(await page.evaluate(() => window.clockContract.transitions)).toEqual([]);
    await page.getByRole('button', { name: 'Aktivitätsdialog prüfen' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Starten', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('status')).toHaveText('Der Zeitstatus konnte nicht sicher geladen werden.');
    recover = true;
    await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Erfassung beenden', exact: true })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Aktivität wechseln', exact: true })).toBeEnabled();
    expect(await page.evaluate(() => window.clockContract.transitions)).toEqual([]);
  });
}
