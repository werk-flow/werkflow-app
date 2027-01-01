'use client';

import { useState, type ReactElement, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { lazyCreateInvoiceDialog } from '@/components/rechnungen/create-invoice-loader';
import { RecordPage } from '@/components/shared/record-page';
import { RecordTitle } from '@/components/shared/record-title';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead, useRouteRetry } from '@/hooks/use-group-read';
import { useMediaQuery } from '@/hooks/use-media-query';
import { formatSiteAddress } from '@/lib/clients/types';
import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { resolveProjectHandoverExecutionState } from '@/lib/work-handover/project-state';
import { JOB_BACK, JOB_CALL, JOB_EDIT, JOB_INVOICE, JOB_ROUTE } from '../job-detail/job-record-labels';
import type { ProjectSteps } from '../lifecycle/work-lifecycle-office';
import { useOriginRequest } from '../shared/origin-request-line';
import { BareWorkBillingPartiesSection } from '../shared/work-billing-parties-bare-loader';
import { lazyProjectDialogs } from './lazy-project-dialogs';
import type { OfficeProjectProps } from './office-project-content';
import type { ProjectDetailState } from './use-project-detail-state';
import { ProjectFiles } from './project-regions';
import { projectBadges } from './project-detail-badges';
import {
  ProjectDetailManagerSections,
  ProjectMaterials,
  ProjectRelations,
} from './project-detail-manager-sections';
import { ProjectDetailProgressCard } from './project-detail-progress-card';
import { WorkLeadSection } from './work-lead-section';

type ProjectRecordProps = OfficeProjectProps & {
  work: Parameters<ProjectSteps['record']>[0];
  jobs: ReactElement;
  details: ReactElement;
  children: ReactNode;
};

function useProjectTools({ state: { liveClient, liveProject }, dialogState }: OfficeProjectProps) {
  const [open, setOpen] = useState(false);
  const desktop = useMediaQuery('(min-width: 48rem)');
  const invoice = {
    id: 'invoice',
    ...JOB_INVOICE,
    onClick: () => setOpen(true),
    preload: lazyCreateInvoiceDialog.preload,
    pending: lazyCreateInvoiceDialog.useWaiting(open),
  };
  const dialog = liveClient && (
    <lazyCreateInvoiceDialog.Dialog
      open={open}
      onOpenChange={setOpen}
      preset={{
        client: { id: liveClient.id, name: liveClient.name },
        work: { kind: 'project', id: liveProject.id },
      }}
    />
  );
  const tools = {
    ...(liveClient && { companion: invoice }),
    action: {
      id: 'edit',
      ...JOB_EDIT,
      onClick: () => dialogState.setShowEditDialog(true),
      preload: lazyProjectDialogs.preload,
      pending: lazyProjectDialogs.useWaiting(dialogState.showEditDialog),
    },
    menu: [
      ...(liveClient && !desktop ? [invoice] : []),
      {
        id: 'delete',
        label: 'Projekt löschen',
        icon: Trash2,
        danger: true,
        onClick: () => dialogState.setShowDeleteDialog(true),
        preload: lazyProjectDialogs.preload,
        pending: lazyProjectDialogs.useWaiting(dialogState.showDeleteDialog),
      },
    ],
  };
  return { tools, dialog };
}

function useProjectLocation({ content, state, dialogState }: OfficeProjectProps) {
  const { liveProject, liveClient } = state;
  const { shown, stale } = useGroupRead(
    content.officeFacts?.location ?? null,
    [liveProject.id, liveProject.siteId, liveProject.contactId].join('/'),
  );
  const site = shown?.site?.id === liveProject.siteId ? shown.site : null;
  const contact = shown?.contact?.id === liveProject.contactId ? shown.contact : null;
  const relations = (
    <ProjectRelations
      job={{ client: liveClient, site, contact }}
      onClient={() => dialogState.setShowClientDialog(true)}
      failed={Boolean((!site && liveProject.siteId) || (!contact && liveProject.contactId))}
      stale={stale}
    />
  );
  const phone = (!stale.stale && contact?.phone) || liveClient?.phone;
  const address = !stale.stale && site ? formatSiteAddress(site) : null;
  const quick = [
    ...(phone ? [{ id: 'call', ...JOB_CALL, href: phoneHref(phone) }] : []),
    ...(address ? [{ id: 'route', ...JOB_ROUTE, href: routeHref(address) }] : []),
  ];
  return { relations, quick, address, place: (!stale.stale && site?.name) || address };
}

