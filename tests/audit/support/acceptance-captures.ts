import { expectInteractionFeedback } from './interaction-audit';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import type { DialogOpenerId } from '../../../lib/testing/selection/dialog-inventory';
import { z } from '../../../lib/zod';
import { browserTestIdentity } from '../../../lib/testing/evidence/test-evidence';
import { withFileLock, writeJsonAtomically } from '../../../lib/testing/runner/file-lock';
import { browserRunPaths } from '../../../lib/testing/runs/run-paths';
import { settled } from '../../golden/support/steps/interaction';
import { inPageTab } from '../../golden/support/steps/shared';
import { NARROW_ONLY_HIDDEN_FROM, narrowOnlyTab } from './narrow-only-tab';
import {
  clockInLauncher,
  clockInOnJob,
  clockOut,
  runningClockLauncher,
} from '../../golden/support/steps/time-tracking';
import { currentRunKey } from '../../golden/support/run-state';
import type { TestWorld } from '../../golden/support/world';
import type { CaptureSpec } from './acceptance-rounds';
import { stateCapturePlan, type CaptureState } from './acceptance-state-plan';
import { withState, type OpenedView } from './acceptance-states';
import { showAppFonts } from './app-fonts';
import type { DialogOpener } from './dialog-opener';
import { openLayerAt } from './open-layer';
import { DESKTOP, VIEWPORT_HEIGHT } from './open-layer-plan';
import { expectPrimaryActions, primaryView } from './primary-actions';
import { shellSettlePlan } from './acceptance-settle-plan';
import { settleShell } from './settle-shell';
import { layoutNames, prepareLayoutDetails } from './layout-fixtures';
import { openSurface, surfaceDestination, type SurfaceDestination } from './surface-routes';
import { switchScheme } from '../../../lib/testing/scheme';

// The capture fixture of rendered acceptance (docs/technical/standards-audit.md,
// "Rendered design acceptance"). It refuses to write a capture of a screen that
// is not ready: the URL must be the requested page (never the login), the page
// title visible, every live read and busy signal settled, the fonts loaded, the clock button
// ready and no failed region on screen. A capture that declares a `state`
// asks for its loading or error state instead, which the fixture produces and
// proves (captureState below). Each image lands under
// `<run>/acceptance/<set>/` with an entry in `<run>/acceptance/index.json`;
// the entry turns `passed` only when its test passed.

const REPOSITORY_ROOT = resolve(__dirname, '../../..');
const ACCEPTANCE_INDEX_FILE = 'index.json';

const entrySchema = z
  .object({
    set: z.string().min(1),
    capture: z.string().min(1),
    /** `<set>/<capture>-<width>-<scheme>.png`, relative to the acceptance folder. */
    file: z.string().min(1),
    testId: z.string().min(1),
    route: z.string().min(1),
    /** The app role, or the session of a screen outside the app shell. */
    role: z.enum([
      'admin',
      'buero',
      'employee',
      'anonymous',
      'newcomer',
      'subscriber',
      'prestart',
      'further-checkout',
      'support',
    ]),
    view: z.enum(['page', 'tab', 'dialog', 'standalone']),
    width: z.number().int().positive(),
    height: z.number().int().nonnegative(),
    /** Device pixels per CSS pixel of the image. */
    scale: z.number().positive().optional(),
    /** Shot at the page's whole height rather than its viewport. */
    tall: z.boolean().optional(),
    scheme: z.enum(['light', 'dark']),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    capturedAt: z.iso.datetime(),
    status: z.enum(['captured', 'passed', 'failed']),
  })
  .strict();

const acceptanceIndexSchema = z.object({ version: z.literal(1), entries: z.array(entrySchema) }).strict();

type AcceptanceEntry = z.infer<typeof entrySchema>;

/** The identity the run manifest records for the test's outcome. */
function testIdentityOf(testInfo: TestInfo): string {
  return browserTestIdentity({
    repositoryRoot: REPOSITORY_ROOT,
    file: testInfo.file,
    titles: testInfo.titlePath.slice(1),
  });
}

function acceptanceDirectory(): string {
  return resolve(browserRunPaths(REPOSITORY_ROOT, currentRunKey()).directory, 'acceptance');
}

