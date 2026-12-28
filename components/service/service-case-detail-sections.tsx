import Link from 'next/link';
import { ExternalLink, MapPin, Phone, Wrench } from 'lucide-react';

import { BareWorkBillingPartiesSection } from '@/components/auftraege/shared/work-billing-parties-bare-loader';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { TextLink } from '@/components/ui/text-link';
import {
  SERVICE_CASE_CHARGE_CONTEXT_LABELS,
  SERVICE_CASE_RELATION_LABELS,
  type ServiceCaseDetail,
} from '@/lib/service-cases/types';
import { caseContactLinks } from '@/lib/service-cases/contact-links';
import { formatBerlinDateTime } from '@/lib/utils';
import {
  Assessment,
  AssessmentFrame,
  CaseHistoryTitle,
  linkRelation,
  newJobLabel,
  newJobNote,
  noRelations,
  relationsHeading,
} from './service-case-record';

const EVENT_LABELS: Readonly<Record<ServiceCaseDetail['events'][number]['eventType'], string>> = {
  created: 'Servicefall erfasst',
  triage_updated: 'Einschätzung geändert',
  status_changed: 'Status geändert',
  job_linked: 'Auftrag verknüpft',
  job_unlinked: 'Auftragsverknüpfung entfernt',
  equipment_links_updated: 'Betroffene Anlagen geändert',
  relation_linked: 'Zusammenhang verknüpft',
  evidence_linked: 'Arbeitsnachweis verknüpft',
  document_linked: 'Dokument verknüpft',
  document_unlinked: 'Dokumentverknüpfung entfernt',
};

type CaseProps = { item: ServiceCaseDetail };
const NOT_RECORDED = 'Nicht erfasst';

export function ServiceCaseOrigin({ item }: CaseProps) {
  return (
    <>
      <blockquote className="whitespace-pre-wrap">{item.originalStatement}</blockquote>
      {item.originalDetails && (
        <p className="whitespace-pre-wrap text-muted-foreground">{item.originalDetails}</p>
      )}
      {item.sourceRequestId && (
        <TextLink href={`/anfragen/${item.sourceRequestId}`}>
          Ursprüngliche Anfrage öffnen <ExternalLink aria-hidden className="inline size-4" />
        </TextLink>
      )}
    </>
  );
}

export function ServiceCaseTriage({ item }: CaseProps) {
  return (
    <AssessmentFrame
      charge={SERVICE_CASE_CHARGE_CONTEXT_LABELS[item.chargeContext]}
      access={item.accessInstructions || NOT_RECORDED}
      triage={item.triageNote || NOT_RECORDED}
    >
      {item.resolutionNote && <Assessment label="Abschlussbegründung">{item.resolutionNote}</Assessment>}
    </AssessmentFrame>
  );
}

export function ServiceCaseJob({ item }: CaseProps) {
  return item.jobId ? (
    <TextLink href={`/auftraege/${encodeURIComponent(item.jobNumber ?? item.jobId)}`}>
      {item.jobNumber ?? 'Auftrag öffnen'} <ExternalLink aria-hidden className="inline size-4" />
    </TextLink>
  ) : (
    <>
      <p className="text-muted-foreground">{newJobNote}</p>
      <Button asChild variant="outline">
        <Link href="/auftraege/neu">{newJobLabel}</Link>
      </Button>
    </>
  );
}

