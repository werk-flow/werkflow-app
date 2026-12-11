import { expect, type Frame, type Locator, type Page, type Request, type Route } from '@playwright/test';
import { settled } from '../../golden/support/steps/interaction';
import { inPageTab, SHARED_COPY } from '../../golden/support/steps/shared';
import {
  FAILED_REGION_SELECTOR,
  SKELETON_SELECTOR,
  interceptsRequest,
  isForeignPrefetch,
  isRouteLoad,
  isTargetPrefetch,
  navigationStart,
  stateCapturePlan,
  type ObservedRequest,
  type StandaloneTarget,
  type StatePlan,
} from './acceptance-state-plan';
import type { DialogOpener } from './dialog-opener';
import { openLayerAt } from './open-layer';
import { VIEWPORT_HEIGHT } from './open-layer-plan';
import type { SurfaceContext } from './surface-fixtures';
import { settleLiveShell } from './performance-steps';
import { openSurface } from './surface-routes';
import { startSkeletonGeometry } from './skeleton-geometry-recorder';
import { nextFrames } from './layout-measure';
import { narrowOnlyTab, NARROW_ONLY_HIDDEN_FROM } from './narrow-only-tab';

// The browser half of the state captures (acceptance-state-plan.ts owns the
// plan): it reaches the planned state through the test's route interception
// and proves that exactly that state is on screen before an image is written.

/** A capture's view with the opener of its dialog, which the capturing group supplies. */
export type OpenedView =
  | { kind: 'page' }
  | { kind: 'tab'; value: string }
  | { kind: 'dialog'; opener: DialogOpener };

type Interception = {
  /** Starts intercepting; until then every request passes. */
  arm: () => Promise<void>;
  /** The held navigations of the target: a loading capture's proof that its skeleton is the route's. */
  heldNavigations: () => number;
  /** Ends intercepting; a held request stays unanswered until the next document load cancels it. */
  release: () => Promise<void>;
  resume: () => Promise<void>;
};

const ALL_REQUESTS = '**/*';

function observed(request: Request): ObservedRequest {
  return { method: request.method(), url: request.url(), headers: request.headers() };
}

async function interceptFor(
  page: Page,
  plan: StatePlan,
  path: string,
  navigation: 'target' | 'any' = 'target',
): Promise<Interception> {
  // The app's origin, read when the capture arms on a loaded page: before a dialog's fresh load the page may be blank.
  let origin: string | null = null;
  let heldNavigations = 0;
  const held: Route[] = [];
  const handler = async (route: Route): Promise<void> => {
    const targetPath =
      navigation === 'any' ? decodeURIComponent(new URL(route.request().url()).pathname) : path;
    const kind = origin
      ? interceptsRequest(plan, observed(route.request()), { origin, path: targetPath })
      : null;
    if (kind === null) return route.fallback();
    if (plan.response === 'abort') return route.abort('failed');
    // Held: no answer while the capture runs.
    if (kind === 'navigation') heldNavigations += 1;
    held.push(route);
  };
  await page.route(ALL_REQUESTS, handler);
  return {
    arm: () => {
      origin = new URL(page.url()).origin;
      if (origin === 'null') throw new Error('A state capture arms only on a loaded page of the app.');
      return Promise.resolve();
    },
    heldNavigations: () => heldNavigations,
    release: () => page.unroute(ALL_REQUESTS, handler),
    resume: async () => {
      origin = null;
      await Promise.all(held.splice(0).map((route) => route.fallback()));
      await page.unroute(ALL_REQUESTS, handler);
    },
  };
}

/**
 * Refuses every route prefetch of a path other than the target's until the
 * returned function ends it, so the router learns the target's route only
 * from the target's own prefetch (`isForeignPrefetch`). Registered before the
 * start document opens, it also refuses its links' prefetches at hydration.
 */
