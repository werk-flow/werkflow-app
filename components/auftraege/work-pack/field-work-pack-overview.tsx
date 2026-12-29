import { FieldLiveOverview, CopyFieldAddress } from './field-live-overview';
import { cn, formatBerlin, formatBerlinTime } from '@/lib/utils';
import type { EmployeeDispatchCard } from '@/lib/dispatch/types';

import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { KeyRound, MapPin, Navigation, Phone } from 'lucide-react';

import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { FIELD_RECORD } from '@/components/shared/detail-columns';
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

export function fieldVisit(
  job: FieldWorkPackJob,
  cards: readonly EmployeeDispatchCard[] | undefined,
  siteAccess: FieldSiteAccessSlots | undefined,
) {
  const { phone, recipient } = job.contactPhone
    ? { phone: job.contactPhone, recipient: job.contactName ?? 'Kontakt' }
    : { phone: job.customerPhone, recipient: job.customerName ?? 'Kunde' };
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
            <a href={phoneHref(phone)} aria-label={`${recipient} anrufen`}>
              <Phone />
              Anrufen
            </a>
          </Button>
        )}
      </>
    ),
    contact: (
      <>
        <div className={FIELD_RECORD.factRow}>
          <div data-testid="field-work-pack-contact" className="border-t pt-4 min-[72rem]:pt-5">
            <p className="text-xs font-medium text-muted-foreground">
              {job.contactName ? 'Kontakt' : 'Kunde'}
            </p>
            <p className="mt-1 text-base font-semibold">{name}</p>
            {job.contactRole && <p>{job.contactRole}</p>}
            {customer && <p>{phone && !job.contactPhone ? `Kunde: ${customer}` : customer}</p>}
            {phone && (
              <Button
                variant="link"
                size="sm"
                flushStart
                asChild
                className="mt-1 h-auto max-w-full gap-2 py-1.25 text-left whitespace-normal wrap-anywhere md:h-auto"
              >
                <a href={phoneHref(phone)} aria-label={`${phone} (${recipient})`}>
                  <Phone aria-hidden className="size-3.75 text-muted-foreground" />
                  {phone}
                </a>
              </Button>
            )}
          </div>
        </div>
        {job.jobNumber && fieldOrderLink(job.jobNumber)}
      </>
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

function fieldOrderLink(jobNumber: string) {
  return (
    <div className={`order-last hidden md:block ${FIELD_RECORD.factRow}`}>
      <div className="border-t pt-4 min-[72rem]:pt-5">
        <p className="text-xs font-medium text-muted-foreground">Auftrag</p>
        <Button variant="link" size="choice" className="px-3" flushStart asChild>
          <a href="#auftrag">{jobNumber}</a>
        </Button>
      </div>
    </div>
  );
}

function fieldPlace(job: FieldWorkPackJob, siteAccess: FieldSiteAccessSlots | undefined) {
  const hasAccess = Boolean(job.accessNotes || siteAccess);
  return (
    <FieldLiveOverview>
      <div className="text-sm leading-normal md:text-action">
        <div className="flex items-center gap-2">
          <div className={cn('flex min-w-0 flex-1 items-center gap-2', hasAccess && 'self-end')}>
            <MapPin aria-hidden className="size-3.75 shrink-0 text-muted-foreground" />
            <div className="min-w-0 wrap-anywhere">
              {job.siteAddress ?? 'Keine Adresse hinterlegt'}
              {job.siteName && <p className="text-muted-foreground">{job.siteName}</p>}
            </div>
          </div>
          {job.siteAddress && <CopyFieldAddress address={job.siteAddress} />}
        </div>
        {hasAccess && (
          <div className="flex flex-wrap gap-x-2">
            <div className="flex min-w-0 grow basis-48 items-center gap-2 self-start pt-0.5 md:mt-1">
              <KeyRound aria-hidden className="size-3.75 shrink-0 text-muted-foreground" />
              <div className="min-w-0 whitespace-pre-wrap wrap-anywhere">
                {job.accessNotes ? (
                  <>
                    <span className="sr-only">Zugang: </span>
                    {job.accessNotes}
                  </>
                ) : (
                  'Zugang'
                )}
              </div>
            </div>
            {siteAccess && (
              <div className="ml-auto flex min-h-11 items-center md:min-h-9">{siteAccess.action}</div>
            )}
          </div>
        )}
      </div>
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
        <span>
          {start}
          {visit?.endAt && `–${formatBerlinTime(visit.endAt)}`}
        </span>
      )}
    </>
  );
}
