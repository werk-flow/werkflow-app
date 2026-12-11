import type { RealtimeChangeEvent } from '@/lib/realtime/events';

/** A draft's deletion cannot change an issued original; its notice also reaches field workers. */
export function isDocumentLinkRefreshEvent(event: RealtimeChangeEvent): boolean {
  return event.table !== 'invoices' || event.eventType !== 'DELETE';
}
