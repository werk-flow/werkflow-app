import { FieldLiveOverview, CopyFieldAddress } from './field-live-overview';
import { formatBerlin, formatBerlinTime } from '@/lib/utils';
import type { EmployeeDispatchCard } from '@/lib/dispatch/types';

import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { Navigation, Phone } from 'lucide-react';

import { jobPriorityMark } from '@/components/auftraege/job-priority';
import {
  fieldVisitFact,
  fieldVisitPlace,
  fieldVisitPlanning,
  fieldVisitQuickLink,
} from '@/components/shared/field-record-visit';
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
  const dial = phone
    ? { href: phoneHref(phone), number: phone, accessibleName: `${phone} (${recipient})` }
    : null;
  const name = job.contactName ?? job.customerName ?? 'Nicht hinterlegt';
  const customer = contactCustomerLine(job.contactName, job.customerName);
  return {
    schedule,
    place: fieldPlace(job, siteAccess),
    quick: (
      <>
        {job.siteAddress &&
          fieldVisitQuickLink(
            <a href={routeHref(job.siteAddress)} aria-label={`Navigation zu ${job.siteAddress} öffnen`}>
              <Navigation />
              Route
            </a>,
          )}
        {dial &&
          fieldVisitQuickLink(
            <a href={dial.href} aria-label={`${recipient} anrufen`}>
              <Phone />
              Anrufen
            </a>,
          )}
      </>
    ),
    contact: (
      <>
        {fieldVisitFact({
          kind: 'contact',
          label: job.contactName ? 'Kontakt' : 'Kunde',
          name,
          details: (
            <>
              {job.contactRole && <p>{job.contactRole}</p>}
              {customer && <p>{phone && !job.contactPhone ? `Kunde: ${customer}` : customer}</p>}
            </>
          ),
          phone: dial,
        })}
        {job.jobNumber &&
          fieldVisitFact({
            kind: 'reference',
            label: 'Auftrag',
            link: <a href="#auftrag">{job.jobNumber}</a>,
          })}
      </>
    ),
    planning: fieldVisitPlanning({
      schedule: (
        <>
          {cards && 'Termin: '}
          {cards?.length === 0 ? formatSchedule(job) : schedule}
        </>
      ),
      details: (
        <>
          {job.plannedWorkingMinutes ? <p>Geplant: {formatDuration(job.plannedWorkingMinutes)}</p> : null}
          {jobPriorityMark(job.priority, { label: `Priorität ${JOB_PRIORITY_LABELS[job.priority]}` })}
        </>
      ),
    }),
  };
}

function fieldPlace(job: FieldWorkPackJob, siteAccess: FieldSiteAccessSlots | undefined) {
  const access =
    job.accessNotes || siteAccess
      ? {
          description: job.accessNotes ? (
            <>
              <span className="sr-only">Zugang: </span>
              {job.accessNotes}
            </>
          ) : (
            'Zugang'
          ),
          action: siteAccess?.action,
        }
      : null;
  return (
    <FieldLiveOverview>
      {fieldVisitPlace({
        address: (
          <>
            {job.siteAddress ?? 'Keine Adresse hinterlegt'}
            {job.siteName && <p className="text-muted-foreground">{job.siteName}</p>}
          </>
        ),
        copy: job.siteAddress && <CopyFieldAddress address={job.siteAddress} />,
        access,
      })}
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