function updateIndex(change: (entries: AcceptanceEntry[]) => AcceptanceEntry[]): void {
  const directory = acceptanceDirectory();
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, ACCEPTANCE_INDEX_FILE);
  withFileLock(`${path}.lock`, () => {
    const current = existsSync(path)
      ? acceptanceIndexSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
      : { version: 1 as const, entries: [] };
    writeJsonAtomically(path, { version: 1, entries: change(current.entries) });
  });
}

/** After the test: its captures count as evidence only when the test passed. */
export function settleAcceptanceEntries(testInfo: TestInfo): void {
  const status = testInfo.status === 'passed' ? 'passed' : 'failed';
  if (!existsSync(resolve(acceptanceDirectory(), ACCEPTANCE_INDEX_FILE))) return;
  updateIndex((entries) =>
    entries.map((entry) => (entry.testId === testIdentityOf(testInfo) ? { ...entry, status } : entry)),
  );
}

/** The report button of the phone header and of the sidebar; at every width one of them shows. */
const PROBLEM_REPORT_BUTTONS = 'button[aria-label="Problem melden"], button[aria-keyshortcuts="F2"]';

/** The screen is ready to be judged: requested page, title, settled, fonts, clock and report buttons, no failed region. */
export async function expectReady(
  page: Page,
  scope: Locator,
  view: CaptureSpec['view']['kind'],
): Promise<void> {
  await expect(page, 'a capture of a sign-in or onboarding screen is missing evidence').not.toHaveURL(
    /\/(login|signup|onboarding)(\/|$)/,
  );
  // An open modal hides the page from the accessibility tree, so the title is read in the DOM.
  await expect
    .poll(() => page.locator('h1').count(), { message: 'the page title is rendered' })
    .toBeGreaterThan(0);
  await expect(scope).toBeVisible();
  // The shell's live reads land after the page body, some without a skeleton (the nav's badge counts).
  // An open dialog waits on Realtime readiness and the markers, never on the page's network idle (shellSettlePlan).
  const framed = view !== 'dialog' && (await scope.locator('iframe').filter({ visible: true }).count()) > 0;
  await settleShell(
    page,
    shellSettlePlan(framed ? 'framed-page' : view, new URL(page.url()).pathname).whenReady,
  );
  // A dialog may belong to a save the page holds open (the planning warning of a
  // move), so a dialog capture settles its layer, as the layout audit does: its
  // own ready state, such as the preview's PDF skeleton replaced by its frame.
  // The page behind it settled before its trigger was pressed.
  await settled(view === 'dialog' ? scope : page);
  await expect(page.locator('[data-slot="section-error"]:visible')).toHaveCount(0);
  for (const launcher of [clockInLauncher(page), runningClockLauncher(page)])
    if (await launcher.count()) await expect(launcher).toBeEnabled();
  // The shell's „Problem melden“ renders only once React owns its events
  // (useHydrated), later than the clock launcher, so the capture waits for it.
  // Visibility is read from CSS, not the accessibility tree, which an open modal hides the shell from.
  await expect
    .poll(() => page.locator(PROBLEM_REPORT_BUTTONS).filter({ visible: true }).count(), {
      message: 'the shell shows its report button',
    })
    .toBeGreaterThan(0);
  await showAppFonts(page);
}

type CaptureIdentity = Pick<AcceptanceEntry, 'role' | 'view'> & {
  id: string;
  /** The one-primary identity (primary-actions.ts); null for a capture that measures no actions. */
  primaryView: string | null;
  mainPrimaryView?: string;
};

