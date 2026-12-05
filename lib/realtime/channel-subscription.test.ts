import { setImmediate } from 'node:timers/promises';
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { startRealtimeSubscription } from './channel-subscription';
import { createListenerRegistry } from './listener-registry';

const CONFIRMATION_DEADLINE_MS = 5_000;

class FakeChannel {
  private onSystem?: (payload: unknown) => void;
  private onStatus?: (status: string) => void;

  on(_event: 'system', _filter: Record<string, never>, callback: (payload: unknown) => void): void {
    this.onSystem = callback;
  }

  subscribe(callback: (status: string) => void): void {
    this.onStatus = callback;
  }

  unsubscribe = jest.fn(async (): Promise<'ok'> => 'ok');

  status(status: 'SUBSCRIBED' | 'CLOSED'): void {
    this.onStatus?.(status);
  }

  postgres(status: 'ok' | 'error'): void {
    this.onSystem?.({ extension: 'postgres_changes', status });
  }
}

function mountSubscription() {
  const registry = createListenerRegistry();
  const dataset: DOMStringMap = {};
  const catchUp = jest.fn();
  const first = new FakeChannel();
  const second = new FakeChannel();
  let routeConfirmation: ((topic: string) => void) | undefined;
  const open = jest.fn((topic: string) => {
    const channel = routeConfirmation ? second : first;
    routeConfirmation = (messageTopic) => {
      if (messageTopic === topic) channel.postgres('ok');
    };
    return channel;
  });
  registry.subscribe('jobs', catchUp);
  const stop = startRealtimeSubscription({
    topicPrefix: 'org-example',
    open,
    disconnectIfIdle: () => {},
    registry,
    dataset,
  });
  first.status('SUBSCRIBED');
  const receiveConfirmation = (topic: string) => routeConfirmation?.(topic);
  return { first, second, stop, open, catchUp, dataset, receiveConfirmation };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

// Tier 2 for the provider's recovery when a joined channel never confirms.
test('a join without database confirmation catches up and replaces the channel at the deadline', async () => {
  const { first, second, stop, open, catchUp, dataset, receiveConfirmation } = mountSubscription();
  try {
    const [firstTopic] = open.mock.calls[0] ?? [];
    if (!firstTopic) throw new Error('The initial subscription did not open a topic');
    jest.advanceTimersByTime(CONFIRMATION_DEADLINE_MS - 1);
    expect(catchUp).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    expect(catchUp).toHaveBeenCalledTimes(1);
    expect(first.unsubscribe).toHaveBeenCalledTimes(1);
    expect(dataset.realtimePostgresState).toBe('error');
    await setImmediate();
    expect(open).toHaveBeenCalledTimes(2);

    first.postgres('ok');
    expect(catchUp).toHaveBeenCalledTimes(1);
    second.status('SUBSCRIBED');
    receiveConfirmation(firstTopic);
    expect(dataset.realtimePostgresState).toBe('error');
    expect(jest.getTimerCount()).toBe(1);
    second.postgres('ok');
    expect(catchUp).toHaveBeenCalledTimes(2);
    expect(dataset.realtimePostgresState).toBe('ready');
  } finally {
    stop();
  }
});

test('database confirmation cancels the watchdog and performs only the readiness catch-up', () => {
  const { first, stop, open, catchUp } = mountSubscription();
  try {
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(CONFIRMATION_DEADLINE_MS - 1);
    first.postgres('ok');
    expect(jest.getTimerCount()).toBe(0);
    expect(catchUp).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    expect(catchUp).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  } finally {
    stop();
  }
});

test('unmount cancels the pending watchdog before it can read or reconnect', () => {
  const { first, stop, open, catchUp, dataset } = mountSubscription();
  const pendingBeforeUnmount = jest.getTimerCount();
  stop();

  expect(pendingBeforeUnmount).toBe(1);
  expect(jest.getTimerCount()).toBe(0);
  jest.advanceTimersByTime(CONFIRMATION_DEADLINE_MS);
  expect(catchUp).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledTimes(1);
  expect(first.unsubscribe).toHaveBeenCalledTimes(1);
  expect(dataset).toEqual({});
});

test('closing a joined channel cancels the watchdog and a subsequent join can start it again', () => {
  const { first, stop, open, catchUp } = mountSubscription();
  try {
    expect(jest.getTimerCount()).toBe(1);
    first.status('CLOSED');
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(CONFIRMATION_DEADLINE_MS);
    expect(catchUp).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);

    first.status('SUBSCRIBED');
    expect(jest.getTimerCount()).toBe(1);
    first.postgres('ok');
    expect(catchUp).toHaveBeenCalledTimes(1);
  } finally {
    stop();
  }
});

test('an explicit database error clears the watchdog and uses the same recovery', async () => {
  const { first, stop, open, catchUp } = mountSubscription();
  try {
    expect(jest.getTimerCount()).toBe(1);
    first.postgres('error');
    expect(jest.getTimerCount()).toBe(0);
    expect(catchUp).toHaveBeenCalledTimes(1);
    expect(first.unsubscribe).toHaveBeenCalledTimes(1);
    await setImmediate();
    expect(open).toHaveBeenCalledTimes(2);
  } finally {
    stop();
  }
});

test('unmount during channel removal prevents a replacement after removal finishes', async () => {
  const { first, stop, open, catchUp } = mountSubscription();
  const leaving = Promise.withResolvers<'ok'>();
  first.unsubscribe.mockReturnValueOnce(leaving.promise);

  jest.advanceTimersByTime(CONFIRMATION_DEADLINE_MS);
  expect(catchUp).toHaveBeenCalledTimes(1);
  expect(first.unsubscribe).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(1);
  stop();
  leaving.resolve('ok');
  await setImmediate();

  expect(open).toHaveBeenCalledTimes(1);
  expect(first.unsubscribe).toHaveBeenCalledTimes(1);
});

test('a repeated database error queues one retry and no second fallback read', async () => {
  const { second, stop, open, catchUp } = mountSubscription();
  try {
    jest.advanceTimersByTime(CONFIRMATION_DEADLINE_MS);
    await setImmediate();
    expect(open).toHaveBeenCalledTimes(2);
    second.status('SUBSCRIBED');
    second.postgres('error');
    await setImmediate();

    expect(catchUp).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(1);
  } finally {
    stop();
  }
  expect(jest.getTimerCount()).toBe(0);
});
