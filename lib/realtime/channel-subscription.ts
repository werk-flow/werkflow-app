import { logError } from '@/lib/logging';
import type { ListenerRegistry } from './listener-registry';

// Local readiness probes confirmed in 45–169 ms warm and 3.6 s on the
// first connection. Allow 5 s after join for the database listener to start.
const POSTGRES_CONFIRMATION_TIMEOUT_MS = 5_000;

type Channel = {
  on(event: 'system', filter: Record<string, never>, callback: (payload: unknown) => void): unknown;
  subscribe(callback: (status: string, error?: Error) => void): unknown;
  unsubscribe(): Promise<'ok' | 'timed out' | 'error'>;
};

type SubscriptionOptions = {
  topicPrefix: string;
  open: (topic: string, isCancelled: () => boolean) => Channel;
  registry: ListenerRegistry;
  dataset: DOMStringMap;
};

type DatabaseFailure = 'error' | 'confirmation_timeout';

function watchDatabaseSubscription(
  channel: Channel,
  { registry, dataset }: Pick<SubscriptionOptions, 'registry' | 'dataset'>,
  isCancelled: () => boolean,
  recover: (failure: DatabaseFailure) => void,
  onReady: () => void,
): () => void {
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let ready = false;

  function clearWatchdog() {
    clearTimeout(watchdog);
    watchdog = undefined;
  }

  channel.on('system', {}, (payload: unknown) => {
    if (
      isCancelled() ||
      !payload ||
      typeof payload !== 'object' ||
      !('extension' in payload) ||
      payload.extension !== 'postgres_changes' ||
      !('status' in payload)
    )
      return;

    if (payload.status === 'ok') {
      clearWatchdog();
      ready = true;
      dataset.realtimePostgresState = 'ready';
      onReady();
      // Read after database readiness to cover writes between join and readiness.
      registry.dispatchAll('join');
    } else if (payload.status === 'error') {
      clearWatchdog();
      recover('error');
    }
  });
  channel.subscribe((status, error) => {
    if (isCancelled()) return;
    dataset.realtimeState = status.toLowerCase();
    if (error) logError('realtime.subscription_error', error);
    if (status === 'SUBSCRIBED' && !ready) {
      watchdog ??= setTimeout(() => {
        watchdog = undefined;
        recover('confirmation_timeout');
      }, POSTGRES_CONFIRMATION_TIMEOUT_MS);
    }
    if (status === 'TIMED_OUT' || status === 'CHANNEL_ERROR' || status === 'CLOSED') {
      clearWatchdog();
      ready = false;
      registry.leave();
      delete dataset.realtimePostgresState;
      // The client handles transport reconnects.
      logError('realtime.channel_interrupted', status);
    }
  });
  return clearWatchdog;
}

/** Owns one provider's channel until the provider unmounts or changes scope. */
export function startRealtimeSubscription({
  topicPrefix,
  open,
  registry,
  dataset,
}: SubscriptionOptions): () => void {
  let stopped = false;
  let recovering = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let close: () => void;

  // Leave only the channel. The browser client owns the shared socket: disconnecting
  // it when this was the last channel would close it under a replacement provider
  // whose channel is still being opened, such as after an organization switch.
  async function leaveChannel(channel: Channel) {
    const result = await channel.unsubscribe();
    if (result === 'error') throw new Error('Realtime channel leave failed');
  }

  function connect() {
    let active = true;
    // Supabase routes system messages by topic. A late confirmation from
    // the retired channel must never be delivered to its replacement.
    const channel = open(`${topicPrefix}-${crypto.randomUUID()}`, () => !active);
    const stopWatching = watchDatabaseSubscription(
      channel,
      { registry, dataset },
      () => !active,
      (failure) => {
        active = false;
        registry.leave();
        dataset.realtimePostgresState = 'error';
        logError('realtime.database_subscription_unavailable', failure);

        const delayRetry = recovering && failure === 'error';
        if (!recovering) {
          recovering = true;
          registry.dispatchAll('reconnect');
        }
        // Wait for the topic to be removed before rejoining.
        void leaveChannel(channel)
          .then(() => {
            if (stopped) return;
            // An error can arrive immediately on every join. Space those retries.
            if (delayRetry) retry = setTimeout(connect, POSTGRES_CONFIRMATION_TIMEOUT_MS);
            else connect();
          })
          .catch((error: unknown) => logError('realtime.channel_removal_failed', error));
      },
      () => {
        recovering = false;
      },
    );
    close = () => {
      if (!active) return;
      active = false;
      stopWatching();
      void leaveChannel(channel).catch((error: unknown) =>
        logError('realtime.channel_removal_failed', error),
      );
    };
  }

  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    close();
    registry.leave();
    delete dataset.realtimeState;
    delete dataset.realtimePostgresState;
  };
}
