'use client';

import { useState, type ReactNode } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { Trash2 } from 'lucide-react';
import { JOB_BACK, JOB_BOARD, JOB_CALL, JOB_EDIT, JOB_INVOICE, JOB_ROUTE } from './job-record-labels';
import { section } from '@/components/shared/record-groups';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { formatBerlin } from '@/lib/utils';
import { jobFormEditsSchedule } from '@/lib/jobs/visit-schedule';
import type { OfficeRecord } from '../lifecycle/work-lifecycle-office';
import { RecordTitle } from '@/components/shared/record-title';
import { RecordPage } from '@/components/shared/record-page';
import { UsableContent } from '@/components/shared/usable-content';
import { LiveDot } from '@/components/ui/live-dot';
import { StatusPill } from '@/components/ui/badge';
import { lazyCreateInvoiceDialog } from '@/components/rechnungen/create-invoice-button';
import { formatSiteAddress } from '@/lib/clients/types';
import type { JobWithDetails } from '@/lib/jobs/types';
import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { jobStatusPill } from '../job-status';
import type { JobSections } from './job-detail-content';
import {
  lazyDeleteJobDialog,
  lazyEditJobDialog,
  type useJobDetailDialogVisibility,
} from './job-detail-content-dialogs';

type JobRecordProps = OfficeRecord & {
  job: JobWithDetails;
  parentNumber?: string | null | undefined;
  title: string;
  active: boolean;
  kiPanel: ReactNode;
  dialogs: ReturnType<typeof useJobDetailDialogVisibility>;
  parts: JobSections;
};

function useRecordTools({ dialogs, job }: JobRecordProps) {
  const [open, setOpen] = useState(false);
  const desktop = useMediaQuery('(min-width: 48rem)');
  const invoice = {
    id: 'invoice',
    ...JOB_INVOICE,
    onClick: () => setOpen(true),
    preload: lazyCreateInvoiceDialog.preload,
    pending: lazyCreateInvoiceDialog.useWaiting(open),
  };
  const dialog = job.client && (
    <lazyCreateInvoiceDialog.Dialog
      open={open}
      onOpenChange={setOpen}
      preset={{ client: { id: job.client.id, name: job.client.name }, work: { kind: 'job', id: job.id } }}
    />
  );
  const tools = {
    ...(job.client && { companion: invoice }),
    action: {
      id: 'edit',
      ...JOB_EDIT,
      onClick: () => dialogs.handleEditDialogOpenChange(true),
      preload: lazyEditJobDialog.preload,
      pending: lazyEditJobDialog.useWaiting(dialogs.showEditDialog),
    },
    menu: [
      ...(job.client && !desktop ? [invoice] : []),
      {
        id: 'delete',
        label: 'Auftrag löschen',
        icon: Trash2,
        onClick: () => dialogs.setShowDeleteDialog(true),
        preload: lazyDeleteJobDialog.preload,
        pending: lazyDeleteJobDialog.useWaiting(dialogs.showDeleteDialog),
        danger: true,
      },
    ],
  };
  return { tools, dialog };
}

function jobIdentity({ job, title, active, kiPanel, status }: JobRecordProps) {
  const phone = job.contact?.phone || job.client?.phone;
  const address = (job.site && formatSiteAddress(job.site)) || job.location;
  return {
    title,
    customer: job.client?.name && <RecordTitle title={job.client.name} />,
    address: address && <RecordTitle title={address} />,
    badges: (
      <>
        {status ?? <StatusPill {...jobStatusPill(job)} />}
        {active && <LiveDot />}
      </>
    ),
    quick: [
      ...(phone ? [{ id: 'call', ...JOB_CALL, href: phoneHref(phone) }] : []),
      ...(address ? [{ id: 'route', ...JOB_ROUTE, href: routeHref(address) }] : []),
    ],
    ...(kiPanel && { utility: <div className="mt-2">{kiPanel}</div> }),
  };
}

function visitDate(date: string) {
  const sameYear = date.slice(0, 4) === formatBerlin(new Date(), 'date').slice(-4);
  const label = formatBerlin(date, sameYear ? 'weekdayDayMonth' : 'weekdayDate').replace('., ', ' ');
  if (sameYear) return label;
  // Keep the year and the start on two lines in the narrow date column.
  return (
    <>
      <span className="sm:hidden">{formatBerlin(date, 'date')}</span>
      <span className="hidden sm:inline">{label}</span>
    </>
  );
}

function visits(job: JobWithDetails) {
  const count = job.scheduledVisitCount;
  const several = count !== undefined && !jobFormEditsSchedule(count);
  const date = job.plannedDate;
  const schedule = several ? 'Mehrere Termine' : 'Geplanter Termin';
  return (
    <Section
      title="Einsätze"
      {...(count !== undefined && { count })}
      action={{ ...JOB_BOARD, href: date ? `/kalender?date=${date}` : '/kalender' }}
      state={{
        kind: 'ready',
        content: (
          <RecordRow
            kind="dated"
            visit
            date={date}
            {...(date && { dateContent: visitDate(date), time: job.plannedTime?.slice(0, 5) ?? 'Ganztägig' })}
            title={date ? schedule : 'Kein Termin geplant'}
            status={null}
          />
        ),
      }}
    />
  );
}

export function JobRecord(props: JobRecordProps) {
  const { job, parts, overview, parentNumber } = props;
  const { tools, dialog } = useRecordTools(props);
  return (
    <UsableContent name="auftrag">
      <RecordPage
        variant="standard"
        back={JOB_BACK}
        crumbs={
          parentNumber
            ? [{ label: parentNumber, href: `/auftraege/projekt/${encodeURIComponent(parentNumber)}` }]
            : []
        }
        number={job.jobNumber ?? 'Auftrag'}
        state={{
          kind: 'ready',
          ...jobIdentity(props),
          ...tools,
          next: { region: overview },
          main: [{ id: 'visits', region: visits(job) }],
          facts: [
            { id: 'client', region: parts.client },
            { id: 'project', region: parts.project },
            section(
              'details',
              'Auftrag',
              <div className="space-y-1.5">
                <section aria-label="Details">{parts.details}</section>
                {parts.lead && (
                  <section id="lead" tabIndex={-1} aria-label="Projektleitung">
                    {parts.lead}
                  </section>
                )}
              </div>,
            ),
            { id: 'parties', state: { kind: 'ready', content: parts.billing } },
          ],
          side: {
            afterMain: [{ id: 'material', region: parts.stock }],
            afterFacts: [{ id: 'files', state: { kind: 'ready', content: parts.files } }],
          },
          continuation: [
            { id: 'dispatch', region: parts.dispatch },
            { id: 'team', region: parts.team },
            { id: 'qualifications', region: <>{parts.qualification}</> },
            { id: 'work', region: parts.work },
            { id: 'time', region: parts.time },
            { id: 'scope', region: <>{parts.orders}</> },
            { id: 'template', region: <>{parts.template}</> },
          ],
          ...(props.history && { history: [{ id: 'history', region: props.history }] }),
        }}
      />
      {dialog}
    </UsableContent>
  );
}
