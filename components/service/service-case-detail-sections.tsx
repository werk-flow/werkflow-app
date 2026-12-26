import Link from 'next/link';
import { ExternalLink, History, LinkIcon, MapPin, Phone, Wrench } from 'lucide-react';

import { WorkBillingPartiesSection } from '@/components/auftraege/shared/work-billing-parties-loaders';
import { FormPair } from '@/components/shared/form-pair';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { TextLink } from '@/components/ui/text-link';
import type { LiveViewState } from '@/hooks/use-live-view';
import {
  SERVICE_CASE_CHARGE_CONTEXT_LABELS,
  SERVICE_CASE_RELATION_LABELS,
  type ServiceCaseDetail,
} from '@/lib/service-cases/types';
import { caseContactLinks } from '@/lib/service-cases/contact-links';
import { formatBerlinDateTime } from '@/lib/utils';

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

function Assessment({ label, value }: { label: string; value: string | null }) {
  return (
    <dl>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap">{value || 'Nicht erfasst'}</dd>
    </dl>
  );
}

export function ServiceCaseTriage({ item }: CaseProps) {
  return (
    <>
      <FormPair>
        <Assessment
          label="Vorläufiger Kostenkontext"
          value={SERVICE_CASE_CHARGE_CONTEXT_LABELS[item.chargeContext]}
        />
        <Assessment label="Zugang und Hinweise vor Ort" value={item.accessInstructions} />
      </FormPair>
      <Assessment label="Interne Einschätzung" value={item.triageNote} />
      {item.resolutionNote && <Assessment label="Abschlussbegründung" value={item.resolutionNote} />}
      <p className="text-action text-muted-foreground">
        Diese Einordnung dient nur der Einsatzplanung. Sie ist keine rechtliche Gewährleistungs- oder
        endgültige Kostenentscheidung.
      </p>
    </>
  );
}

export function ServiceCaseJob({ item }: CaseProps) {
  return item.jobId ? (
    <TextLink href={`/auftraege/${encodeURIComponent(item.jobNumber ?? item.jobId)}`}>
      {item.jobNumber ?? 'Auftrag öffnen'} <ExternalLink aria-hidden className="inline size-4" />
    </TextLink>
  ) : (
    <>
      <p className="text-muted-foreground">
        Lege den Auftrag im bestehenden Auftragsbereich an und ordne ihn anschließend hier zu.
      </p>
      <Button asChild variant="outline">
        <Link href="/auftraege/neu">Auftrag anlegen</Link>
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
        title="Zusammenhänge"
        note="Duplikate und Folgefälle bleiben als eigene Vorgänge erhalten."
        action={{
          label: 'Verknüpfen',
          icon: LinkIcon,
          outline: true,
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
                  title: 'Noch keine verwandten Servicefälle.',
                  reason: 'Dieser Fall steht für sich.',
                  nextStep: 'Ist er ein Duplikat oder ein Folgefall, verbinde ihn über „Verknüpfen“.',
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
      <SectionTitle as="h2" icon={<History aria-hidden className="size-4" />} className="text-foreground">
        Verlauf
      </SectionTitle>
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
  live,
}: {
  item: Pick<ServiceCaseDetail, 'id' | 'clientId'>;
  live: Pick<LiveViewState<unknown>, 'isStale' | 'replace'>;
}) {
  return (
    <WorkBillingPartiesSection
      kind="service_case"
      id={item.id}
      workClientId={item.clientId}
      workStale={live.isStale ? { title: CASE_REFRESH_FAILED, onRetry: live.replace } : undefined}
      className="[&>section]:border-0 [&>section]:p-0 [&>section>dl]:grid-cols-1 [&>section>div]:flex-wrap"
    />
  );
}
