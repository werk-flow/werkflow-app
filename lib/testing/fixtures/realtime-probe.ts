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
  createClient: () => ({
    auth: {
      admin: {
        createUser: async () => ({ data: { user: { id: 'owned-probe' } }, error: null }),
        deleteUser: async (id: string) => {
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
const input = { url: 'http://unused.local', publishableKey: 'fake', secretKey: 'fake' };
await expect(probeRealtimeReadiness(input)).rejects.toThrow('cleanup failed for user owned-probe');
expect(deleted).toEqual(['owned-probe']);
