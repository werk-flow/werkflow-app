import { RecordRow } from '@/components/shared/record-rows';
import { EmptyState } from '@/components/ui/empty-state';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { formatBerlinTime, formatGermanDate } from '@/lib/utils';
import { REQUEST_ATTACHED_LABEL } from '@/lib/requests/types';
import type { RequestEventEntry } from './request-detail-content';

const EVENT_LABELS: Record<string, string> = {
  created: 'Anfrage erfasst',
  sent_by_customer: 'Vom Kunden geschickt',
  updated: 'Anfrage bearbeitet',
  status_changed: 'Status geändert',
  matched: 'Kunde zugeordnet',
  promoted: 'Als neuer Kunde angelegt',
  converted_to_service_case: 'Als Servicefall übernommen',
  converted: 'Umgewandelt',
  attached: REQUEST_ATTACHED_LABEL,
  closed: 'Geschlossen',
  reopened: 'Wieder geöffnet',
};

// `event_type` is free text; an event without a label reads as a neutral
// entry, never as its code.
const UNKNOWN_EVENT_LABEL = 'Änderung dokumentiert';

/** Every change, newest first, with its time and the person who made it. */
export function RequestHistoryCard({ events }: { events: readonly RequestEventEntry[] }) {
  if (events.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Einträge."
        reason="Diese Anfrage wurde seit dem Erfassen nicht geändert."
        nextStep="Jede Änderung erscheint hier mit Zeit und Person."
      />
    );
  return (
    <ol className="divide-y">
      {events.map((event) => (
        <li key={event.id}>
          <RecordRow kind="history" date={formatGermanDate(event.createdAt)}>
            {[
              EVENT_LABELS[event.eventType] ?? UNKNOWN_EVENT_LABEL,
              event.actorName,
              `${formatBerlinTime(event.createdAt)}\u00a0Uhr`,
              event.viaAi && `via ${AI_PRODUCT_NAME}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </RecordRow>
        </li>
      ))}
    </ol>
  );
}

/** The rows while the page loads. A request always has the entry of its creation. */
export function RequestHistorySkeleton() {
  return (
    <div className="divide-y">
      {Array.from({ length: 2 }, (_, index) => (
        <RecordRow key={index} loading kind="history" date="">
          {null}
        </RecordRow>
      ))}
    </div>
  );
}
