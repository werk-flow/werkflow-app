import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import type { ReactElement } from 'react';
import { CalendarClock, ExternalLink, History, LinkIcon, MapPin, Wrench } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import {
  SERVICE_CASE_CHARGE_CONTEXT_LABELS,
  SERVICE_CASE_RELATION_LABELS,
  type ServiceCaseDetail,
  type ServiceCaseDetailWorkspace,
} from '@/lib/service-cases/types';
import { formatBerlinDateTime } from '@/lib/utils';
import { Fact } from './fact';
import { WorkBillingPartiesSection } from '@/components/auftraege/shared/work-billing-parties-loaders';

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

export function ServiceCaseOriginSection({ item }: { item: ServiceCaseDetail }): ReactElement {
  return (
    <section className="rounded-lg border p-4 shadow-xs">
      <h2 className="text-base font-semibold">Ursprüngliche Kundenaussage</h2>
      <blockquote className="mt-3 whitespace-pre-wrap border-l-2 border-primary pl-3 text-sm">
        {item.originalStatement}
      </blockquote>
      {item.originalDetails && (
        <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{item.originalDetails}</p>
      )}
      {item.sourceRequestId && (
        <Link
          href={`/anfragen/${item.sourceRequestId}`}
          className={cn(
            'mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary-text hover:underline',
            PRESS_FEEDBACK_CLASS,
          )}
        >
          Ursprüngliche Anfrage öffnen
          <ExternalLink className="size-3" />
        </Link>
      )}
    </section>
  );
}

export function ServiceCaseTriageSection({ item }: { item: ServiceCaseDetail }): ReactElement {
  return (
    <section className="rounded-lg border p-4 shadow-xs">
      <h2 className="text-base font-semibold">Einschätzung</h2>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        <Fact
          label="Vorläufiger Kostenkontext"
          value={SERVICE_CASE_CHARGE_CONTEXT_LABELS[item.chargeContext]}
          keepLineBreaks
        />
        <Fact label="Zugang und Hinweise vor Ort" value={item.accessInstructions} keepLineBreaks />
        <Fact label="Interne Einschätzung" value={item.triageNote} className="sm:col-span-2" keepLineBreaks />
        {item.resolutionNote && (
          <Fact
            label="Abschlussbegründung"
            value={item.resolutionNote}
            className="sm:col-span-2"
            keepLineBreaks
          />
        )}
      </dl>
      <p className="mt-4 rounded-md bg-panel/50 px-3 py-2 text-xs text-muted-foreground">
        Diese Einordnung dient nur der Einsatzplanung. Sie ist keine rechtliche Gewährleistungs- oder
        endgültige Kostenentscheidung.
      </p>
    </section>
  );
}

export function ServiceCaseRelationsSection({
  workspace,
  isStale,
  busy,
  onLinkClick,
}: {
  workspace: ServiceCaseDetailWorkspace;
  isStale: boolean;
  busy: boolean;
  onLinkClick: () => void;
}): ReactElement {
  const item = workspace.serviceCase;
  return (
    <section className="rounded-lg border p-4 shadow-xs" data-testid="service-case-relations">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Zusammenhänge</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Duplikate und Folgefälle bleiben als eigene Vorgänge erhalten.
          </p>
        </div>
        <span className="flex items-center gap-2">
          <InlinePending active={busy} label="Änderungen werden übernommen" />
          <Button type="button" variant="outline" size="sm" onClick={onLinkClick} disabled={isStale}>
            <LinkIcon className="size-4" />
            Verknüpfen
          </Button>
        </span>
      </div>
      {item.relations.length ? (
        <div className="mt-3 space-y-2">
          {item.relations.map((relation) => (
            <ListRow key={relation.id} asChild interactive className="text-sm">
              <Link href={`/service/faelle/${relation.relatedCaseNumber}`}>
                <span className="min-w-0">
                  <span className="block font-medium">
                    {SERVICE_CASE_RELATION_LABELS[relation.relationType]} {relation.relatedCaseNumber}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {relation.relatedSummary} · {relation.reason}
                  </span>
                </span>
                <ExternalLink className="size-4 shrink-0" />
              </Link>
            </ListRow>
          ))}
        </div>
      ) : (
        <EmptyState
          size="compact"
          className="mt-3"
          title="Noch keine verwandten Servicefälle."
          reason="Dieser Fall steht für sich."
          nextStep="Ist er ein Duplikat oder ein Folgefall, verbinde ihn über „Verknüpfen“."
        />
      )}
    </section>
  );
}

