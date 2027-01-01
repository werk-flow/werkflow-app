import type { Page, Route } from '@playwright/test';

const everyRequest = (): boolean => true;
const passThrough = (route: Route): Promise<void> => route.fallback();
const keptIntercepting = new WeakSet<Page>();

/**
 * Ends a route of a page, in place of `page.unroute`.
 *
 * Interception must stay on: Chromium loses a request that starts while it turns off, which
 * Playwright does when a page's last route goes. The request never reaches the server and never
 * fails, and a page that loses a code file this way keeps its skeleton until a reload. So the first
 * removal leaves one route in place that passes every request on, until the page closes. The
 * browser's HTTP cache stays off with it.
 *
 * A request the handler still holds stays held, because Playwright continues it only when
 * interception turns off. Answer it first, unless a new document cancels it.
 */
export async function removeRoute(
  page: Page,
  url: string,
  handler?: (route: Route) => Promise<void>,
): Promise<void> {
  // Both calls change the page's routes at once, so the old handler sees no later request.
  const kept = keptIntercepting.has(page) ? null : page.route(everyRequest, passThrough);
  keptIntercepting.add(page);
  await Promise.all([kept, page.unroute(url, handler)]);
}

/** Keep interception on after the last match and let earlier routes answer later requests. */
export async function routeFirst(
  page: Page,
  count: number,
  url: string,
  handler: (route: Route) => void | Promise<void>,
): Promise<void> {
  let used = 0;
  await page.route(url, (route) => {
    if (used >= count) return route.fallback();
    used += 1;
    return handler(route);
  });
}

/**
 * Bounds a route-interception gate without waiting on Playwright's request
 * event, which may remain pending until the intercepted route is continued.
 */
export async function waitForRouteIntercept(intercepted: Promise<void>): Promise<void> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      intercepted,
      new Promise<void>((_resolve, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error('Route handler did not observe the request.'));
        }, 15_000);
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}
