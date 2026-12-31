import type { Frame, Page, Request, Response } from '@playwright/test';
import { isRouteLoad, isTargetPrefetch, type ObservedRequest } from './acceptance-state-plan';

export function observed(request: Request): ObservedRequest {
  return { method: request.method(), url: request.url(), headers: request.headers() };
}

/** The requests of a page in flight, watched from before its document opens. */
export type InFlight = {
  /** The app's route prefetches and script chunks still in flight, those started before any helper ran included. */
  routeLoads: (origin: string) => number;
  /** Whether the current document sent the prefetch of the target's segment, a link's before any helper ran included. */
  targetPrefetched: (target: { origin: string; path: string }) => boolean;
  unheld: (held: ReadonlySet<Request>) => number;
  stop: () => void;
};

function withoutHash(url: string): string {
  return url.split('#', 1)[0] ?? url;
}

/**
 * Watches every request of the page until `stop`. Started before the page
 * opens, it also sees a prefetch or chunk that a link or an earlier step
 * started before a held navigation began to listen. A new document ends the
 * requests of the one it replaces, which may report no end of their own. The
 * replaced page can still change its address while that document is on its way,
 * even to the same one, so only a navigation to the document's address after
 * its answer counts as its arrival.
 */
export function watchInFlight(page: Page): InFlight {
  const pending = new Set<Request>();
  let sent: Request[] = [];
  let documentRequest: Request | null = null;
  let documentAnswered = false;
  const started = (request: Request): void => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      documentRequest = request;
      documentAnswered = false;
    } else {
      pending.add(request);
      sent.push(request);
    }
  };
  const answered = (response: Response): void => {
    if (response.request() === documentRequest) documentAnswered = true;
  };
  const ended = (request: Request): void => {
    pending.delete(request);
  };
  const failed = (request: Request): void => {
    ended(request);
    if (request === documentRequest) documentRequest = null;
  };
  const committed = (frame: Frame): void => {
    if (frame !== page.mainFrame() || !documentRequest || !documentAnswered) return;
    if (withoutHash(frame.url()) !== withoutHash(documentRequest.url())) return;
    documentRequest = null;
    pending.clear();
    sent = [];
  };
  page.on('request', started);
  page.on('response', answered);
  page.on('requestfinished', ended);
  page.on('requestfailed', failed);
  page.on('framenavigated', committed);
  return {
    routeLoads: (origin) => [...pending].filter((request) => isRouteLoad(observed(request), origin)).length,
    targetPrefetched: (target) => sent.some((request) => isTargetPrefetch(observed(request), target)),
    unheld: (held) =>
      [...pending].filter((request) => request.frame() === page.mainFrame() && !held.has(request)).length,
    stop: () => {
      page.off('request', started);
      page.off('response', answered);
      page.off('requestfinished', ended);
      page.off('requestfailed', failed);
      page.off('framenavigated', committed);
    },
  };
}
