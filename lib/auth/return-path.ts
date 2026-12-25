// Only same-origin paths may be used as post-authentication destinations.
// Concatenating the origin with an attacker-chosen `next` such as
// `.evil.example` or `@evil.example` changes the parsed host (SI-003).

const DEFAULT_RETURN_PATH = '/';

/** The query parameter that carries the opened page from the proxy through the sign-in to `/`. */
export const RETURN_PATH_PARAM = 'next';

export function resolveSafeReturnPath(candidate: string | null | undefined, origin: string): string {
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
    return DEFAULT_RETURN_PATH;
  }

  try {
    const resolved = new URL(candidate, origin);
    // Dot segments can leave a protocol-relative path: `/.//evil.example` resolves to `//evil.example`.
    if (resolved.origin !== origin || resolved.pathname.startsWith('//')) return DEFAULT_RETURN_PATH;
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return DEFAULT_RETURN_PATH;
  }
}

/** `path` with the page the sign-in returns to, or `path` alone without one. */
export function withReturnPath(path: string, returnPath: string | null | undefined): string {
  return returnPath ? `${path}?${new URLSearchParams({ [RETURN_PATH_PARAM]: returnPath }).toString()}` : path;
}
