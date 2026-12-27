import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createLiveReads } from '@/lib/realtime/live-reads';
import type { UseLiveViewOptions } from '@/hooks/use-live-view';
import { shouldScheduleRealtimeRefresh, type RealtimeChangeEvent } from '@/lib/realtime/events';
import type { TimeCorrectionRequest } from '@/lib/time-corrections/types';

// Drive the approval view's filter and real read coordinator without a clock or debounce.
export async function checkApprovalRefresh(cards: TimeCorrectionRequest[]): Promise<void> {
  const views: UseLiveViewOptions<unknown>[] = [];
  let requests: TimeCorrectionRequest[] = [];
  let reads = 0;
  let delay = Promise.resolve();
  mock.module('@/hooks/use-live-view', () => ({
    useLiveView: (options: UseLiveViewOptions<unknown>) => {
      views.push(options);
      return { isLoading: true };
    },
  }));
  mock.module('@/lib/data/background-read-client', () => ({
    readInBackground: async () => {
      reads++;
      await delay;
      return { success: true, requests };
    },
  }));
  mock.module('@/components/ui/banner', () => ({ useBanner: () => ({}), useOptionalBanner: () => null }));
  mock.module('next/navigation', () => ({ useRouter: () => assert.fail('Unexpected navigation') }));
  const { TimeCorrectionRequests } = await import('@/components/zeiterfassung/time-correction-requests');
  renderToStaticMarkup(<TimeCorrectionRequests organizationId="org" mode="approvals" />);
  const [view] = views;
  assert.ok(view);
  let hold = false;
  const live = createLiveReads({
    read: (signal, onlyEvents) => view.read({ signal, invalidatedAt: 0, onlyEvents }),
    readKey: () => 'approvals',
    reading: () => {},
    commit: (result) => result.onCommit?.(),
    fail: (error) => assert.fail(String(error)),
    holdEventResult: () => hold,
    holdFollowUp: () => false,
  });
  const emit = (table: RealtimeChangeEvent['table']) => {
    const event: RealtimeChangeEvent = { table, eventType: 'UPDATE', new: { id: 'row' }, old: null };
    if (view.tables.includes(table) && shouldScheduleRealtimeRefresh(event, view.eventFilter)) {
      return live.request('event');
    }
    return Promise.resolve();
  };
  await emit('time_entries');
  assert.equal(reads, 1, 'events pass before the first commit');
  await emit('time_entries');
  await emit('time_segments');
  assert.equal(reads, 1, 'an empty approvals list ignores recorded time');
  requests = cards;
  const first = Promise.withResolvers<void>();
  delay = first.promise;
  const arriving = emit('time_correction_requests');
  const pause = emit('time_segments');
  assert.equal(reads, 2, 'the first correction is still loading');
  delay = Promise.resolve();
  first.resolve();
  await Promise.all([arriving, pause]);
  assert.equal(reads, 3, 'a break during the first correction read queues one follow-up');
  await emit('time_entries');
  assert.equal(reads, 4, 'a card with an end held by a break reads once');
  requests = cards.filter(
    (request) => request.revision.beforeSnapshot.facts.at(-1)?.entryType === 'clock_out',
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.activities.before[0]?.times, '12:30–16:00');
  assert.equal(requests[0]?.activities.proposed[0]?.times, '12:30–16:15');
  await emit('time_correction_requests');
  await emit('time_entries');
  assert.equal(reads, 5, 'a card with an explicit end needs no recorded time');
  requests = cards;
  hold = true;
  await emit('time_correction_requests');
  hold = false;
  await emit('time_entries');
  assert.equal(reads, 6, 'a discarded result cannot change the filter');
}
