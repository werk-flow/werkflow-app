'use client';

import { createContext, useContext, useEffect, useRef, useMemo, useState, type ReactNode } from 'react';
import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { logError } from '@/lib/logging';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { useOrganization } from '@/components/organization/organization-context';
import { startRealtimeSubscription } from '@/lib/realtime/channel-subscription';
import {
  REALTIME_FOCUS_CATCH_UP_MIN_ABSENCE_MS,
  normalizeRealtimeDeletion,
  type RealtimeChangeEvent,
} from '@/lib/realtime/events';
import {
  REALTIME_TABLES,
  REALTIME_DELETION_TABLE,
  UNFILTERED_REALTIME_TABLES,
  type RealtimeTable,
} from '@/lib/realtime/tables';
import {
  createListenerRegistry,
  type ListenerRegistry,
  type RealtimeCallback,
} from '@/lib/realtime/listener-registry';

export type { RealtimeTable } from '@/lib/realtime/tables';

export type { RealtimeChangeEvent };

type RealtimeContextValue = {
  subscribe: ListenerRegistry['subscribe'];
};

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

type ChannelOpener = (options: {
  supabase: ReturnType<typeof createSupabaseBrowserClient>;
  dispatch: (event: RealtimeChangeEvent) => void;
}) => RealtimeChannel;

/**
 * One binding per table, generated from the single source of truth:
 * a table cannot join Realtime without its organization filter
 * (profiles is the recorded exception). All bindings ride one channel
 * join. Raw DELETE/TRUNCATE are disabled in the database publication;
 * tenant-authorized INSERT invalidations below replace DELETE delivery.
 */
function openOrganizationChannel({
  supabase,
  organizationId,
  dispatch,
}: Parameters<ChannelOpener>[0] & { organizationId: string }): RealtimeChannel {
  let channel = supabase.channel(`org-${organizationId}`);
  for (const table of REALTIME_TABLES) {
    const filter = UNFILTERED_REALTIME_TABLES.includes(table)
      ? undefined
      : `organization_id=eq.${organizationId}`;
    channel = channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table,
        ...(filter ? { filter } : {}),
      },
      (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
        if (payload.eventType === 'DELETE') return;
        dispatch({ table, eventType: payload.eventType, new: payload.new, old: payload.old });
      },
    );
  }
  return channel.on(
    'postgres_changes',
    {
      event: 'INSERT',
      schema: 'public',
      table: REALTIME_DELETION_TABLE,
      filter: `organization_id=eq.${organizationId}`,
    },
    (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
      const event = normalizeRealtimeDeletion(payload.new, organizationId);
      if (event) dispatch(event);
    },
  );
}

/**
 * Browsers (especially Edge) may throttle or drop WebSocket connections
 * for background tabs. After a long absence one catch-up re-reads every
 * live view; a short glance elsewhere never does (decision D5), and a
 * dropped socket recovers through the reconnect catch-up instead.
 * A provider mounted in a hidden tab is already away; focus is not read
 * here because headless and embedded browsers report it unreliably.
 * Returns the cleanup that removes the listeners.
 */
function watchLongAbsence(registry: ListenerRegistry): () => void {
  let awaySince: number | null = document.visibilityState === 'hidden' ? Date.now() : null;
  function markAway() {
    awaySince ??= Date.now();
  }
  function handleReturn() {
    if (awaySince === null) return;
    const absenceMs = Date.now() - awaySince;
    awaySince = null;
    if (absenceMs >= REALTIME_FOCUS_CATCH_UP_MIN_ABSENCE_MS) registry.dispatchAll();
  }
  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') markAway();
    else handleReturn();
  }
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('blur', markAway);
  window.addEventListener('focus', handleReturn);
  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('blur', markAway);
    window.removeEventListener('focus', handleReturn);
  };
}

/**
 * The one channel of a provider: opened with the session's token, renewed on
 * a token change, caught up after a long absence, removed on unmount. `key`
 * names the scope; null opens nothing.
 */