/** Writes the image of the screen as it is and its index entry; the caller proved the screen ready. */
export async function writeCapture(
  page: Page,
  testInfo: TestInfo,
  set: string,
  capture: CaptureIdentity,
  route: string,
  requestedWidth: number,
  scheme: 'light' | 'dark',
  /** The audited region; null for a geometry capture, whose page the acceptance rounds audit. */
  scope: Locator | null,
  /**
   * Only the width's last scheme presses the controls: light and dark paint the same registry press
   * recipes, which the component contracts press in both schemes (tests/ui-contracts/presentation.spec.ts).
   */
  lastScheme: boolean,
  /** Shoot the page at its whole height, as the mockup's phone renders show it. A dialog keeps its viewport. */
  options: { tall?: boolean } = {},
): Promise<void> {
  if (capture.view === 'dialog' && !scope)
    throw new Error('A dialog interaction audit requires its open layer');
  // The image names the width it was rendered at, which an opener's own viewport may override.
  const viewport = page.viewportSize();
  const renderedWidth = viewport?.width ?? requestedWidth;
  const file = `${set}/${capture.id}-${renderedWidth}-${scheme}.png`;
  const path = resolve(acceptanceDirectory(), file);
  mkdirSync(resolve(path, '..'), { recursive: true });
  const mainTab = capture.mainPrimaryView?.match(/:tab:([^:]+):/)?.[1];
  if (capture.view === 'dialog' && mainTab) {
    const active = await page
      .locator('main [data-slot="tabs-trigger"][data-state="active"]')
      .filter({ visible: true })
      .evaluateAll((tabs) =>
        tabs
          .filter((tab) => !tab.closest('[role="dialog"], [role="alertdialog"]'))
          .map((tab) => tab.getAttribute('data-value')),
      );
    expect(active, 'the declared underlying tab remains active behind the dialog').toContain(mainTab);
  }
  if (capture.primaryView !== null)
    await expectPrimaryActions(
      page,
      `${capture.role}:${capture.primaryView}:${renderedWidth}:${scheme}`,
      testInfo,
      {
        soft: true,
        ...(capture.mainPrimaryView
          ? { mainIdentity: `${capture.role}:${capture.mainPrimaryView}:${renderedWidth}:${scheme}` }
          : {}),
      },
    );
  const shoot = (): Promise<Buffer> =>
    page.screenshot({ path, animations: 'disabled', caret: 'hide', scale: 'device' });
  const tall = options.tall === true && capture.view === 'page' && viewport !== null;
  const image = tall ? await atWholeHeight(page, viewport, shoot) : await shoot();
  const scale = await page.evaluate(() => devicePixelRatio);
  updateIndex((entries) => [
    ...entries.filter((entry) => entry.file !== file),
    {
      set,
      capture: capture.id,
      file,
      testId: testIdentityOf(testInfo),
      route,
      role: capture.role,
      view: capture.view,
      width: renderedWidth,
      height: viewport?.height ?? 0,
      scale,
      tall,
      scheme,
      sha256: createHash('sha256').update(image).digest('hex'),
      capturedAt: new Date().toISOString(),
      status: 'captured',
    },
  ]);
  await testInfo.attach(file, { body: image, contentType: 'image/png' });
  // Probing a held loading frame would press its controls and move the frame the round measures next.
  if (!scope || !lastScheme) return;
  await expectInteractionFeedback(
    page,
    { role: capture.role, id: capture.id, width: renderedWidth, scheme },
    capture.view === 'dialog' ? scope : undefined,
  );
}

/** The mark a whole-height capture keeps on each scroll body in main while it measures them. */
const SCROLL_BODY = 'data-capture-scroll-body';
/** How far the probe grows the viewport to find the scroll bodies that grow with it. */
const PROBE_PX = 8;

/** Runs in the page: each scroll body in main that hides content or was marked before, by its mark. */
function scrollBodies(attribute: string): Record<string, { hidden: number; height: number }> {
  const main = document.querySelector('main');
  const bodies: Record<string, { hidden: number; height: number }> = {};
  for (const element of main ? [main, ...main.querySelectorAll('*')] : []) {
    const overflow = getComputedStyle(element).overflowY;
    const hidden = element.scrollHeight - element.clientHeight;
    if ((overflow !== 'auto' && overflow !== 'scroll') || (hidden <= 0 && !element.hasAttribute(attribute)))
      continue;
    if (!element.hasAttribute(attribute))
      element.setAttribute(attribute, String(document.querySelectorAll(`[${attribute}]`).length));
    bodies[element.getAttribute(attribute) ?? ''] = { hidden, height: element.clientHeight };
  }
  return bodies;
}

function unmarkScrollBodies(attribute: string): void {
  for (const element of document.querySelectorAll(`[${attribute}]`)) element.removeAttribute(attribute);
}

/**
 * Shoots the page grown to its whole height, so nothing scrolls that grows with the room it gets, then gives
 * it back its viewport. A probe first finds those bodies; one with a fixed or capped height keeps its scroll,
 * as the mockup draws it, and adds no blank room. A body such as a virtual list can show more once taller,
 * so the page grows until nothing growing is hidden or for at most four steps.
 */