export function ServiceCaseHistorySection({ item }: { item: ServiceCaseDetail }): ReactElement {
  return (
    <section className="rounded-lg border p-4 shadow-xs">
      <div className="flex items-center gap-2">
        <History className="size-4 text-muted-foreground" />
        <h2 className="text-base font-semibold">Verlauf</h2>
      </div>
      <div className="mt-4 divide-y">
        {item.events.map((event) => (
          <div key={event.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <span className="text-sm font-medium">{EVENT_LABELS[event.eventType]}</span>
              <time className="text-xs text-muted-foreground">{formatBerlinDateTime(event.recordedAt)}</time>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {event.actorName}
              {event.reason ? ` · ${event.reason}` : ''}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

type ServiceCaseSidebarItem = ServiceCaseDetailWorkspace['serviceCase'];

function ServiceCaseEquipmentCard({ item }: { item: ServiceCaseSidebarItem }): ReactElement {
  return (
    <section className="rounded-lg border p-4 shadow-xs">
      <h2 className="text-base font-semibold">Betroffene Anlagen</h2>
      {item.equipment.length ? (
        <div className="mt-3 space-y-2">
          {item.equipment.map((equipment) => (
            <ListRow key={equipment.id} asChild interactive className="text-sm">
              <Link href={`/service/anlagen/${equipment.equipmentNumber}`}>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{equipment.name}</span>
                  <span className="text-xs text-muted-foreground">{equipment.equipmentNumber}</span>
                </span>
                <Wrench className="size-4 shrink-0" />
              </Link>
            </ListRow>
          ))}
        </div>
      ) : (
        <EmptyState
          size="compact"
          className="mt-2"
          title="Noch keine Anlage zugeordnet."
          reason="Beim Erfassen wurde keine Anlage gewählt."
          nextStep="Ordne sie über „Bearbeiten“ zu, damit der Verlauf der Anlage vollständig bleibt."
        />
      )}
    </section>
  );
}

/** The linked job, or the way to create one in the job area. */
function ServiceCaseJobCard({ item }: { item: ServiceCaseSidebarItem }): ReactElement {
  return (
    <section className="rounded-lg border p-4 shadow-xs">
      <h2 className="text-base font-semibold">Operativer Auftrag</h2>
      {item.jobId ? (
        <Button asChild variant="outline" className="mt-3 w-full">
          <Link href={`/auftraege/${encodeURIComponent(item.jobNumber ?? item.jobId)}`}>
            {item.jobNumber ?? 'Auftrag öffnen'}
            <ExternalLink className="size-4" />
          </Link>
        </Button>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            Lege den Auftrag im bestehenden Auftragsbereich an und ordne ihn anschließend hier zu.
          </p>
          <Button asChild variant="outline" className="mt-3 w-full">
            <Link href="/auftraege/neu">Auftrag anlegen</Link>
          </Button>
        </>
      )}
    </section>
  );
}

export function ServiceCaseDetailSidebar({
  workspace,
  isStale,
  onFollowUpClick,
}: {
  workspace: ServiceCaseDetailWorkspace;
  isStale: boolean;
  onFollowUpClick: () => void;
}): ReactElement {
  const item = workspace.serviceCase;
  return (
    <div className="min-w-0 space-y-4">
      <section className="rounded-lg border p-4 shadow-xs">
        <h2 className="text-base font-semibold">Kunde & Einsatzort</h2>
        <Link
          href={`/kunden/${item.clientId}`}
          className={cn('mt-3 block font-medium text-primary-text hover:underline', PRESS_FEEDBACK_CLASS)}
        >
          {item.clientName}
        </Link>
        <p className="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
          <MapPin className="mt-0.5 size-4 shrink-0" />
          <span>
            {item.siteName}
            <br />
            {item.siteAddress}
          </span>
        </p>
        {item.contactName && <p className="mt-2 text-sm">Ansprechpartner: {item.contactName}</p>}
      </section>
      <WorkBillingPartiesSection kind="service_case" id={item.id} workClientId={item.clientId} />
      <ServiceCaseEquipmentCard item={item} />
      <ServiceCaseJobCard item={item} />
      <section className="rounded-lg border p-4 shadow-xs" data-testid="service-case-follow-up">
        <h2 className="text-base font-semibold">Nächster Schritt</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Plane eine Büro-, Gewährleistungs- oder Kundenrückfrage als bestehende Nachfassaktion.
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-3 w-full"
          onClick={onFollowUpClick}
          // eslint-disable-next-line ui/action-disabled-only-while-pending -- availability: no person can own a follow-up
          disabled={isStale || workspace.followUpOwners.length === 0}
        >
          <CalendarClock className="size-4" />
          Nachfassaktion anlegen
        </Button>
      </section>
    </div>
  );
}
