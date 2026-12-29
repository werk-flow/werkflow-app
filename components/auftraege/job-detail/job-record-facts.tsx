import type { ProjectOfficeFacts } from '@/lib/projects/project-office-facts';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { NO_CLIENT, NO_PROJECT } from './job-record-labels';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { FactLine } from '@/components/shared/fact-line';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import { formatSiteAddress } from '@/lib/clients/types';
import { KeyRound, MapPin, Phone, UserRound } from 'lucide-react';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { TextLink } from '@/components/ui/text-link';
import { CLIENT_TYPE_LABELS, type JobWithDetails } from '@/lib/jobs/types';
import { phoneHref } from '@/lib/ui/contact-links';

function jobRelationFact(title: string, children: ReactNode) {
  const content = <div className="space-y-1 text-action wrap-anywhere">{children}</div>;
  return <Section title={title} density="fact" state={{ kind: 'ready', content }} />;
}

function phoneLine(phone: string) {
  return (
    <FactLine compactIcon className="mt-1" icon={Phone} name="Telefon">
      <a
        href={phoneHref(phone)}
        className={cn(
          'rounded-sm font-medium tabular-nums text-primary-text underline-offset-4 hover:underline focus-control',
          PRESS_FEEDBACK_CLASS,
        )}
      >
        {phone}
      </a>
    </FactLine>
  );
}

export function JobRelations({
  job,
  onClient,
}: {
  job: Pick<JobWithDetails, 'client'> & Partial<NonNullable<ProjectOfficeFacts['location']>>;
  onClient: () => void;
}) {
  const { client, contact, site } = job;
  return (
    <div className="grid gap-5.5">
      {jobRelationFact(
        'Kunde',
        <>
          {client ? (
            <>
              <Link
                href={`/kunden/${client.id}`}
                className={cn(
                  'rounded-sm text-base font-semibold wrap-anywhere text-foreground underline-offset-4 hover:underline focus-control',
                  PRESS_FEEDBACK_CLASS,
                )}
              >
                {client.name}
              </Link>
              <p className="text-muted-foreground">{CLIENT_TYPE_LABELS[client.clientType]}</p>
              {client.email && <p>{client.email}</p>}
              {client.phone && client.phone !== contact?.phone && phoneLine(client.phone)}
            </>
          ) : (
            <Button type="button" variant="outline" onClick={onClient}>
              {NO_CLIENT}
            </Button>
          )}
          {contact && (
            <>
              <FactLine compactIcon icon={UserRound}>
                {contact.name}
                {contact.role ? ' (' + contact.role + ')' : ''}
              </FactLine>
              {contact.phone && phoneLine(contact.phone)}
            </>
          )}
        </>,
      )}
      {site &&
        jobRelationFact(
          'Einsatzort',
          <>
            <p>{site.name}</p>
            {formatSiteAddress(site) && (
              <FactLine compactIcon icon={MapPin}>
                {formatSiteAddress(site)}
              </FactLine>
            )}
            {site.accessNotes && (
              <FactLine compactIcon icon={KeyRound}>
                Zugang: {site.accessNotes}
              </FactLine>
            )}
          </>,
        )}
    </div>
  );
}

export function JobProjectFact({
  project,
  onProject,
}: {
  project: JobWithDetails['project'];
  onProject: () => void;
}) {
  return jobRelationFact(
    'Projekt',
    project?.projectNumber ? (
      <>
        <TextLink
          href={`/auftraege/projekt/${encodeURIComponent(project.projectNumber)}`}
          className="press-link font-semibold"
        >
          {project.name}
        </TextLink>
        <p className="text-muted-foreground">{project.projectNumber}</p>
      </>
    ) : (
      <Button type="button" variant="outline" onClick={onProject}>
        {NO_PROJECT}
      </Button>
    ),
  );
}

export type ProjectLead = { name: string | null } | 'failed';

export function ProjectLeadFact({ projectId, lead }: { projectId: string; lead: ProjectLead }) {
  useRealtimeRouterRefresh({ tables: ['work_leads'] });
  const { shown, stale } = useGroupRead(lead === 'failed' ? null : lead, projectId);
  if (!shown) return <RegionLoadError title="Die Projektleitung konnte nicht geladen werden" />;
  return (
    <StaleRegion {...stale}>
      {shown.name === null ? (
        <EmptyState
          size="compact"
          title="Keine Projektleitung."
          reason="Für dieses Projekt ist gerade niemand benannt."
          nextStep="Öffne das Projekt, um die Leitung zu benennen."
        />
      ) : (
        <p className="text-action wrap-anywhere">{shown.name}</p>
      )}
    </StaleRegion>
  );
}
