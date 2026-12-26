import { isProtectedPath } from '@/lib/auth/protected-paths';
import { resolveSafeReturnPath } from '@/lib/auth/return-path';
import { getCachedMemberships, getCachedPrestartMemberships } from '@/lib/data/cached';

const DEFAULT_AUTHENTICATED_PATH = '/dashboard';
const ONBOARDING_START_PATH = '/onboarding/start';
const PERSONNEL_PRESTART_PATH = '/onboarding/meine-aufgaben';

// A path needs some origin to be parsed; no request ever goes to this one.
const PARSING_ORIGIN = 'https://return-path.invalid';

/**
 * The page a sign-in returns to, from the client's `next`: a same-origin path in an authenticated area,
 * otherwise null. The sign-in pages lie outside those areas, so the target never loops back to them.
 */
export function readReturnPath(candidate: string | string[] | undefined): string | null {
  if (typeof candidate !== 'string') return null;
  const path = resolveSafeReturnPath(candidate, PARSING_ORIGIN);
  return isProtectedPath(new URL(path, PARSING_ORIGIN).pathname) ? path : null;
}

/** Where a signed-in person goes: without a current membership to their gate, otherwise to `next` or the start page. */
export async function getAuthenticatedRedirectPath(
  userId: string,
  next?: string | string[],
): Promise<string> {
  const memberships = await getCachedMemberships(userId);
  if (memberships.length > 0) return readReturnPath(next) ?? DEFAULT_AUTHENTICATED_PATH;

  const prestartMemberships = await getCachedPrestartMemberships(userId);

  return prestartMemberships.length > 0 ? PERSONNEL_PRESTART_PATH : ONBOARDING_START_PATH;
}
