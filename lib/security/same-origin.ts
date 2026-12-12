// Same-origin guards for route handlers. Next.js checks the Origin header for
// Server Actions, not for route handlers, so a cross-site form could otherwise
// post into /auth/callback and log the victim's browser into the attacker's
// session (login CSRF, SI-013), or open a shop under the victim's login.

export type SameOriginVerdict =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'origin_mismatch' | 'cross_site' | 'unsupported_content_type';
    };

function normalizeOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * A request may change auth cookies only when the browser attests it came from
 * this origin. `Sec-Fetch-Site` is checked first because browsers always send
 * it; `Origin` covers older clients. Requiring a JSON content type rejects the
 * `text/plain` form trick that can smuggle a JSON body across sites.
 */
export function verifySameOriginJsonRequest(request: { headers: Headers; url: string }): SameOriginVerdict {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return { allowed: false, reason: 'unsupported_content_type' };
  }

  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { allowed: false, reason: 'cross_site' };
  }

  const origin = normalizeOrigin(request.headers.get('origin'));
  const expected = normalizeOrigin(request.url);
  if (origin && expected && origin !== expected) {
    return { allowed: false, reason: 'origin_mismatch' };
  }

  return { allowed: true };
}

/**
 * A form post a WerkFlow page sent from this origin, such as „Im Shop
 * bestellen“ to /api/ids/shop. Stricter than the JSON guard, because a form
 * crosses sites without any preflight: the browser must attest
 * `Sec-Fetch-Site: same-origin` and send an `Origin` equal to this origin; a
 * missing header refuses. Only the two form encodings pass.
 */
export function verifySameOriginFormPost(request: { headers: Headers; url: string }): SameOriginVerdict {
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  if (
    !contentType.startsWith('application/x-www-form-urlencoded') &&
    !contentType.startsWith('multipart/form-data')
  ) {
    return { allowed: false, reason: 'unsupported_content_type' };
  }
  if (request.headers.get('sec-fetch-site') !== 'same-origin')
    return { allowed: false, reason: 'cross_site' };
  const origin = normalizeOrigin(request.headers.get('origin'));
  if (origin === null || origin !== normalizeOrigin(request.url)) {
    return { allowed: false, reason: 'origin_mismatch' };
  }
  return { allowed: true };
}
