import { createClient } from '@supabase/supabase-js';

import { startRealtimeSubscription } from '../../../../lib/realtime/channel-subscription';
import { createListenerRegistry } from '../../../../lib/realtime/listener-registry';
import { REALTIME_DELETION_TABLE, UNFILTERED_REALTIME_TABLES } from '../../../../lib/realtime/tables';
import type { ChannelEvent, Joiner, ReceivedChange } from '../../../../lib/testing/load/live-channel-plan';
import { requireEnv } from '../../../golden/support/env';

// One open page that only wants its live channel (werk-flow/werkflow-planning#1286).

type PageOptions = {
  joiner: Joiner;
  token: string;
  organizationId: string;
  tables: readonly string[];
  /** The app reads its views again: on every confirmation, and once when it loses the channel. */
  onCatchUp?: () => void;
};

export type ChannelPage = {
  openedAt: number;
  isReady: () => boolean;
  /** Everything the channel said until now. */
  events: () => ChannelEvent[];
  /** The changes that reached the page over the channel it holds. */
  changes: () => ReceivedChange[];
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

export function openChannelPage({
  joiner,
  token,
  organizationId,
  tables,
  onCatchUp,
}: PageOptions): ChannelPage {
  const client = createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    // Without a session the client would replace the person's token by the public key as it connects,
    // and Realtime would judge the channel again. The app's client has a session.
    { accessToken: async () => token, realtime: REALTIME_OPTIONS },
  );
  const startedAt = Date.now();
  const events: ChannelEvent[] = [];
  const changes: ReceivedChange[] = [];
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
    let left = false;
    const filter = `organization_id=eq.${organizationId}`;
    for (const table of tables) {
      const unfiltered = UNFILTERED_REALTIME_TABLES.some((name) => name === table);
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, ...(unfiltered ? {} : { filter }) },
        (payload) => {
          if (left) return;
          const changed = 'updated_at' in payload.new ? String(payload.new.updated_at) : '';
          changes.push({
            mark: Date.parse(changed),
            committedAt: Date.parse(payload.commit_timestamp),
            receivedAt: Date.now(),
          });
        },
      );
    }
    channel.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: REALTIME_DELETION_TABLE, filter },
      () => undefined,
    );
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
  const registry = createListenerRegistry();
  void client.realtime.setAuth(token);
  let stop = (): void => undefined;
  if (joiner === 'app')
    stop = startRealtimeSubscription({
      topicPrefix,
      open,
      registry: {
        ...registry,
        dispatchAll: (cause) => {
          registry.dispatchAll(cause);
          if (!closed) onCatchUp?.();
        },
      },
      dataset: {},
    });
  else open(`${topicPrefix}-${crypto.randomUUID()}`).subscribe(() => undefined);

  return {
    openedAt: startedAt,
    isReady: () => ready,
    events: () => [...events],
    changes: () => [...changes],
    close: async () => {
      closed = true;
      stop();
      await client.removeAllChannels();
      await client.realtime.disconnect();
    },
  };
}
