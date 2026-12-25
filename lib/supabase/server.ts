import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { AuthUnavailableError, isRejectedIdentity } from '@/lib/auth/identity-errors';
import { getSupabasePublishableKey, getSupabaseUrl } from '@/lib/env/public';
import type { Database } from '@werkflow/database-types';
import { fetchWithTimeout } from './fetch-with-timeout';

export async function createSupabaseServerClient(): Promise<SupabaseClient<Database>> {
  const cookieStore = await cookies();

  return createServerClient<Database>(getSupabaseUrl(), getSupabasePublishableKey(), {
    global: {
      // A stalled request must reject instead of hanging the server action.
      fetch: fetchWithTimeout,
    },
    cookies: {
      get(name) {
        return cookieStore.get(name)?.value;
      },
      set(name, value, options) {
        try {
          cookieStore.set({
            name,
            value,
            ...options,
            sameSite: options?.sameSite,
          });
        } catch {
          // best-effort: a Server Component cannot write cookies; proxy.ts refreshes the session cookies instead.
        }
      },
      remove(name, options) {
        try {
          cookieStore.set({
            name,
            value: '',
            ...options,
            sameSite: options?.sameSite,
            maxAge: 0,
          });
        } catch {
          // best-effort: a Server Component cannot write cookies; proxy.ts refreshes the session cookies instead.
        }
      },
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