async function refuseForeignPrefetches(page: Page, targetPath: string): Promise<() => Promise<void>> {
  const handler = (route: Route): Promise<void> =>
    isForeignPrefetch(observed(route.request()), targetPath)
      ? route.abort('blockedbyclient')
      : route.fallback();
  await page.route(ALL_REQUESTS, handler);
  return () => page.unroute(ALL_REQUESTS, handler);
}

/** Calls `window.next.router[method](url)`, the app router that Next.js exposes on the page. */
async function appRouter(page: Page, method: 'prefetch' | 'push', url: string): Promise<void> {
  await page.evaluate(
    ({ name, target }) => {
      const next: unknown = Reflect.get(window, 'next');
      const router: unknown = typeof next === 'object' && next !== null ? Reflect.get(next, 'router') : null;
      const call: unknown = typeof router === 'object' && router !== null ? Reflect.get(router, name) : null;
      if (typeof call !== 'function')
        throw new Error('The page exposes no Next.js app router (window.next.router).');
      Reflect.apply(call, router, [target]);
    },
    { name: method, target: url },
  );
}

/** The requests of a page in flight, watched from before its document opens. */
type InFlight = {
  /** The app's route prefetches and script chunks still in flight, those started before any helper ran included. */
  routeLoads: (origin: string) => number;
  /** Whether the current document sent a prefetch of the target, a link's before any helper ran included. */
  targetPrefetched: (target: { origin: string; path: string }) => boolean;
  stop: () => void;
};

/**
 * Watches every request of the page until `stop`. Started before the page
 * opens, it also sees a prefetch or chunk that a link or an earlier step
 * started before a held navigation began to listen. A new document ends the
 * requests of the one it replaces, which may report no end of their own.
 */
function watchInFlight(page: Page): InFlight {
  const pending = new Set<Request>();
  let sent: Request[] = [];
  let documentRequested = false;
  const started = (request: Request): void => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentRequested = true;
    else {
      pending.add(request);
      sent.push(request);
    }
  };
  const ended = (request: Request): void => {
    pending.delete(request);
  };
  const committed = (frame: Frame): void => {
    if (frame !== page.mainFrame() || !documentRequested) return;
    documentRequested = false;
    pending.clear();
    sent = [];
  };
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  page.on('framenavigated', committed);
  return {
    routeLoads: (origin) => [...pending].filter((request) => isRouteLoad(observed(request), origin)).length,
    targetPrefetched: (target) => sent.some((request) => isTargetPrefetch(observed(request), target)),
    stop: () => {
      page.off('request', started);
      page.off('requestfinished', ended);
      page.off('requestfailed', ended);
      page.off('framenavigated', committed);
    },
  };
}

/**
 * Navigates on the client to the target while its server render is held, so
 * the route's `loading.tsx` stays on screen. The prefetch passes first: it
 * brings the loading boundary that the navigation shows at once, and the
 * push waits for the chunks that boundary imports.
 */
async function navigateHeld(
  page: Page,
  path: string,
  interception: Interception,
  inFlight: InFlight,
): Promise<void> {
  const target = { origin: new URL(page.url()).origin, path };
  // A prefetch in flight, one a link started before this call included, can
  // own a segment the target shares, so the target's prefetch starts only
  // once no prefetch or chunk is loading.
  await expect
    .poll(() => inFlight.routeLoads(target.origin), {
      message: 'no prefetch or chunk of the app is in flight before the target route is prefetched',
    })
    .toBe(0);
  // router.prefetch returns before the browser starts the request, and sends
  // none when a link already prefetched the target (no prefetch of another
  // path reaches the router, see refuseForeignPrefetches): wait until this
  // document sent the target's prefetch, and no prefetch or chunk of the app is in
  // flight again: the target's prefetch, the chunks its loading boundary
  // imports, and any other a link started meanwhile.
  await appRouter(page, 'prefetch', path);
  await expect
    .poll(() => inFlight.targetPrefetched(target) && inFlight.routeLoads(target.origin) === 0, {
      message: 'the prefetch of the target route, its chunks and every other prefetch finished',
    })
    .toBe(true);
  await interception.arm();
  await appRouter(page, 'push', path);
}

