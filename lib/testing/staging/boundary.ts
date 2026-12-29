// Check each request and redirect before sending it (.claude/skills/staging-journey/SKILL.md,
// Tier 1). Only the staging app receives the Vercel bypass.

import { isUuid } from '../../validation/uuid';

/** Staging: the branch alias of `main` (docs/technical/environments.md, "Vercel"). */
export const STAGING_ORIGIN = 'https://werkflow-app-git-main-werkflows-projects.vercel.app';

/** A sandbox Checkout session's page; a live session's id starts with `cs_live_`. */
const SANDBOX_CHECKOUT = /^https:\/\/checkout\.stripe\.com\/(?:[a-z]+\/)*cs_test_[A-Za-z0-9]+/;

/**
 * A signed R2 download of a WerkFlow invoice original, which the billing page opens as its PDF button's
 * page (lib/storage/r2.ts, `createWerkflowBillingDownloadUrl`): staging's EU bucket `werkflow-documents-dev`
 * (docs/technical/environments.md), never PROD's, the original's key
 * `werkflow-billing/invoices/<Stripe invoice>/<sha256>.pdf` (lib/werkflow-billing/issue-invoice.ts) and
 * a SigV4 signature only staging's server can make. The R2 account id is server configuration the kit
 * cannot know; bucket names are unique within it.
 */
const SIGNED_BILLING_DOWNLOAD =
  /^https:\/\/[0-9a-f]{32}\.eu\.r2\.cloudflarestorage\.com\/werkflow-documents-dev\/werkflow-billing\/invoices\/in_[A-Za-z0-9]+\/[0-9a-f]{64}\.pdf\?(?:[^#&]+&)*X-Amz-Signature=[0-9a-f]{64}(?:&[^#]*)?$/;

// photoKeys (lib/photo-cases/photo-upload.ts) and uploadStagingPath (lib/storage/r2.ts).
const SIGNED_PHOTO =
  /^https:\/\/[0-9a-f]{32}\.eu\.r2\.cloudflarestorage\.com\/werkflow-documents-dev\/([^/]+)\/(staging\/)?fotos\/([^/]+)\/([^/]+)\.jpg\?(?:[^#&]+&)*X-Amz-Signature=[0-9a-f]{64}(?:&[^#]*)?$/;

function signedPhoto(url: URL, scope: { organizationId: string; method: string }): boolean {
  const match = SIGNED_PHOTO.exec(url.href);
  if (!match || url.searchParams.getAll('X-Amz-Signature').length !== 1) return false;
  const [, organization, staging, caseId, file] = match;
  return (
    organization === scope.organizationId &&
    isUuid(organization) &&
    isUuid(caseId ?? '') &&
    isUuid(file ?? '') &&
    scope.method === (staging ? 'PUT' : 'GET')
  );
}

export type BrowserRequest = {
  url: string;
  /** A request that loads a document into a frame. */
  navigation: boolean;
  /** Whether that frame is the page itself, not an embedded one. */
  mainFrame: boolean;
};

/** Hosts the sandbox Checkout loads its scripts, frames and captcha from; Stripe's live pages are refused above. */
const STRIPE_SANDBOX_ASSET_HOSTS =
  /^(?:[a-z0-9-]+\.)*(?:stripe\.com|stripe\.network|stripecdn\.com|hcaptcha\.com)$/;

/**
 * Only the staging app (`staging`) gets the bypass. `elsewhere` allows staging's Supabase
 * project and sandbox Checkout assets without it. Only sandbox Checkout and signed billing
 * downloads can open as pages outside the app. Refuse everything else, including production.
 * Add any new origin here with a test.
 */
export type RequestVerdict = 'staging' | 'elsewhere' | 'refused';

export function requestVerdict(
  request: BrowserRequest,
  devRef: string,
  photo?: { organizationId: string; method: string },
): RequestVerdict {
  const url = URL.parse(request.url);
  if (!url || url.username || url.password) return 'refused';
  if (url.origin === STAGING_ORIGIN) return 'staging';
  if (url.protocol !== 'https:' && url.protocol !== 'wss:') return 'refused';
  if (photo) {
    // Checkout is over. These pages need only signed files and the app's Supabase session and live reads.
    if (request.navigation) return 'refused';
    if (url.href === request.url && signedPhoto(url, photo)) return 'elsewhere';
    if (url.hostname !== `${devRef}.supabase.co` || url.port) return 'refused';
    return photo.method === 'GET' || (photo.method === 'POST' && url.pathname === '/auth/v1/token')
      ? 'elsewhere'
      : 'refused';
  }
  if (url.pathname.includes('cs_live_')) return 'refused';
  if (request.navigation && request.mainFrame)
    return SANDBOX_CHECKOUT.test(url.href) || SIGNED_BILLING_DOWNLOAD.test(url.href)
      ? 'elsewhere'
      : 'refused';
  if (url.hostname === `${devRef}.supabase.co`) return 'elsewhere';
  return url.protocol === 'https:' && STRIPE_SANDBOX_ASSET_HOSTS.test(url.hostname) ? 'elsewhere' : 'refused';
}

/**
 * The headers a request gets on top of its own: the bypass for a request to staging, nothing for any
 * other origin. No bypass cookie: the route adds the header to every hop to staging, and a cookie would
 * leave the bypass in the browser, where Vercel answers its request with one more redirect.
 */
export function bypassHeaders(request: BrowserRequest, secret: string): Record<string, string> {
  return URL.parse(request.url)?.origin === STAGING_ORIGIN ? { 'x-vercel-protection-bypass': secret } : {};
}

/**
 * What a refused request does besides being aborted. `fail`: a page in the journey's own page fails the
 * journey. `close`: a page in any other page, such as a popup Stripe opens during the Checkout, closes
 * that page and is printed as blocked. `block`: an asset, a frame or a socket is printed as blocked.
 */
export type Refusal = 'fail' | 'close' | 'block';

export function refusalOf(request: BrowserRequest, inJourneyPage: boolean): Refusal {
  if (!request.navigation || !request.mainFrame) return 'block';
  return inJourneyPage ? 'fail' : 'close';
}

/**
 * Closes the page a refused request belongs to when `refusalOf` says `close`, and only that page, never
 * the journey's own. Playwright routes a popup's first page before it reports the popup, so that request
 * cannot name its page yet: it waits until a page opens and it can.
 */
export function strayPageCloser<Request, Page>(ports: {
  /** The request's page, or null while Playwright has not reported it. */
  pageOf(request: Request): Page | null;
  journeyPage(): Page | null;
  close(page: Page): void;
}): { refused(request: Request): void; pageOpened(): void } {
  const waiting = new Set<Request>();
  const closeOwner = (request: Request): boolean => {
    const page = ports.pageOf(request);
    if (page === null) return false;
    if (page !== ports.journeyPage()) ports.close(page);
    return true;
  };
  return {
    refused(request) {
      if (!closeOwner(request)) waiting.add(request);
    },
    pageOpened() {
      for (const request of waiting) if (closeOwner(request)) waiting.delete(request);
    },
  };
}

/** A refused request's origin for the journey's failure line; never its path, which may carry a token. */
export function refusedOrigin(url: string): string {
  return URL.parse(url)?.origin ?? 'an unreadable URL';
}
