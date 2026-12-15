import { History } from 'lucide-react';

import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { formatBerlinDateTime as formatDateTime } from '@/lib/utils';
import { REQUEST_ATTACHED_LABEL } from '@/lib/requests/types';
import type { RequestEventEntry } from './request-detail-content';
import { SectionTitle } from '@/components/shared/section-title';
import { EmptyState } from '@/components/ui/empty-state';

const EVENT_LABELS: Record<string, string> = {
  created: 'Anfrage erfasst',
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

export function RequestHistoryCard({ events }: { events: RequestEventEntry[] }) {
  return (
    <div className="rounded-lg border bg-card p-4 sm:p-5">
      <SectionTitle as="h2" icon={<History className="size-4" />}>
        Verlauf
      </SectionTitle>
      {events.length === 0 ? (
        <EmptyState
          size="compact"
          className="mt-3"
          title="Noch keine Einträge."
          reason="Diese Anfrage wurde seit dem Erfassen nicht geändert."
          nextStep="Jede Änderung erscheint hier mit Zeit und Person."
        />
      ) : (
        <ul className="mt-3 space-y-2">
          {events.map((event) => (
            <li key={event.id} className="flex items-baseline gap-2 text-sm">
              <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                {formatDateTime(event.createdAt)}
              </span>
              <span>
                {EVENT_LABELS[event.eventType] ?? UNKNOWN_EVENT_LABEL}
                {event.actorName ? <span className="text-muted-foreground"> · {event.actorName}</span> : null}
                {event.viaAi ? <span className="text-muted-foreground"> · via {AI_PRODUCT_NAME}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