/**
 * Reaches the planned state at one width and returns the scope that shows it
 * with the interception that holds it. The caller releases the interception.
 */
async function reachState(
  context: SurfaceContext,
  view: OpenedView,
  plan: StatePlan,
  width: number,
  beforeGesture?: () => Promise<void>,
): Promise<{ scope: Locator; interception: Interception }> {
  const { page, route } = context;
  const main = page.getByRole('main');
  if (view.kind === 'dialog') {
    const interception = await interceptFor(page, plan, route);
    const { layer } = await openLayerAt(context, view.opener, width, {
      fresh: true,
      beforeOpen: interception.arm,
      settleLayer: plan.shows !== 'skeleton',
    });
    return { scope: layer, interception };
  }
  await page.setViewportSize({ width, height: VIEWPORT_HEIGHT[width] ?? 800 });
  // A fresh document of the app first: the interception knows the origin, and a loading capture has its start.
  // Its requests are watched from before it opens, so a held navigation sees every prefetch in flight.
  const inFlight = watchInFlight(page);
  const navigates = plan.reach === 'client-navigation';
  const allowForeignPrefetches = navigates ? await refuseForeignPrefetches(page, route) : null;
  let interception: Interception;
  try {
    await openSurface(page, { route: plan.reach === 'gesture' ? route : navigationStart(route) });
    // The Realtime join's catch-up refresh lands before the capture arms: held, it would queue the
    // held navigation behind it in the router, and the target's skeleton would never show.
    await settleLiveShell(page);
    const heldPlan: StatePlan = beforeGesture ? { ...plan, intercepts: ['reads', 'navigation'] } : plan;
    interception = await interceptFor(page, heldPlan, route, beforeGesture ? 'any' : 'target');
    await beforeGesture?.();
    if (navigates) await navigateHeld(page, route, interception, inFlight);
    else await interception.arm();
  } finally {
    inFlight.stop();
    await allowForeignPrefetches?.();
  }
  if (plan.reach === 'page-load') await page.goto(route);
  if (view.kind === 'tab') {
    const tab = inPageTab(main, view.value);
    const hiddenPaneSwitch =
      beforeGesture &&
      width >= NARROW_ONLY_HIDDEN_FROM &&
      (await narrowOnlyTab(main, view.value).count()) > 0;
    if (!hiddenPaneSwitch) {
      await tab.click();
      if (beforeGesture) await nextFrames(page);
      else await expect(tab).toHaveAttribute('data-state', 'active');
    }
  }
  return { scope: main, interception };
}

/**
 * Exactly the planned state is on screen: a held read or navigation shows its
 * skeleton and no failure; a failed read shows its failure with the retry and
 * nothing still loads. A screen whose regions all render on the server shows
 * no failure here, and the capture fails by name.
 */
