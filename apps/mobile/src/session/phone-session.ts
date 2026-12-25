import type { FieldSyncMe } from '@werkflow/contracts/me';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { createFieldSyncClient } from '@/api/field-sync-client';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { createAuth } from '@/session/auth';
import { phoneVault } from '@/session/phone-vault';
import { createSession, type SessionState, type SignInFailure } from '@/session/session';
import { createSessionStore } from '@/session/session-store';
import { APP_VARIANTS, supabaseOf } from '@/variant';

// The one session of this app and its way to the server, on the phone's own parts.
const session = createSession({
  store: createSessionStore(phoneVault),
  auth: createAuth(supabaseOf(EMBEDDED_VARIANT)),
});
const client = createFieldSyncClient({ session, backendUrl: APP_VARIANTS[EMBEDDED_VARIANT].backendUrl });

export const { signOutHere, wipe } = session;
export const { checkAccess, chooseOrganization } = client;

/** Signs in and asks the server for the person's access. Returns why it failed, or null. */
export async function signIn(email: string, password: string): Promise<SignInFailure | null> {
  const result = await session.signIn(email, password);
  if (result !== 'signed_in') return result;
  await checkAccess();
  return null;
}

export const useSessionState = (): SessionState => useSyncExternalStore(session.subscribe, session.state);

/** Who is signed in, as the server last said; null before its first answer. */
export const useMe = (): FieldSyncMe | null => useSyncExternalStore(session.subscribe, session.me);

/** Opens the kept session at the start, and asks the server again each time the app comes back. */
export function useSessionLifecycle(): void {
  useEffect(() => {
    let foreground = AppState.currentState !== 'background';
    session.setForeground(foreground);
    void session.restore().then(checkAccess);
    const changes = AppState.addEventListener('change', (next) => {
      const returned = !foreground && next !== 'background';
      foreground = next !== 'background';
      session.setForeground(foreground);
      if (returned) void checkAccess();
    });
    return () => changes.remove();
  }, []);
}
