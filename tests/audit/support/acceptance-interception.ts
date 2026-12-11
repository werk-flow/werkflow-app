import type { Page, Request, Route } from '@playwright/test';
import { interceptsRequest, type StatePlan, type ObservedRequest } from './acceptance-state-plan';

export type Interception = {
  /** Starts intercepting; until then every request passes. */
  arm: () => Promise<void>;
  /** The held navigations of the target: a loading capture's proof that its skeleton is the route's. */
  heldNavigations: () => number;
  /** Ends intercepting; a held request stays unanswered until the next document load cancels it. */
  release: () => Promise<void>;
  resume: () => Promise<void>;
};

export const ALL_REQUESTS = '**/*';

export function observed(request: Request): ObservedRequest {
  return { method: request.method(), url: request.url(), headers: request.headers() };
}

export async function interceptFor(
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
      await Promise.all(held.splice(0).map((route) => route.continue()));
      await page.unroute(ALL_REQUESTS, handler);
    },
  };
}
