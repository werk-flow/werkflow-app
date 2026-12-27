import { FieldLiveOverview, CopyFieldAddress } from './field-live-overview';
import { formatBerlin, formatBerlinTime } from '@/lib/utils';
import type { EmployeeDispatchCard } from '@/lib/dispatch/types';

import { formatDuration } from '@/lib/time-tracking/helpers';
import { CalendarClock, KeyRound, MapPin, Navigation, Phone, UserRound } from 'lucide-react';
import { type ReactElement } from 'react';

import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { figureClass } from '@/components/ui/figure';
import { Button } from '@/components/ui/button';
import type { FieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import { contactCustomerLine } from './contact-customer-line';
import type { FieldSiteAccessSlots } from './field-site-access';
import { JOB_PRIORITY_LABELS } from '@/lib/jobs/types';

function formatSchedule(job: FieldWorkPackJob): string {
  if (!job.plannedDate) return 'Noch kein Termin geplant';
  const [year, month, day] = job.plannedDate.split('-');
  const time = job.plannedTime ? `, ${job.plannedTime.slice(0, 5)} Uhr` : '';
  return `${day}.${month}.${year}${time}`;
}

function formatDurationOrNull(minutes: number | null): string | null {
  return minutes ? formatDuration(minutes) : null;
}

export function FieldWorkPackOverview({
  job,
  siteAccess,
}: {
  job: FieldWorkPackJob;
  /** The access proposal on the Einsatzort, rendered on the server; absent without an Einsatzort. */
  siteAccess?: FieldSiteAccessSlots;
}): ReactElement {
  return (
    <FieldLiveOverview>
      <section
        className="rounded-lg border bg-card p-4 wrap-anywhere sm:p-5"
        aria-labelledby="field-overview-heading"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="field-overview-heading" className="text-base font-semibold">
              Vor dem Einsatz
            </h2>
            <p className="mt-1 hidden text-sm text-muted-foreground sm:block">
              Kunde, Einsatzort und Arbeitsziel auf einen Blick.
            </p>
          </div>
          {jobPriorityMark(job.priority, { label: `Priorität ${JOB_PRIORITY_LABELS[job.priority]}` })}
        </div>

        <FieldWorkPackOverviewFacts job={job} siteAccess={siteAccess} />

        {job.requestedOutcome && (
          <div className="mt-3 border-t pt-3 sm:mt-4 sm:pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Arbeitsziel</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6">{job.requestedOutcome}</p>
          </div>
        )}

        <FieldWorkPackOverviewActions job={job} />
      </section>
    </FieldLiveOverview>
  );
}

/** Schedule, contact and site of the job. */
function FieldWorkPackOverviewFacts({
  job,
  siteAccess,
}: {
  job: FieldWorkPackJob;
  /** The access proposal on the Einsatzort; undefined without an Einsatzort. */
  siteAccess: FieldSiteAccessSlots | undefined;
}): ReactElement {
  const duration = formatDurationOrNull(job.plannedWorkingMinutes);
  const customerLine = contactCustomerLine(job.contactName, job.customerName);
  return (
    <div className="mt-3 grid gap-3 sm:mt-4 sm:grid-cols-2 sm:gap-4">
      <div className="space-y-3">
        <div className="flex gap-3">
          <CalendarClock className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Termin</p>
            <p className="mt-0.5 text-sm font-medium tabular-nums">{formatSchedule(job)}</p>
            {duration && <p className="text-xs text-muted-foreground">Geplant: {duration}</p>}
          </div>
        </div>
        <div className="flex gap-3" data-testid="field-work-pack-contact">
          <UserRound className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Kontakt</p>
            <p className="mt-0.5 text-sm font-medium">
              {job.contactName ?? job.customerName ?? 'Nicht hinterlegt'}
            </p>
            {job.contactRole && <p className="text-xs text-muted-foreground">{job.contactRole}</p>}
            {customerLine && <p className="text-xs text-muted-foreground">{customerLine}</p>}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex gap-3">
          <MapPin className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Einsatzort</p>
              {siteAccess?.action}
            </div>
            <p className="mt-0.5 text-sm font-medium">{job.siteName ?? 'Einsatzort'}</p>
            <p className="text-sm text-muted-foreground">{job.siteAddress ?? 'Keine Adresse hinterlegt'}</p>
            {job.accessNotes && (
              <p className="mt-1 text-sm">
                <span className="font-medium">Zugang:</span> {job.accessNotes}
              </p>
            )}
            {siteAccess?.readError}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Call, route and copy-address actions for the job's contact and site. */
function FieldWorkPackOverviewActions({ job }: { job: FieldWorkPackJob }): ReactElement {
  const { phone, telephoneHref } = calling(job);
  return (
    <div className="mt-3 flex gap-2 border-t pt-3 sm:mt-4 sm:pt-4">
      {phone && (
        <Button asChild className="min-w-0 flex-1 px-2 sm:flex-none sm:px-4">
          <a
            href={`tel:${telephoneHref}`}
            aria-label={`${job.contactName ?? job.customerName ?? 'Kontakt'} anrufen`}
          >
            <Phone className="size-4" />
            Anrufen
          </a>
        </Button>
      )}
      {job.siteAddress && (
        <>
          <Button
            asChild
            variant={phone ? 'outline' : 'default'}
            className="min-w-0 flex-1 px-2 sm:flex-none sm:px-4"
          >
            <a
              href={`geo:0,0?q=${encodeURIComponent(job.siteAddress)}`}
              aria-label={`Navigation zu ${job.siteAddress} öffnen`}
            >
              <Navigation className="size-4" />
              Route
            </a>
          </Button>
          <CopyFieldAddress address={job.siteAddress} />
        </>
      )}
    </div>
  );
}

function calling(job: FieldWorkPackJob) {
  const phone = job.contactPhone ?? job.customerPhone;
  const telephoneHref = phone
    ? `${phone.trimStart().startsWith('+') ? '+' : ''}${phone.replace(/\D/g, '')}`
    : null;
  return { phone, telephoneHref };
}

export function fieldVisit(
  job: FieldWorkPackJob,
  cards: EmployeeDispatchCard[] | undefined,
  siteAccess: FieldSiteAccessSlots | undefined,
) {
  const { phone, telephoneHref } = calling(job);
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
            <a
              href={`geo:0,0?q=${encodeURIComponent(job.siteAddress)}`}
              aria-label={`Navigation zu ${job.siteAddress} öffnen`}
            >
              <Navigation />
              Route
            </a>
          </Button>
        )}
        {phone && (
          <Button asChild variant="outline" className="min-w-0 flex-1">
            <a
              href={`tel:${telephoneHref}`}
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
            <a href={`tel:${telephoneHref}`}>
              <Phone />
              {phone}
            </a>
          </Button>
        )}
        {job.jobNumber && (
          <div className="mt-4 hidden border-t pt-4 md:block">
            <p className="text-xs font-medium text-muted-foreground">Auftrag</p>
            <Button variant="link" size="sm" flushStart asChild>
              <a href="#auftrag">{job.jobNumber}</a>
            </Button>
          </div>
        )}
      </div>
    ),
    planning: (
      <div className="space-y-2 text-sm">
        <p>Termin: {formatSchedule(job)}</p>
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

function fieldSchedule(job: FieldWorkPackJob, cards: EmployeeDispatchCard[] | undefined) {
  const visit = cards?.length === 1 ? cards[0] : null;
  const date = visit?.startAt ?? job.plannedDate;
  if (!date) return formatSchedule(job);
  const today = formatBerlin(date, 'date') === formatBerlin(new Date(), 'date');
  const start = visit?.startAt ? formatBerlinTime(visit.startAt) : job.plannedTime?.slice(0, 5);
  return (
    <>
      {today ? 'Heute' : formatBerlin(date, 'weekdayDate')}
      {start && (
        <span className={figureClass('entry')}>
          {start}
          {visit?.endAt && `–${formatBerlinTime(visit.endAt)}`}
        </span>
      )}
    </>
  );
}
