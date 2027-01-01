import { expect, mock } from 'bun:test';

const deleted: string[] = [];
let receive: (payload: unknown) => void = () => {};
const channel = {
  on(event: string, _filter: unknown, callback: (payload: unknown) => void) {
    if (event === 'system') receive = callback;
    return channel;
  },
  subscribe() {
    receive({ extension: 'postgres_changes', status: 'ok' });
    return channel;
  },
};
mock.module('@supabase/supabase-js', () => ({
  createClient: (_url: string, key: string) => ({
    auth: {
      admin: {
        createUser: async () => ({ data: { user: { id: 'owned-probe' } }, error: null }),
        deleteUser: async (id: string) => {
          if (key !== 'secret') return { error: new Error('User not allowed') };
          deleted.push(id);
          return { error: null };
        },
      },
      signInWithPassword: async () => ({ data: { session: { access_token: 'fake' } }, error: null }),
    },
    realtime: { setAuth: async () => {}, disconnect: () => {} },
    channel: () => channel,
    removeChannel: async () => {
      throw new Error('channel failed');
    },
  }),
}));

const { probeRealtimeReadiness } = await import('../../../scripts/realtime-probe');
const input = { url: 'http://unused.local', publishableKey: 'public', secretKey: 'secret' };
await expect(probeRealtimeReadiness(input)).rejects.toThrow('cleanup failed for user owned-probe');
expect(deleted).toEqual(['owned-probe']);