async function atWholeHeight(
  page: Page,
  viewport: { width: number; height: number },
  shoot: () => Promise<Buffer>,
): Promise<Buffer> {
  const resize = async (height: number): Promise<void> => {
    await page.setViewportSize({ width: viewport.width, height });
    await settled(page);
  };
  try {
    const before = await page.evaluate(scrollBodies, SCROLL_BODY);
    if (!Object.keys(before).length) return await shoot();
    await resize(viewport.height + PROBE_PX);
    const probed = await page.evaluate(scrollBodies, SCROLL_BODY);
    const growing = Object.keys(before).filter((id) => (probed[id]?.height ?? 0) > (before[id]?.height ?? 0));
    let height = viewport.height;
    await resize(height);
    for (let step = 0; step < 4; step += 1) {
      const bodies = await page.evaluate(scrollBodies, SCROLL_BODY);
      const hidden = Math.max(0, ...growing.map((id) => bodies[id]?.hidden ?? 0));
      if (hidden <= 0) break;
      height += hidden;
      await resize(height);
    }
    return await shoot();
  } finally {
    await page.evaluate(unmarkScrollBodies, SCROLL_BODY);
    await resize(viewport.height);
  }
}

/**
 * The same below-fold target applies to ready, loading and failed captures. A
 * loading or failed state may hold the region that names the target, so a state
 * capture scrolls to it only while it is on screen and keeps the page as it is
 * otherwise; a ready capture always needs it. A state capture checks and
 * scrolls in one call that never waits: the page it navigates from can still
 * show the target text when the check runs and be gone a moment later, and a
 * waiting scroll then waits for text the held state never shows.
 */
async function revealCapture(
  scope: Locator,
  text: string | undefined,
  whenShown: 'always' | 'if-shown' = 'always',
): Promise<void> {
  if (!text) return;
  const targets = scope.getByText(text, { exact: true });
  if (whenShown === 'if-shown') {
    await targets.evaluateAll((elements) => elements[0]?.scrollIntoView({ block: 'center' }));
    return;
  }
  await targets.first().evaluate((element) => element.scrollIntoView({ block: 'center' }));
}

/**
 * Captures a spec in its declared loading or error state at each width and
 * scheme: each width reaches the state anew through the test's route
 * interception (acceptance-states.ts), and the image is written only while
 * exactly that state is on screen.
 */
async function captureState(
  input: { page: Page; world: TestWorld; businessDate: string; testInfo: TestInfo },
  set: string,
  capture: CaptureSpec & { state: CaptureState },
  view: OpenedView,
  route: string,
  act: CaptureSources['act'],
): Promise<void> {
  const { page, world, businessDate, testInfo } = input;
  const plan = stateCapturePlan(
    capture.state,
    capture.view.kind === 'dialog' && capture.view.overFailedPage
      ? 'dialog-over-failed-page'
      : capture.view.kind === 'page' && capture.view.serverError
        ? 'server-error-page'
        : capture.view.kind === 'page' && capture.view.clientLoading
          ? 'client-loading-page'
          : capture.view.kind,
  );
  const context = { page, role: capture.role, world, businessDate, route };
  const identity = {
    id: capture.id,
    role: capture.role,
    view: capture.view.kind,
    primaryView: primaryView(capture),
    mainPrimaryView: primaryView(capture, 'main', view.kind === 'dialog' ? view.opener.mainView : undefined),
  };
  try {
    for (const width of capture.widths)
      await withState(context, view, plan, width, async (prove, scope) => {
        if (act) await act(scope, world);
        if (capture.reveal) {
          await prove();
          await revealCapture(scope, capture.reveal, 'if-shown');
        }
        for (const scheme of capture.schemes) {
          await switchScheme(page, scheme);
          await prove();
          const last = scheme === capture.schemes.at(-1);
          await writeCapture(page, testInfo, set, identity, route, width, scheme, scope, last);
        }
      });
  } finally {
    await switchScheme(page, 'light');
  }
}

