import { expect, spyOn, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActiveJobsProvider } from '@/components/active-jobs-provider';
import { RequestedOrganizationScope } from '@/components/organization/organization-context';
import * as liveView from '@/hooks/use-live-view';
import { shouldScheduleRealtimeRefresh } from '@/lib/realtime/events';

const job = 'aaaaaaaa-0000-0000-0000-000000000003';

test.each([
  ['start', 'time_sessions', 'INSERT', { id: 'session' }, false],
  ['unallocated start', 'time_segments', 'INSERT', { kind: 'work', job_id: null }, false],
  ['travel', 'time_segments', 'INSERT', { kind: 'travel', job_id: job }, false],
  ['callout', 'time_segments', 'INSERT', { kind: 'callout', job_id: job }, true],
  ['switch', 'time_segments', 'UPDATE', { kind: 'work', job_id: null }, true],
  ['switch', 'time_sessions', 'UPDATE', { id: 'session' }, true],
  ['switch to work', 'time_segments', 'INSERT', { kind: 'work', job_id: job }, true],
  ['switch to break', 'time_segments', 'INSERT', { kind: 'break', job_id: null }, false],
  ['end', 'time_segments', 'UPDATE', { kind: 'work', job_id: job }, true],
  ['end', 'time_sessions', 'UPDATE', { id: 'session', status: 'closed' }, true],
  ['legacy start', 'time_entries', 'INSERT', { job_id: null }, true],
  ['legacy edit', 'time_entries', 'UPDATE', { job_id: null }, true],
  ['job change', 'jobs', 'UPDATE', { id: job }, true],
  ['missing session', 'time_sessions', 'INSERT', {}, true],
  ['missing payload', 'time_segments', 'INSERT', null, true],
  ['invalid job', 'time_segments', 'INSERT', { kind: 'travel', job_id: 'unknown' }, true],
  ['missing job column', 'time_segments', 'INSERT', { kind: 'travel' }, true],
  ['missing kind', 'time_segments', 'INSERT', { job_id: null }, true],
  ['catch-up', 'time_sessions', 'UPDATE', null, true],
] as const)('%s: %s %s refreshes active jobs only when relevant', (_, table, eventType, row, expected) => {
  const view = spyOn(liveView, 'useLiveView');
  try {
    renderToStaticMarkup(
      <RequestedOrganizationScope organizationId="org">
        <ActiveJobsProvider>{null}</ActiveJobsProvider>
      </RequestedOrganizationScope>,
    );
    const subscription = view.mock.calls[0]?.[0];
    expect(subscription?.tables).toContain(table);
    const event = { table, eventType, new: row, old: null };
    expect(shouldScheduleRealtimeRefresh(event, subscription?.eventFilter)).toBe(expected);
  } finally {
    view.mockRestore();
  }
});
