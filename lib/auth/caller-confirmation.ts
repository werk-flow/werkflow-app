import 'server-only';

import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { getSupabasePublishableKey, getSupabaseUrl } from '@/lib/env/public';
import { fetchWithTimeout } from '@/lib/supabase/fetch-with-timeout';
import { z } from '@/lib/zod';

// The one entry to `confirm_caller` (docs/technical/caller-identity.md, "Confirming
// the caller"). It can only confirm: every other result sends the caller to
// Supabase Auth's `getUser`, which alone decides between signed out and failed.

/** The identity the app works with. `getUser` returns more; the function does not. */
export type AuthenticatedUser = Pick<User, 'id' | 'email'>;

/**
 * The Auth versions whose `GET /user` was compared with `confirm_caller`. A
 * release can refuse a caller the function still confirms, so any other version
 * switches the function off. Before you add one, compare in its source
 * (github.com/supabase/auth): the middleware of `GET /user` in
 * internal/api/api.go, what it calls in internal/api/auth.go, `UserGet` in
 * internal/api/user.go, and `FindUserByID`, `IsBanned` and `FindSessionByID` in
 * internal/models. Each refusal there needs its condition in the function.
 */
const COMPARED_AUTH_VERSIONS: ReadonlySet<string> = new Set(['v2.196.0', 'v2.200.0']);

const VERSION_REFRESH_MS = 60_000;
const VERSION_MAX_AGE_MS = 5 * 60_000;

// Facts about the Auth service, never about a person, per server instance.
let runningVersion: { version: string; askedAt: number } | null = null;
let lastAskedAt = Number.NEGATIVE_INFINITY;
let loggedVersion: string | null = null;

async function readRunningVersion(): Promise<void> {
  // The age counts from the question: an instance can freeze before the answer.
  const askedAt = Date.now();
  lastAskedAt = askedAt;
  try {
    const response = await fetchWithTimeout(`${getSupabaseUrl()}/auth/v1/health`, {
      headers: { apikey: getSupabasePublishableKey() },
      cache: 'no-store',
    });
    if (!response.ok) {
      logReadFailure('Auth version read failed', { status: response.status });
      return;
    }
    const { version } = z.object({ version: z.string() }).parse(await response.json());
    runningVersion = { version, askedAt };
    if (!COMPARED_AUTH_VERSIONS.has(version) && loggedVersion !== version) {
      loggedVersion = version;
      logReadFailure('Auth version not compared with confirm_caller', { code: version });
    }
  } catch (error) {
    // best-effort: without a fresh version the function stays off and Supabase Auth decides.
    logReadFailure('Auth version read failed', error);
  }
}

/** Never waits: a missing or old version answers false now, and its read serves a later request. */
function runsComparedAuthVersion(): boolean {
  const now = Date.now();
  if (now - lastAskedAt >= VERSION_REFRESH_MS) void readRunningVersion();
  return (
    runningVersion !== null &&
    now - runningVersion.askedAt < VERSION_MAX_AGE_MS &&
    COMPARED_AUTH_VERSIONS.has(runningVersion.version)
  );
}

const confirmationSchema = z.object({
  user: z.object({ id: z.string(), email: z.string() }),
  memberships: z.unknown(),
});

// PostgREST refused the token itself: expired, forged or not yet valid.
const REFUSED_TOKEN_CODES: ReadonlySet<string> = new Set(['PGRST301', 'PGRST302', 'PGRST303']);

type CallerConfirmation<Memberships> =
  | { outcome: 'confirmed'; user: AuthenticatedUser; memberships: Memberships }
  /** The function was asked and did not confirm. */
  | { outcome: 'unconfirmed' }
  /** Not asked, or the call failed and is logged. */
  | { outcome: 'unavailable' };

/**
 * Asks the database who the caller is, with the caller's own token, which
 * PostgREST verifies. `readMemberships` parses the rows and throws on rows that
 * are not the user's own.
 */
export async function confirmCaller<Memberships>(
  supabase: SupabaseClient<Database>,
  readMemberships: (userId: string, rows: unknown) => Memberships,
): Promise<CallerConfirmation<Memberships>> {
  try {
    // Refreshes an expired token, as `getUser` does. Without a session the call
    // below would go out with the publishable key alone.
    const { data: stored } = await supabase.auth.getSession();
    if (!stored.session || !runsComparedAuthVersion()) return { outcome: 'unavailable' };

    const { data, error } = await supabase.rpc('confirm_caller');
    if (error) {
      if (REFUSED_TOKEN_CODES.has(error.code)) return { outcome: 'unconfirmed' };
      logReadFailure('Caller confirmation failed', error);
      return { outcome: 'unavailable' };
    }
    if (data === null) return { outcome: 'unconfirmed' };
    const { user, memberships } = confirmationSchema.parse(data);
    return {
      outcome: 'confirmed',
      user,
      memberships: readMemberships(user.id, memberships),
    };
  } catch (error) {
    logReadFailure('Caller confirmation failed', error);
    return { outcome: 'unavailable' };
  }
}
