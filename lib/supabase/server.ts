import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { AuthUnavailableError, isRejectedIdentity } from '@/lib/auth/identity-errors';
import { getSupabasePublishableKey, getSupabaseUrl } from '@/lib/env/public';
import type { Database } from '@werkflow/database-types';
import { fetchWithTimeout } from './fetch-with-timeout';
import { keepSessionThroughOutage } from './session-guard';

export async function createSupabaseServerClient(): Promise<SupabaseClient<Database>> {
  const cookieStore = await cookies();

  // A stalled request must reject instead of hanging the server action.
  const sessionGuard = keepSessionThroughOutage(fetchWithTimeout, (cookiesToSet) => {
    try {
      cookiesToSet.forEach(({ name, value, options }) => cookieStore.set({ name, value, ...options }));
    } catch {
      // best-effort: a Server Component cannot write cookies; proxy.ts refreshes the session cookies instead.
    }
  });

  return createServerClient<Database>(getSupabaseUrl(), getSupabasePublishableKey(), {
    global: { fetch: sessionGuard.fetch },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll: sessionGuard.setAll,
    },
  });
}

/**
 * Lightweight session check for auth pages. getSession() reads the cookie
 * and asks Auth only to refresh an expired token. A refresh that could not
 * complete throws `AuthUnavailableError`: it is no signed-out visitor.
 * Returns only a boolean to prevent accidental access to the unverified
 * user object.
 *
 * For pages that need the actual User, use getCachedUser() (which
 * validates via getUser()). For server actions that bypass RLS,
 * use getAuthenticatedUser().
 */
export async function getSupabaseServerSession(): Promise<{ supabase: SupabaseClient; session: boolean }> {
  const supabase = await createSupabaseServerClient();

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error && !isRejectedIdentity(error)) throw new AuthUnavailableError();

  return { supabase, session: !error && !!session };
}
