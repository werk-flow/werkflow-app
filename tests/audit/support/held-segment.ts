import { expect, type Page, type Route } from '@playwright/test';
import { startSkeletonGeometry, stopSkeletonGeometry } from '../../../lib/testing/skeleton-geometry/recorder';
import { classifyRouteRequest, type RouteRequestKind } from '../../../lib/testing/route-render-count';
import { settled } from '../../golden/support/steps/interaction';
import { observed, watchInFlight } from './acceptance-in-flight';
import { ALL_REQUESTS } from './acceptance-interception';
import { navigationStart } from './acceptance-state-plan';
import { appRouter } from './acceptance-states';
import { nextFrames } from './layout-measure';
import { openSurface } from './surface-routes';

/** The prefetch of a route's tree: it names the route's segments and carries none of them. */
const TREE_PREFETCH = '/_tree';

function kindOf(route: Route): RouteRequestKind {
  const { method, headers } = observed(route.request());
  return classifyRouteRequest({ method, requestHeaders: headers });
}

/**
 * Checks that no frame paints a placeholder while a navigation to `child` waits for the child's own
 * segment and the router already holds the segments of `parent`, a route above it. A link to the
 * parent on any page brings that state about by chance; here the parent is prefetched first and
 * every answer for the child is held. A loading boundary of the parent that covers the child paints
 * the parent's skeleton in this moment.
 */
export async function expectNoParentSkeleton(
  page: Page,
  { parent, child }: { parent: string; child: string },
): Promise<void> {
  const held: Route[] = [];
  let holding = true;
  const hold = (route: Route): Promise<void> => {
    const request = route.request();
    const answersChild = ['prefetch', 'route-refresh'].includes(kindOf(route));
    if (
      !holding ||
      !answersChild ||
      decodeURIComponent(new URL(request.url()).pathname) !== child ||
      request.headers()['next-router-segment-prefetch'] === TREE_PREFETCH
    )
      return route.fallback();
    held.push(route);
    return Promise.resolve();
  };
  const heldKinds = (): RouteRequestKind[] => held.map(kindOf);
  const inFlight = watchInFlight(page);
  await page.route(ALL_REQUESTS, hold);
  try {
    await openSurface(page, { route: navigationStart(child) });
    await settled(page);
    const { origin } = new URL(page.url());
    await appRouter(page, 'prefetch', parent);
    await expect
      .poll(() => inFlight.targetPrefetched({ origin, path: parent }) && inFlight.routeLoads(origin) === 0, {
        message: 'the segments of the parent route are loaded',
      })
      .toBe(true);
    await appRouter(page, 'prefetch', child);
    await expect.poll(heldKinds, { message: "the child's own segment is held" }).toContain('prefetch');
    await startSkeletonGeometry(page);
    await appRouter(page, 'push', child);
    await expect
      .poll(heldKinds, { message: 'the navigation to the child is held' })
      .toContain('route-refresh');
    await nextFrames(page);
    const frames = await stopSkeletonGeometry(page);
    expect(frames.length, 'the recorder read frames').toBeGreaterThan(0);
    expect(
      Math.max(...frames.map((frame) => Object.values(frame.skeletons).flat().length)),
      `the placeholders of ${parent} before ${child}`,
    ).toBe(0);
  } finally {
    holding = false;
    inFlight.stop();
    await Promise.all(held.splice(0).map((route) => route.continue()));
    await page.unroute(ALL_REQUESTS, hold);
  }
}
