'use client';

import { EmptyState } from '@/components/ui/empty-state';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { PageTabs } from '@/components/ui/page-tabs';
import { TextLink } from '@/components/ui/text-link';
import { Button } from '@/components/ui/button';
import { PlainButton } from '@/components/ui/plain-button';
import type { TimelineItem } from '@/lib/customer-relationships/types';
import type { TimelineFilter } from './use-customer-timeline';
import type { FollowUpSource } from './use-follow-up-editor';
import { formatBerlin, formatBerlinTime } from '@/lib/utils';

const TIMELINE_LABELS: Record<TimelineItem['kind'], string> = {
  customer_created: 'Kunde angelegt',
  contact_created: 'Ansprechpartner angelegt',
  site_created: 'Einsatzort angelegt',
  request_received: 'Anfrage eingegangen',
  request_event: 'Anfrage aktualisiert',
  request_closed: 'Anfrage abgeschlossen',
  request_converted: 'Anfrage in Arbeit überführt',
  job_created: 'Auftrag angelegt',
  project_created: 'Projekt angelegt',
  document_linked: 'Dokument verknüpft',
  follow_up_event: 'Nachfassaktion geändert',
  communication_preference_event: 'Kontaktvorgabe geändert',
  master_data_event: 'Stammdaten geändert',
};

/** The loading view shows the same strip. */
export const TIMELINE_FILTERS: { value: TimelineFilter; label: string }[] = [
  { value: 'all', label: 'Alle' },
  { value: 'work', label: 'Arbeit' },
  { value: 'documents', label: 'Dokumente' },
  { value: 'internal', label: 'Intern' },
];

function sourceForTimelineItem(item: TimelineItem): FollowUpSource | null {
  if (item.kind === 'contact_created') {
    return { type: 'contact', id: item.sourceId, label: item.reference };
  }
  if (item.kind === 'site_created') {
    return { type: 'site', id: item.sourceId, label: item.reference };
  }
  if (
    item.kind === 'request_received' ||
    item.kind === 'request_closed' ||
    item.kind === 'request_converted'
  ) {
    return { type: 'request', id: item.sourceId, label: item.reference };
  }
  if (item.kind === 'job_created') {
    return { type: 'job', id: item.sourceId, label: item.reference };
  }
  if (item.kind === 'project_created') {
    return { type: 'project', id: item.sourceId, label: item.reference };
  }
  return null;
}

interface CustomerTimelineSectionProps {
  visibleTimeline: TimelineItem[];
  timelineFilter: TimelineFilter;
  /** Set while older entries exist on the server. */
  olderTimelineCursor: string | null;
  isPending: boolean;
  onTimelineFilterChange: (filter: TimelineFilter) => void;
  onLoadOlder: (cursor: string) => void;
  onFollowUp: (source: FollowUpSource) => void;
}

function CustomerTimelineEmpty({ filtered, onReset }: { filtered: boolean; onReset: () => void }) {
  return filtered ? (
    <EmptyState
      size="compact"
      title="Keine Einträge gefunden."
      reason="Zu diesem Filter passt kein Eintrag."
      resetLabel="Alle Einträge zeigen"
      onReset={onReset}
    />
  ) : (
    <EmptyState
      size="compact"
      title="Noch keine Einträge."
      reason="Zu diesem Kunden ist noch nichts festgehalten."
      nextStep="Anfragen, Aufträge und Notizen erscheinen hier von selbst."
    />
  );
}

export function CustomerTimelineSection(props: CustomerTimelineSectionProps) {
  const { timelineFilter, onTimelineFilterChange } = props;
  const { entries, loadOlder } = renderTimeline(props);
  return (
    <Section
      title="Kundenhistorie"
      state={{
        kind: 'ready',
        content: (
          <PageTabs
            label="Kundenhistorie filtern"
            items={TIMELINE_FILTERS}
            value={timelineFilter}
            onChange={onTimelineFilterChange}
            panel={{
              kind: 'ready',
              content: (
                <div className="grid justify-items-start gap-3">
                  {entries.length === 0 ? (
                    <CustomerTimelineEmpty
                      filtered={timelineFilter !== 'all'}
                      onReset={() => onTimelineFilterChange('all')}
                    />
                  ) : (
                    <ol className="w-full divide-y border-b" data-testid="customer-timeline">
                      {entries}
                    </ol>
                  )}
                  {loadOlder}
                </div>
              ),
            }}
          />
        ),
      }}
    />
  );
}

function renderTimeline({
  visibleTimeline,
  timelineFilter,
  olderTimelineCursor,
  isPending,
  onLoadOlder,
  onFollowUp,
}: CustomerTimelineSectionProps) {
  return {
    entries: visibleTimeline.map((item) => (
      <CustomerTimelineEntry key={item.stableKey} item={item} onFollowUp={onFollowUp} />
    )),
    loadOlder: olderTimelineCursor && (
      <div className="space-y-2">
        {timelineFilter !== 'all' && (
          <p className="text-action text-muted-foreground">
            Der Filter gilt für die bisher geladenen Einträge. Lade ältere Einträge, um weiter zurückzusuchen.
          </p>
        )}
        <Button
          pending={isPending}
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={() => onLoadOlder(olderTimelineCursor)}
        >
          Ältere Einträge laden
        </Button>
      </div>
    ),
  };
}

/** One history entry with its source link and its follow-up action. */
function CustomerTimelineEntry({
  item,
  onFollowUp,
}: {
  item: TimelineItem;
  onFollowUp: (source: FollowUpSource) => void;
}) {
  const followUpSource = sourceForTimelineItem(item);
  return (
    <li data-timeline-key={item.stableKey}>
      <RecordRow
        kind="history"
        date={formatBerlin(item.occurredAt, 'date')}
        time={formatBerlinTime(item.occurredAt)}
        dateTime={item.occurredAt}
      >
        <p>
          <span className="font-semibold">{TIMELINE_LABELS[item.kind]}</span> · <span>{item.reference}</span>
        </p>
        <div className="mt-0.5 grid gap-0.5 text-muted-foreground">
          {item.detail && <p>{item.detail}</p>}
          <p>
            {item.actorName ?? 'Nicht erfasst'}
            {item.currentStateOnly ? ' · aktueller Quelldatensatz' : ''}
          </p>
          <div className="flex flex-wrap gap-x-4">
            {item.sourceHref && item.sourceAvailable ? (
              <TextLink href={item.sourceHref}>Quelle öffnen</TextLink>
            ) : (
              <span>Quelle nicht mehr verfügbar</span>
            )}
            {followUpSource && (
              <PlainButton
                type="button"
                className="text-primary-text underline underline-offset-2"
                onClick={() => onFollowUp(followUpSource)}
              >
                Hierzu nachfassen
              </PlainButton>
            )}
          </div>
        </div>
      </RecordRow>
    </li>
  );
}