export function ServiceCaseRelationsSection({
  item,
  isStale,
  busy,
  onLinkClick,
}: CaseProps & {
  isStale: boolean;
  busy: boolean;
  onLinkClick: () => void;
}) {
  return (
    <div data-testid="service-case-relations">
      <Section
        {...relationsHeading}
        action={{
          ...linkRelation,
          onClick: onLinkClick,
          disabled: isStale,
          pending: busy,
        }}
        state={
          item.relations.length
            ? {
                kind: 'ready',
                content: (
                  <div className="divide-y">
                    {item.relations.map((relation) => (
                      <ListRow key={relation.id} asChild interactive variant="record">
                        <Link
                          href={`/service/faelle/${encodeURIComponent(relation.relatedCaseNumber)}`}
                          className="block"
                        >
                          <span className="font-semibold">
                            {SERVICE_CASE_RELATION_LABELS[relation.relationType]} {relation.relatedCaseNumber}
                          </span>{' '}
                          <ExternalLink aria-hidden className="inline size-4" />
                          <span className="block whitespace-pre-wrap text-action text-muted-foreground">
                            {relation.relatedSummary} · {relation.reason}
                          </span>
                        </Link>
                      </ListRow>
                    ))}
                  </div>
                ),
              }
            : {
                kind: 'empty',
                empty: {
                  size: 'compact',
                  ...noRelations,
                },
              }
        }
      />
    </div>
  );
}

export function ServiceCaseHistory({ item }: CaseProps) {
  return (
    <>
      <CaseHistoryTitle />
      <div className="divide-y">
        {item.events.map((event) => (
          <RecordRow key={event.id} kind="history" date={formatBerlinDateTime(event.recordedAt)}>
            <span className="font-medium">{EVENT_LABELS[event.eventType]}</span> · {event.actorName}
            {event.reason && (
              <span className="block whitespace-pre-wrap text-muted-foreground">{event.reason}</span>
            )}
          </RecordRow>
        ))}
      </div>
    </>
  );
}

export function ServiceCaseEquipment({ item }: CaseProps) {
  return item.equipment.length ? (
    <div className="divide-y">
      {item.equipment.map((equipment) => (
        <ListRow key={equipment.id} asChild interactive variant="record">
          <Link href={`/service/anlagen/${encodeURIComponent(equipment.equipmentNumber)}`} className="block">
            <Wrench aria-hidden className="inline size-4" /> {equipment.name}
            <span className="block text-xs text-muted-foreground">{equipment.equipmentNumber}</span>
          </Link>
        </ListRow>
      ))}
    </div>
  ) : (
    <EmptyState
      size="compact"
      title="Noch keine Anlage zugeordnet."
      reason="Beim Erfassen wurde keine Anlage gewählt."
      nextStep="Ordne sie über „Bearbeiten“ zu, damit der Verlauf der Anlage vollständig bleibt."
    />
  );
}

export function ServiceCaseCustomer({ item, isStale }: CaseProps & { isStale: boolean }) {
  const { phone, route } = caseContactLinks(item, isStale);
  return (
    <>
      <TextLink className="font-semibold" href={`/kunden/${item.clientId}`}>
        {item.clientName}
      </TextLink>
      <p>
        <MapPin aria-hidden className="inline size-4" /> {item.siteName}
        <br />
        {route ? <TextLink href={route}>{item.siteAddress}</TextLink> : item.siteAddress}
      </p>
      {item.contactName && <p>Ansprechpartner: {item.contactName}</p>}
      {phone ? (
        <TextLink href={phone}>
          <Phone aria-hidden className="inline size-4" /> {item.contactPhone}
        </TextLink>
      ) : (
        item.contactPhone
      )}
    </>
  );
}

export const CASE_REFRESH_FAILED = 'Der Servicefall konnte nicht aktualisiert werden';

// At desktop widths a case keeps the parties in the narrow facts column.
// Keep the independent read, edit dialog and full earlier-version history.
export function ServiceCaseBilling({
  item,
  retryStale,
}: {
  item: Pick<ServiceCaseDetail, 'id' | 'clientId'>;
  retryStale: (() => Promise<void>) | undefined;
}) {
  return (
    <BareWorkBillingPartiesSection
      kind="service_case"
      id={item.id}
      workClientId={item.clientId}
      workStale={retryStale ? { title: CASE_REFRESH_FAILED, onRetry: retryStale } : undefined}
      bare
    />
  );
}
