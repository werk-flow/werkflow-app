import { holdWrite, unexpectedWrite } from './held-write-boundary';

export const rememberPasswordResetAddress = unexpectedWrite;

// Hold verification without recording the password. A real update is outside this contract.
export function createSupabaseTransientBrowserClient() {
  return {
    auth: {
      async signInWithPassword() {
        const refused = await holdWrite('verify-password', null);
        return { error: refused ? { message: 'invalid credentials' } : null };
      },
      signOut: async () => ({ error: null }),
    },
  };
}
export function createSupabaseBrowserClient() {
  return { auth: { updateUser: unexpectedWrite, signOut: unexpectedWrite } };
}
