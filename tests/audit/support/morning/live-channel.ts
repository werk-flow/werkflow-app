import { createClient } from '@supabase/supabase-js';

import {
  REALTIME_DELETION_TABLE,
  REALTIME_TABLES,
  UNFILTERED_REALTIME_TABLES,
} from '../../../../lib/realtime/tables';
import { requireEnv } from '../../../golden/support/env';

/** How long a page may wait for its live channel before the measurement counts a failure. */
const READY_LIMIT_MS = 30_000;

export type LiveChannel = {
  /** Resolves with the milliseconds until the database listener was ready; null when it never was. */
  ready: Promise<number | null>;
  changes: () => number;
  close: () => Promise<void>;
};

/**
 * One open page's live channel, bound as the app binds it (components/realtime/realtime-provider.tsx):
 * every table in one join, so the database checks each change for each open page.
 */
export function openLiveChannel(token: string, organizationId: string): LiveChannel {
  const client = createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    // eslint-disable-next-line playwright-spec/bounded-timeout -- the wait's length is a result of the measurement, or a restart of the whole stack
    { auth: { persistSession: false, autoRefreshToken: false }, realtime: { timeout: READY_LIMIT_MS } },
  );
  const startedAt = Date.now();
  let changes = 0;
  const channel = client.channel(`org-${organizationId}-${crypto.randomUUID()}`);
  for (const table of [...REALTIME_TABLES, REALTIME_DELETION_TABLE] as const) {
    const unfiltered = UNFILTERED_REALTIME_TABLES.some((name) => name === table);
    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table,
        ...(unfiltered ? {} : { filter: `organization_id=eq.${organizationId}` }),
      },
      () => {
        changes += 1;
      },
    );
  }
  const ready = new Promise<number | null>((done) => {
    // eslint-disable-next-line test-hygiene/no-wall-clock-wait -- a page that never gets its live channel is a counted result, not a hang
    const limit = setTimeout(() => done(null), READY_LIMIT_MS);
    channel.on('system', {}, (payload: unknown) => {
      if (typeof payload !== 'object' || payload === null) return;
      if (!('extension' in payload) || payload.extension !== 'postgres_changes') return;
      if (!('status' in payload) || payload.status !== 'ok') return;
      clearTimeout(limit);
      done(Date.now() - startedAt);
    });
    void client.realtime.setAuth(token).then(() => channel.subscribe());
  });
  return {
    ready,
    changes: () => changes,
    close: async () => {
      await client.removeChannel(channel);
      client.realtime.disconnect();
    },
  };
}