function useProviderChannel(key: string | null, open: ChannelOpener, registry: ListenerRegistry): void {
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    if (key === null) return;
    const supabase = createSupabaseBrowserClient();
    let cancelled = false;
    let stopSubscription: (() => void) | undefined;

    async function setup() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;

      if (session?.access_token) {
        void supabase.realtime.setAuth(session.access_token);
      }

      const openChannel = openRef.current;
      stopSubscription = startRealtimeSubscription({
        open: (isCancelled) =>
          openChannel({
            supabase,
            dispatch: (event) => {
              if (!isCancelled()) registry.dispatch(event);
            },
          }),
        disconnectIfIdle: () => {
          if (supabase.getChannels().length === 0) supabase.realtime.disconnect();
        },
        registry,
        dataset: document.documentElement.dataset,
      });
    }

    // A failed session read leaves the page without live updates; the log keeps it.
    setup().catch((error: unknown) => logError('realtime.setup_failed', error));

    const {
      data: { subscription: authListener },
    } = supabase.auth.onAuthStateChange((_event: string, session: { access_token?: string } | null) => {
      if (session?.access_token) {
        void supabase.realtime.setAuth(session.access_token);
      }
    });

    const stopWatchingAbsence = watchLongAbsence(registry);

    return () => {
      cancelled = true;
      stopSubscription?.();
      authListener.unsubscribe();
      stopWatchingAbsence();
    };
  }, [key, registry]);
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { activeOrgId } = useOrganization();
  const [registry] = useState(createListenerRegistry);
  useProviderChannel(
    activeOrgId,
    (options) => openOrganizationChannel({ ...options, organizationId: activeOrgId ?? '' }),
    registry,
  );
  const ctxValue = useMemo<RealtimeContextValue>(() => ({ subscribe: registry.subscribe }), [registry]);
  return <RealtimeContext.Provider value={ctxValue}>{children}</RealtimeContext.Provider>;
}

/**
 * WerkFlow support's channel: support belongs to no organization, so its one
 * binding is its own user's report signals (problem_report_signals), which
 * the select-own policy delivers to nobody else. Every other table stays off
 * this channel.
 */
function openSupportChannel({
  supabase,
  userId,
  dispatch,
}: Parameters<ChannelOpener>[0] & { userId: string }): RealtimeChannel {
  const table = 'problem_report_signals' satisfies RealtimeTable;
  return supabase
    .channel(`support-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `user_id=eq.${userId}` },
      (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
        if (payload.eventType === 'DELETE') return;
        dispatch({ table, eventType: payload.eventType, new: payload.new, old: payload.old });
      },
    );
}

/** The provider of WerkFlow support's area, for the verified support user. */
export function SupportRealtimeProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [registry] = useState(createListenerRegistry);
  useProviderChannel(`support-${userId}`, (options) => openSupportChannel({ ...options, userId }), registry);
  const ctxValue = useMemo<RealtimeContextValue>(() => ({ subscribe: registry.subscribe }), [registry]);
  return <RealtimeContext.Provider value={ctxValue}>{children}</RealtimeContext.Provider>;
}

/**
 * Imperative access to the provider's subscribe function, for hooks that
 * subscribe to a dynamic table list in one effect (the live-view primitive).
 * Returns null outside the provider (auth/onboarding shells).
 */
export function useRealtimeSubscribe(): RealtimeContextValue['subscribe'] | null {
  const ctx = useContext(RealtimeContext);
  return ctx ? ctx.subscribe : null;
}

/**
 * Subscribe to Realtime changes on a specific table.
 * The callback fires whenever a row in that table (for the active org) is inserted, updated, or deleted.
 */
export function useRealtimeEvent(table: RealtimeTable, callback: RealtimeCallback) {
  const ctx = useContext(RealtimeContext);
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!ctx) return;

    const stableCallback: RealtimeCallback = (event) => {
      callbackRef.current(event);
    };

    return ctx.subscribe(table, stableCallback);
  }, [ctx, table]);
}
