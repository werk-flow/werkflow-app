import assert from 'node:assert/strict';
import { mock, spyOn } from 'bun:test';
import * as React from 'react';
import { createClient, type RealtimeChannel } from '@supabase/supabase-js';

/** An open socket whose close stays in CLOSING until the fixture acknowledges it. */
class HeldSocket {
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readyState = this.OPEN;
  readonly protocol = '';
  readonly url: string;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  static instances: HeldSocket[] = [];

  constructor(address: string | URL) {
    this.url = String(address);
    HeldSocket.instances.push(this);
  }
  send(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
  close(): void {
    this.readyState = this.CLOSING;
  }
  finishClose(): void {
    this.readyState = this.CLOSED;
    this.onclose?.(new Event('close'));
  }
}

const client = createClient('https://fixture.invalid', 'fixture-key', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  realtime: { transport: HeldSocket },
});
mock.module('@/lib/supabase/client', () => ({ createSupabaseBrowserClient: () => client }));
mock.module('@/components/organization/organization-context', () => ({
  useOrganization: () => ({ activeOrgId: 'organization-two' }),
}));
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    documentElement: { dataset: {} },
  }),
});
Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });

// Run the real provider's mount and cleanup effects. Isolated in a subprocess so these
// hook stand-ins cannot affect another test. The Supabase client and its channel are real.
const cleanups: (() => void)[] = [];
mock.module('react', () => ({
  ...React,
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  },
  useRef: <T,>(current: T) => ({ current }),
  useMemo: <T,>(calculate: () => T) => calculate(),
  useState: <T,>(initial: () => T) => [initial()],
}));

let opened = Promise.withResolvers<RealtimeChannel>();
const createChannel = client.channel.bind(client);
spyOn(client, 'channel').mockImplementation((name, options) => {
  const channel = createChannel(name, options);
  opened.resolve(channel);
  return channel;
});
const { RealtimeProvider } = await import('@/components/realtime/realtime-provider');

const { useKiLive } = await import('@/components/ki/use-ki-live');

function ChatFixture(): null {
  useKiLive({ threadId: 'thread-two', onEvent: () => undefined, onJoin: () => undefined });
  return null;
}

try {
  // The KI channel leaves with its page too. Exercise parent-before-child cleanup,
  // where that child can become the last channel of the shared browser client.
  for (const withChat of [false, true]) {
    opened = Promise.withResolvers<RealtimeChannel>();
    RealtimeProvider({ children: null });
    const previous = await opened.promise;
    assert.equal(client.realtime.isConnected(), true);
    const retiring = [previous];
    if (withChat) {
      opened = Promise.withResolvers<RealtimeChannel>();
      ChatFixture();
      retiring.push(await opened.promise);
    }
    const releases: ReturnType<RealtimeChannel['unsubscribe']>[] = [];
    for (const channel of retiring) {
      const unsubscribe = channel.unsubscribe.bind(channel);
      spyOn(channel, 'unsubscribe').mockImplementation((timeout) => {
        const released = unsubscribe(timeout);
        releases.push(released);
        return released;
      });
    }
    for (const cleanup of cleanups.splice(0)) cleanup();
    assert.equal(releases.length, retiring.length, 'unmount must unsubscribe every retired channel');
    await Promise.all(releases);
    assert.equal(client.getChannels().length, 0, 'retired channels are removed from the client');
    opened = Promise.withResolvers<RealtimeChannel>();
    RealtimeProvider({ children: null });
    const replacement = await opened.promise;
    assert.notEqual(replacement, previous);
    assert.equal(
      client.realtime.isConnected(),
      true,
      'the replacement must not subscribe on a closing socket',
    );
    assert.equal(HeldSocket.instances.length, 1, 'a remount reuses the shared socket');
    assert.equal(HeldSocket.instances[0]?.readyState, 1, 'the socket never enters CLOSING at the handoff');
    for (const cleanup of cleanups.splice(0)) cleanup();
  }
} finally {
  for (const cleanup of cleanups.splice(0)) cleanup();
  await client.removeAllChannels();
  for (const socket of HeldSocket.instances) socket.finishClose();
  await client.auth.stopAutoRefresh();
}