/** The project's „Projektleitung“, and who is billed for it. */
function projectParties({ state: { reads, liveProject, liveClient } }: OfficeProjectProps) {
  const { id } = liveProject;
  return {
    lead: (
      <StaleRegion stale={reads.lead.stale.stale} onRetry={reads.lead.stale.onRetry}>
        <WorkLeadSection
          targetType="project"
          targetId={id}
          panel={reads.lead.shown}
          members={reads.members}
          membersFailure={reads.membersFailure}
        />
      </StaleRegion>
    ),
    billing: (
      <BareWorkBillingPartiesSection bare kind="project" id={id} workClientId={liveClient?.id ?? null} />
    ),
  };
}

/** The sections that read the project's Arbeitsstand: a cancelled or finished project plans no more. */
function projectPlanning({ liveProject, liveJobs, reads }: ProjectDetailState) {
  const executionState = resolveProjectHandoverExecutionState(
    liveProject.executionStateOverride,
    liveProject.statusOverride,
    liveJobs,
  );
  return {
    material: <ProjectMaterials projectId={liveProject.id} executionState={executionState} reads={reads} />,
    planning: (
      <ProjectDetailManagerSections
        projectId={liveProject.id}
        executionState={executionState}
        reads={reads}
      />
    ),
  };
}

export function ProjectRecord(props: ProjectRecordProps) {
  const { content, state, work } = props;
  const { liveClient, liveProject, liveDerivedStatus, counts } = state;
  const { workLeadPanel, materialSummary } = content;
  const { tools, dialog } = useProjectTools(props);
  const { relations, quick, address, place } = useProjectLocation(props);
  const { lead, billing } = projectParties(props);
  const origin = useOriginRequest(useRouteRetry(), content.originRequest, liveProject.id);
  const { material, planning } = projectPlanning(state);
  const progress = (
    <ProjectDetailProgressCard
      liveDerivedStatus={liveDerivedStatus}
      jobCounts={counts.jobCount > 0 ? counts : null}
      office={{ project: liveProject, workLeadPanel, place, materialSummary }}
    />
  );
  return (
    <>
      <RecordPage
        variant="standard"
        back={JOB_BACK}
        number={liveProject.projectNumber ?? 'Projekt'}
        state={{
          kind: 'ready',
          title: liveProject.name,
          customer: liveClient && <RecordTitle title={liveClient.name} />,
          badges: projectBadges(state),
          address: address && <RecordTitle title={address} />,
          quick,
          ...tools,
          next: { region: work.overview },
          main: [
            { id: 'progress', region: progress },
            { id: 'jobs', region: props.jobs },
          ],
          facts: [
            { id: 'client', region: relations },
            { id: 'details', title: 'Projekt', state: { kind: 'ready', content: props.details } },
            ...(origin ? [{ id: 'origin', region: origin }] : []),
            { id: 'lead', title: 'Projektleitung', state: { kind: 'ready', content: lead } },
            { id: 'parties', state: { kind: 'ready', content: billing } },
          ],
          side: {
            afterMain: [{ id: 'projektmaterial', state: { kind: 'ready', content: material } }],
            afterFacts: [
              {
                id: 'files',
                state: {
                  kind: 'ready',
                  content: <ProjectFiles state={state} office />,
                },
              },
            ],
          },
          continuation: [
            { id: 'controls', region: <>{work.controls}</> },
            { id: 'planning', region: planning },
            { id: 'rest', region: <>{props.children}</> },
          ],
          ...(work.history && { history: [{ id: 'history', region: work.history }] }),
        }}
      />
      {dialog}
    </>
  );
}