/** What the capturing group supplies: a spec passes only what its own captures open. */
export type CaptureSources = {
  /** The openers of the group's dialogs, from its modules under dialog-openers/. */
  openers: Partial<Record<DialogOpenerId, DialogOpener>>;
  /** Opens a record the set seeds instead of the route's layout record (acceptance-sets/). */
  destination?: ((world: TestWorld) => Promise<SurfaceDestination>) | undefined;
  /** Drives the opened view into the state the capture shows, such as a search query or a refused submit (acceptance-sets/). */
  act?: ((scope: Locator, world: TestWorld) => Promise<void>) | undefined;
};

function openedView(capture: CaptureSpec, openers: CaptureSources['openers']): OpenedView {
  if (capture.view.kind !== 'dialog') return capture.view;
  const opener = openers[capture.view.opener];
  if (!opener)
    throw new Error(
      `The spec of ${capture.id} supplies no opener for ${capture.view.opener}. A dialog capture runs in the group of its opener module (acceptance-rounds.ts).`,
    );
  return { kind: 'dialog', opener };
}

/**
 * Captures one spec of a set at each of its widths and schemes: the page, one
 * of its tabs, or one of its dialogs opened the way the layout audit opens it.
 */
export async function captureAcceptance(
  input: { page: Page; world: TestWorld; businessDate: string; testInfo: TestInfo },
  set: string,
  capture: CaptureSpec,
  sources: CaptureSources,
): Promise<void> {
  const { page, world, businessDate, testInfo } = input;
  if (!capture.state && capture.view.kind === 'dialog' && capture.view.overFailedPage)
    throw new Error(`${capture.id} opens over a failed page, so it is captured in its error state.`);
  const view = openedView(capture, sources.openers);
  await page.setViewportSize(DESKTOP);
  const destination = sources.destination
    ? await sources.destination(world)
    : await surfaceDestination(capture.route, page, world, businessDate);
  if (capture.state) {
    await captureState(
      input,
      set,
      { ...capture, state: capture.state },
      view,
      destination.route,
      sources.act,
    );
    return;
  }
  const context = { page, role: capture.role, world, businessDate, route: destination.route };
  // Later captures in the same world expect a stopped clock, so a failed
  // capture still clocks out once the clock-in went through.
  let clockedIn = false;
  try {
    if (capture.clockedIn) {
      await prepareLayoutDetails(world);
      await clockInOnJob(page, layoutNames(world).job);
      clockedIn = true;
    }
    await openSurface(page, destination);
    let tabOpened = false;
    for (const width of capture.widths) {
      let scope: Locator = page.locator('[data-page-body]').first();
      if (view.kind === 'dialog') {
        // Each width opens the dialog anew, the way a user at that width opens it.
        // The shell settles before the trigger is pressed, while the page holds no frame of the dialog.
        ({ layer: scope } = await openLayerAt(context, view.opener, width, {
          fresh: true,
          beforeOpen: () => settleShell(page, shellSettlePlan(view.kind).beforeOpen),
        }));
      } else {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT[width] ?? 800 });
        if (view.kind === 'tab' && !tabOpened) {
          const main = page.getByRole('main');
          const tab = inPageTab(main, view.value);
          // A narrow-only pane switch opens at the first width that shows it; the wider ones show both panes.
          const narrowOnly = (await narrowOnlyTab(main, view.value).count()) > 0;
          if (!narrowOnly || width < NARROW_ONLY_HIDDEN_FROM) {
            await tab.click();
            await expect(tab).toHaveAttribute('data-state', 'active');
            tabOpened = true;
          }
        }
      }
      if (sources.act) await sources.act(scope, world);
      await revealCapture(scope, capture.reveal);
      const identity = {
        id: capture.id,
        role: capture.role,
        view: view.kind,
        primaryView: primaryView(capture),
        mainPrimaryView: primaryView(
          capture,
          'main',
          view.kind === 'dialog' ? view.opener.mainView : undefined,
        ),
      };
      for (const scheme of capture.schemes) {
        await switchScheme(page, scheme);
        await expectReady(page, scope, view.kind);
        // A clocked-in capture shows the running clock, or it proves nothing about it.
        if (clockedIn) await expect(runningClockLauncher(page)).toBeVisible();
        const last = scheme === capture.schemes.at(-1);
        await writeCapture(page, testInfo, set, identity, destination.route, width, scheme, scope, last);
      }
      if (view.kind === 'dialog') await switchScheme(page, 'light');
    }
  } finally {
    await switchScheme(page, 'light');
    if (clockedIn) await clockOut(page);
  }
}
