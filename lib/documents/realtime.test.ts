import { expect, test } from 'bun:test';
import {
  normalizeRealtimeDeletion,
  shouldScheduleRealtimeRefresh,
  type RealtimeChangeEvent,
} from '@/lib/realtime/events';
import { isDocumentLinkRefreshEvent } from './realtime';

const organizationId = 'a1000000-0000-4000-8000-000000000001';

test('an organization-wide invoice draft deletion does not refresh document views', () => {
  const deletion = normalizeRealtimeDeletion(
    { organization_id: organizationId, table_name: 'invoices', row_id: organizationId },
    organizationId,
  );
  expect(deletion).not.toBeNull();
  if (!deletion) throw new Error('Expected the normalized invoice deletion notice');
  expect(shouldScheduleRealtimeRefresh(deletion, isDocumentLinkRefreshEvent)).toBe(false);
});

test('document changes, invoice row changes and catch-up still refresh document views', () => {
  const events: RealtimeChangeEvent[] = [
    { table: 'documents', eventType: 'DELETE', new: null, old: { id: organizationId } },
    { table: 'invoices', eventType: 'INSERT', new: { id: organizationId }, old: null },
    { table: 'invoices', eventType: 'UPDATE', new: { id: organizationId }, old: { id: organizationId } },
    { table: 'invoices', eventType: 'UPDATE', new: null, old: null },
  ];
  for (const event of events)
    expect(shouldScheduleRealtimeRefresh(event, isDocumentLinkRefreshEvent)).toBe(true);
});
