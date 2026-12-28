'use client';

import { Trash2 } from 'lucide-react';
import { JOB_BACK, JOB_CALL, JOB_EDIT, JOB_ROUTE } from './job-record-labels';
import type { ReactNode } from 'react';
import { RecordRow } from '@/components/shared/record-rows';
import { TextLink } from '@/components/ui/text-link';
import { SectionTitle } from '@/components/shared/section-title';
import { formatGermanDate } from '@/lib/utils';
import { jobFormEditsSchedule } from '@/lib/jobs/visit-schedule';
import type { OfficeRecord } from '../lifecycle/work-lifecycle-office';
import { RecordPage } from '@/components/shared/record-page';
import { UsableContent } from '@/components/shared/usable-content';
import { LiveDot } from '@/components/ui/live-dot';
import { StatusPill } from '@/components/ui/badge';
import { CreateInvoiceButton } from '@/components/rechnungen/create-invoice-button';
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
  title: string;
  active: boolean;
  kiPanel: ReactNode;
  dialogs: ReturnType<typeof useJobDetailDialogVisibility>;
  parts: JobSections;
};

function useRecordTools(dialogs: JobRecordProps['dialogs']) {
  return {
    action: {
      id: 'edit',
      ...JOB_EDIT,
      onClick: () => dialogs.handleEditDialogOpenChange(true),
      preload: lazyEditJobDialog.preload,
      pending: lazyEditJobDialog.useWaiting(dialogs.showEditDialog),
    },
    menu: [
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
}

function jobIdentity({ job, title, active, kiPanel, status }: JobRecordProps) {
  const phone = job.contact?.phone || job.client?.phone;
  const address = (job.site && formatSiteAddress(job.site)) || job.location;
  return {
    title,
    customer: job.client?.name,
    address,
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
    ...(kiPanel || job.client
      ? {
          utility: (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {kiPanel}
              {job.client && (
                <CreateInvoiceButton
                  preset={{
                    client: { id: job.client.id, name: job.client.name },
                    work: { kind: 'job', id: job.id },
                  }}
                />
              )}
            </div>
          ),
        }
      : {}),
  };
}

function visits(job: JobWithDetails) {
  const count = job.scheduledVisitCount;
  const several = count !== undefined && !jobFormEditsSchedule(count);
  const date = job.plannedDate;
  return (
    <section className="space-y-2">
      <SectionTitle as="h2" className="text-foreground">
        Einsätze
      </SectionTitle>
      <RecordRow
        kind="dated"
        date={date ? formatGermanDate(date) : null}
        {...(date && { time: job.plannedTime?.slice(0, 5) ?? 'Ganztägig' })}
        title={several ? `${count} geplante Termine` : date ? 'Geplanter Termin' : 'Kein Termin geplant'}
        status={
          <TextLink href={!several && date ? `/kalender?date=${date}` : '/kalender'}>Zur Plantafel</TextLink>
        }
      />
    </section>
  );
}

export function JobRecord(props: JobRecordProps) {
  const { job, dialogs, parts, overview } = props;
  const tools = useRecordTools(dialogs);
  return (
    <UsableContent name="auftrag">
      <RecordPage
        variant="standard"
        back={JOB_BACK}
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
            { id: 'details', title: 'Details', state: { kind: 'ready', content: parts.details } },
            { id: 'lead', region: <>{parts.lead}</> },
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
            { id: 'steps', region: parts.steps },
            { id: 'evidence', region: parts.evidence },
            { id: 'time', region: parts.time },
            { id: 'scope', region: <>{parts.orders}</> },
            { id: 'template', region: <>{parts.template}</> },
          ],
          ...(props.history && { history: [{ id: 'history', region: props.history }] }),
        }}
      />
    </UsableContent>
  );
}