async function expectState(
  page: Page,
  scope: Locator,
  plan: StatePlan,
  interception: Interception,
): Promise<void> {
  await expect(page, 'a capture of a sign-in or onboarding screen is missing evidence').not.toHaveURL(
    /\/(login|signup|onboarding)(\/|$)/,
  );
  if (plan.shows === 'skeleton') {
    const failed = scope.locator(FAILED_REGION_SELECTOR);
    await expect(
      scope.locator(SKELETON_SELECTOR).first(),
      'the held request shows its skeleton',
    ).toBeVisible();
    await expect(failed).toHaveCount(0);
    if (plan.reach === 'client-navigation')
      expect(interception.heldNavigations(), 'the skeleton belongs to the held navigation').toBeGreaterThan(
        0,
      );
  } else {
    // A dialog over a failed page shows the page's failure behind it, which
    // the open modal hides from the accessibility tree.
    const behind = plan.shows === 'failed-region-behind';
    const failed = (behind ? page.locator('[data-page-body]').filter({ visible: true }) : scope)
      .locator(FAILED_REGION_SELECTOR)
      .first();
    await expect(
      failed,
      behind
        ? 'the page behind the dialog shows its failure'
        : 'a failed client read shows its failure; a region the server renders cannot fail from the browser',
    ).toBeVisible();
    await expect(
      failed.getByRole('button', { name: SHARED_COPY.action.retry, exact: true, includeHidden: behind }),
    ).toBeVisible();
    await settled(scope);
  }
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/**
 * Reaches the planned state at one width and runs `capture` while it holds;
 * `prove` asserts that exactly that state is on screen, before each image.
 * The interception ends afterwards, a failed capture included.
 */
export async function withState(
  context: SurfaceContext,
  view: OpenedView,
  plan: StatePlan,
  width: number,
  capture: (prove: () => Promise<void>, scope: Locator) => Promise<void>,
): Promise<void> {
  const { scope, interception } = await reachState(context, view, plan, width);
  try {
    await capture(() => expectState(context.page, scope, plan, interception), scope);
  } finally {
    await interception.release();
  }
}

/**
 * Runs `capture` while a screen outside the app shell shows the `loading.tsx`
 * of `to`: the page opens `from`, another route of the same area, and
 * navigates on the client while the target's server render gets no answer.
 * The hold ends afterwards, a failed capture included.
 */
export async function withStandaloneLoading(
  page: Page,
  route: { from: string; to: StandaloneTarget },
  capture: () => Promise<void>,
): Promise<void> {
  const inFlight = watchInFlight(page);
  let interception: Interception;
  try {
    await page.goto(route.from);
    await settled(page);
    interception = await interceptFor(page, stateCapturePlan('loading', 'page'), route.to.path);
  } catch (error) {
    inFlight.stop();
    throw error;
  }
  try {
    // A page of the area links to its other pages, so the target's loading
    // boundary may be prefetched already and a second prefetch sends nothing:
    // ask for it, then wait until the network is quiet and no prefetch or
    // chunk of the app is in flight instead of for a request.
    await appRouter(page, 'prefetch', route.to.address);
    await page.waitForLoadState('networkidle');
    const origin = new URL(page.url()).origin;
    await expect
      .poll(() => inFlight.routeLoads(origin), { message: 'no prefetch or chunk of the app is in flight' })
      .toBe(0);
    await interception.arm();
    await appRouter(page, 'push', route.to.address);
    await expect(
      page.locator(SKELETON_SELECTOR).filter({ visible: true }).first(),
      'the held navigation shows its skeleton',
    ).toBeVisible();
    expect(interception.heldNavigations(), 'the skeleton belongs to the held navigation').toBeGreaterThan(0);
    await capture();
  } finally {
    inFlight.stop();
    await interception.release();
  }
}

/** Holds the loading state, then resumes the same navigation through all client fallbacks to usable. */
export async function loadingGeometryJourney(
  context: SurfaceContext,
  view: Exclude<OpenedView, { kind: 'dialog' }>,
  width: number,
  capture: (phase: 'loading' | 'ready') => Promise<void>,
): Promise<void> {
  const plan = stateCapturePlan('loading', view.kind);
  const { scope, interception } = await reachState(context, view, plan, width, () =>
    startSkeletonGeometry(context.page),
  );
  try {
    if (view.kind === 'page') await expectState(context.page, scope, plan, interception);
    // Synchronous tabs have no placeholder. A held tab read has already
    // committed its busy state when its active trigger is observed.
    await capture('loading');
    await interception.resume();
    await settled(context.page);
    if (view.kind === 'tab') {
      const main = context.page.getByRole('main');
      const hiddenPaneSwitch =
        width >= NARROW_ONLY_HIDDEN_FROM && (await narrowOnlyTab(main, view.value).count()) > 0;
      if (!hiddenPaneSwitch)
        await expect(inPageTab(main, view.value)).toHaveAttribute('data-state', 'active');
    }
    await capture('ready');
  } finally {
    await interception.release();
  }
}
