import { combineChunks, createBrowserClient, parseCookieHeader, stringFromBase64URL } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabasePublishableKey, getSupabaseUrl } from '@/lib/env/public';
import type { Database } from '@werkflow/database-types';
import { guardBrowserRenewals } from './session-guard';

/** The JSON of the session in the cookies now, whichever tab or answer wrote it. */
async function readStoredSession(): Promise<string | null> {
  const key = `sb-${new URL(getSupabaseUrl()).hostname.split('.')[0]}-auth-token`;
  const cookies = new Map(parseCookieHeader(document.cookie).map(({ name, value }) => [name, value]));
  const stored = await combineChunks(key, (name) => cookies.get(name));
  return stored?.startsWith('base64-') ? stringFromBase64URL(stored.slice('base64-'.length)) : stored;
}

let browserClient: SupabaseClient<Database> | null = null;

export function createSupabaseBrowserClient(): SupabaseClient<Database> {
  if (!browserClient) {
    browserClient = createBrowserClient<Database>(getSupabaseUrl(), getSupabasePublishableKey(), {
      // Tokens or a code in a page URL never sign anyone in or out. Every link
      // that carries them goes to /auth/callback, which redeems it on the server.
      auth: { detectSessionInUrl: false },
      global: { fetch: guardBrowserRenewals(fetch, readStoredSession) },
      realtime: {
        heartbeatIntervalMs: 15_000,
        reconnectAfterMs: (tries: number) => Math.min(1_000 * 2 ** tries, 30_000),
        timeout: 20_000,
      },
    });
  }
  return browserClient;
}
