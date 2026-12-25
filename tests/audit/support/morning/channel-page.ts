import { createClient } from '@supabase/supabase-js';

import { startRealtimeSubscription } from '../../../../lib/realtime/channel-subscription';
import { createListenerRegistry } from '../../../../lib/realtime/listener-registry';
import { REALTIME_DELETION_TABLE, UNFILTERED_REALTIME_TABLES } from '../../../../lib/realtime/tables';
import type { ChannelEvent, Joiner } from '../../../../lib/testing/load/live-channel-plan';
import { requireEnv } from '../../../golden/support/env';

// One open page that only wants its live channel (werk-flow/werkflow-planning#1286).

type PageOptions = { joiner: Joiner; token: string; organizationId: string; tables: readonly string[] };

export type ChannelPage = {
  isReady: () => boolean;
  /** Everything the channel said until now. */
  events: () => ChannelEvent[];
  close: () => Promise<void>;
};

/** What the app opens it with: lib/supabase/client.ts. */
const REALTIME_OPTIONS = {
  heartbeatIntervalMs: 15_000,
  reconnectAfterMs: (tries: number) => Math.min(1_000 * 2 ** tries, 30_000),
  // eslint-disable-next-line playwright-spec/bounded-timeout -- the app's own value: the page under measurement, not a wait of the test
  timeout: 20_000,
};

type SystemMessage = { status: string; text: string };

function databaseMessage(payload: unknown): SystemMessage | null {
  if (typeof payload !== 'object' || payload === null) return null;
  if (!('extension' in payload) || payload.extension !== 'postgres_changes') return null;
  if (!('status' in payload)) return null;
  const text = 'message' in payload ? String(payload.message) : 'no text';
  return { status: String(payload.status), text };
}

export function openChannelPage({ joiner, token, organizationId, tables }: PageOptions): ChannelPage {
  const client = createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false }, realtime: REALTIME_OPTIONS },
  );
  const startedAt = Date.now();
  const events: ChannelEvent[] = [];
  let ready = false;
  let closed = false;
  const note = (kind: ChannelEvent['kind'], text?: string): void => {
    if (closed) return;
    ready = kind === 'ready' || (ready && kind === 'joined');
    events.push({ atMs: Date.now() - startedAt, kind, ...(text ? { text } : {}) });
  };

  /** A channel bound as components/realtime/realtime-provider.tsx binds it, which keeps what happens to it. */
  const open = (topic: string) => {
    const channel = client.channel(topic);
    const filter = `organization_id=eq.${organizationId}`;
    for (const table of tables) {
      const unfiltered = UNFILTERED_REALTIME_TABLES.some((name) => name === table);
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, ...(unfiltered ? {} : { filter }) },
        () => undefined,
      );
    }
    channel.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: REALTIME_DELETION_TABLE, filter },
      () => undefined,
    );
    let left = false;
    channel.on('system', {}, (payload: unknown) => {
      const message = left ? null : databaseMessage(payload);
      if (message?.status === 'ok') note('ready');
      else if (message) note('refused', message.text);
    });
    return {
      on: (event: 'system', filter: Record<string, never>, callback: (payload: unknown) => void) =>
        channel.on(event, filter, callback),
      subscribe: (callback: (status: string, error?: Error) => void) =>
        channel.subscribe((status, error) => {
          if (!left && status === 'SUBSCRIBED') note('joined');
          else if (!left) note('interrupted', error ? `${status}: ${error.message}` : status);
          callback(status, error);
        }),
      unsubscribe: () => {
        note('left');
        left = true;
        return channel.unsubscribe();
      },
    };
  };

  const topicPrefix = `org-${organizationId}`;
  void client.realtime.setAuth(token);
  let stop = (): void => undefined;
  if (joiner === 'app')
    stop = startRealtimeSubscription({
      topicPrefix,
      open,
      registry: createListenerRegistry(),
      dataset: {},
    });
  else open(`${topicPrefix}-${crypto.randomUUID()}`).subscribe(() => undefined);

  return {
    isReady: () => ready,
    events: () => [...events],
    close: async () => {
      closed = true;
      stop();
      await client.removeAllChannels();
      await client.realtime.disconnect();
    },
  };
}
