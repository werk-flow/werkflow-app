import { FieldLiveOverview, CopyFieldAddress } from './field-live-overview';
import { formatBerlin, formatBerlinTime } from '@/lib/utils';
import type { EmployeeDispatchCard } from '@/lib/dispatch/types';

import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { KeyRound, MapPin, Navigation, Phone } from 'lucide-react';

import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { figureClass } from '@/components/ui/figure';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import type { FieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import { projectDetailHref } from '@/lib/jobs/routes';
import { contactCustomerLine } from './contact-customer-line';
import type { FieldSiteAccessSlots } from './field-site-access';
import { JOB_PRIORITY_LABELS } from '@/lib/jobs/types';

function formatSchedule(job: FieldWorkPackJob): string {
  if (!job.plannedDate) return 'Noch kein Termin geplant';
  const [year, month, day] = job.plannedDate.split('-');
  const time = job.plannedTime ? `, ${job.plannedTime.slice(0, 5)} Uhr` : '';
  return `${day}.${month}.${year}${time}`;
}

export function fieldVisit(
  job: FieldWorkPackJob,
  cards: readonly EmployeeDispatchCard[] | undefined,
  siteAccess: FieldSiteAccessSlots | undefined,
) {
  const phone = job.contactPhone ?? job.customerPhone;
  const schedule = fieldSchedule(job, cards);
  const name = job.contactName ?? job.customerName ?? 'Nicht hinterlegt';
  const customer = contactCustomerLine(job.contactName, job.customerName);
  return {
    schedule,
    place: fieldPlace(job, siteAccess),
    quick: (
      <>
        {job.siteAddress && (
          <Button asChild variant="outline" className="min-w-0 flex-1">
            <a href={routeHref(job.siteAddress)} aria-label={`Navigation zu ${job.siteAddress} öffnen`}>
              <Navigation />
              Route
            </a>
          </Button>
        )}
        {phone && (
          <Button asChild variant="outline" className="min-w-0 flex-1">
            <a
              href={phoneHref(phone)}
              aria-label={`${job.contactName ?? job.customerName ?? 'Kontakt'} anrufen`}
            >
              <Phone />
              Anrufen
            </a>
          </Button>
        )}
      </>
    ),
    contact: (
      <div data-testid="field-work-pack-contact" className="border-t pt-4">
        <p className="text-xs font-medium text-muted-foreground">{job.contactName ? 'Kontakt' : 'Kunde'}</p>
        <p className="mt-1 text-base font-semibold">{name}</p>
        {job.contactRole && <p>{job.contactRole}</p>}
        {customer && <p>{customer}</p>}
        {phone && (
          <Button variant="link" size="sm" flushStart asChild>
            <a href={phoneHref(phone)}>
              <Phone />
              {phone}
            </a>
          </Button>
        )}
        {job.jobNumber && (
          <div className="mt-4 hidden border-t pt-4 md:block">
            <p className="text-xs font-medium text-muted-foreground">Auftrag</p>
            <Button variant="link" size="choice" className="px-3" flushStart asChild>
              <a href="#auftrag">{job.jobNumber}</a>
            </Button>
          </div>
        )}
      </div>
    ),
    planning: (
      <div className="space-y-2 text-sm">
        <p className="flex flex-wrap gap-2">
          {cards && 'Termin: '}
          {cards?.length === 0 ? formatSchedule(job) : schedule}
        </p>
        {job.plannedWorkingMinutes ? <p>Geplant: {formatDuration(job.plannedWorkingMinutes)}</p> : null}
        {jobPriorityMark(job.priority, { label: `Priorität ${JOB_PRIORITY_LABELS[job.priority]}` })}
      </div>
    ),
  };
}

function fieldPlace(job: FieldWorkPackJob, siteAccess: FieldSiteAccessSlots | undefined) {
  return (
    <FieldLiveOverview>
      <div className="flex items-center gap-2">
        <MapPin aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          {job.siteAddress ?? 'Keine Adresse hinterlegt'}
          {job.siteName && <p className="text-muted-foreground">{job.siteName}</p>}
        </div>
        {job.siteAddress && <CopyFieldAddress address={job.siteAddress} compact />}
      </div>
      {(job.accessNotes || siteAccess) && (
        <div className="flex min-h-11 items-center gap-2 md:min-h-9">
          <KeyRound aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1 whitespace-pre-wrap">
            {job.accessNotes ? (
              <>
                <span className="sr-only">Zugang: </span>
                {job.accessNotes}
              </>
            ) : (
              'Zugang'
            )}
          </div>
          {siteAccess?.action}
        </div>
      )}
      {siteAccess?.readError}
    </FieldLiveOverview>
  );
}

function fieldSchedule(job: FieldWorkPackJob, cards: readonly EmployeeDispatchCard[] | undefined) {
  if (!cards) return 'Termin nicht verfügbar';
  if (cards.length > 1) return 'Mehrere Einsätze';
  const visit = cards[0];
  const date = visit ? (visit.startAt ?? visit.startDate) : job.plannedDate;
  if (!date) return 'Noch kein Termin geplant';
  const today = formatBerlin(date, 'date') === formatBerlin(new Date(), 'date');
  const start = visit ? visit.startAt && formatBerlinTime(visit.startAt) : job.plannedTime?.slice(0, 5);
  return (
    <>
      {today ? 'Heute' : formatBerlin(date, 'weekdayDate')}
      {visit?.startDate && !visit.startAt && ' (ganztägig)'}
      {start && (
        <span className={figureClass('entry')}>
          {start}
          {visit?.endAt && `–${formatBerlinTime(visit.endAt)}`}
        </span>
      )}
    </>
  );
}

/** What the job is called in the office, and the project it belongs to. */
export function fieldJobReference(fieldJob: FieldWorkPackJob) {
  return (
    <div id="auftrag" className="scroll-mt-28 space-y-2 text-sm">
      <p>Auftrag {fieldJob.jobNumber ?? 'Ohne Nummer'}</p>
      {fieldJob.sourceNumber && (
        <p>
          <span className="text-muted-foreground">Nummer im Altsystem:</span> {fieldJob.sourceNumber}
        </p>
      )}
      {fieldJob.project ? (
        <p>
          <span className="text-muted-foreground">Projekt:</span>{' '}
          <TextLink href={projectDetailHref(fieldJob.project)}>
            {fieldJob.project.name} · {fieldJob.project.projectNumber}
          </TextLink>
        </p>
      ) : (
        <p className="text-muted-foreground">Dieser Auftrag gehört zu keinem Projekt.</p>
      )}
      <p className="text-muted-foreground">
        Planung, Zeiterfassung, Material, Dokumente und Nachweise bleiben getrennte verbindliche Bereiche.
      </p>
    </div>
  );
}
