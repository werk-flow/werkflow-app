'use client';

import { useState, type ReactElement, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { lazyCreateInvoiceDialog } from '@/components/rechnungen/create-invoice-button';
import { RecordPage } from '@/components/shared/record-page';
import { RecordTitle } from '@/components/shared/record-title';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { useMediaQuery } from '@/hooks/use-media-query';
import { formatSiteAddress } from '@/lib/clients/types';
import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { resolveProjectHandoverExecutionState } from '@/lib/work-handover/project-state';
import { JobRelations } from '../job-detail/job-record-facts';
import { JOB_BACK, JOB_CALL, JOB_EDIT, JOB_INVOICE, JOB_ROUTE } from '../job-detail/job-record-labels';
import type { ProjectSteps } from '../lifecycle/work-lifecycle-office';
import type { ProjectDetailSectionProps } from './project-detail-content';
import { projectBadges } from './project-detail-header';
import { ProjectDetailManagerSections, ProjectMaterials } from './project-detail-manager-sections';
import { ProjectDetailProgressCard } from './project-detail-progress-card';

type ProjectRecordProps = ProjectDetailSectionProps & {
  work: Parameters<ProjectSteps['record']>[0];
  jobs: ReactElement;
  details: ReactElement;
  lead: ReactNode;
  parties: ReactElement;
  files: ReactElement;
  children: ReactNode;
};

function useProjectTools({ liveClient, liveProject, dialogState }: ProjectRecordProps['state']) {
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
    action: { id: 'edit', ...JOB_EDIT, onClick: () => dialogState.setShowEditDialog(true) },
    menu: [
      ...(liveClient && !desktop ? [invoice] : []),
      {
        id: 'delete',
        label: 'Projekt löschen',
        icon: Trash2,
        danger: true,
        onClick: () => dialogState.setShowDeleteDialog(true),
      },
    ],
  };
  return { tools, dialog };
}

function useProjectLocation({ content, state }: ProjectDetailSectionProps) {
  const { liveProject, liveClient, dialogState } = state;
  const { shown, stale } = useGroupRead(
    content.officeFacts?.location ?? null,
    [liveProject.id, liveProject.siteId, liveProject.contactId].join('/'),
  );
  const site = shown?.site?.id === liveProject.siteId ? shown.site : null;
  const contact = shown?.contact?.id === liveProject.contactId ? shown.contact : null;
  const relations = (
    <>
      {((!site && liveProject.siteId) || (!contact && liveProject.contactId)) && (
        <RegionLoadError title="Einsatzort und Kontakt konnten nicht geladen werden" />
      )}
      <StaleRegion {...stale} className="space-y-6">
        <JobRelations
          job={{ client: liveClient, site, contact }}
          onClient={() => dialogState.setShowClientDialog(true)}
        />
      </StaleRegion>
    </>
  );
  const phone = (!stale.stale && contact?.phone) || liveClient?.phone;
  const address = !stale.stale && site ? formatSiteAddress(site) : null;
  const quick = [
    ...(phone ? [{ id: 'call', ...JOB_CALL, href: phoneHref(phone) }] : []),
    ...(address ? [{ id: 'route', ...JOB_ROUTE, href: routeHref(address) }] : []),
  ];
  return { relations, quick, address, place: (!stale.stale && site?.name) || address };
}

export function ProjectRecord(props: ProjectRecordProps) {
  const { content, state, work, jobs, files, children } = props;
  const { liveClient, liveProject, liveDerivedStatus, liveJobs } = state;
  const { workLeadPanel, materialSummary, inventoryItems, inventoryLocations } = content;
  const { tools, dialog } = useProjectTools(state);
  const { relations, quick, address, place } = useProjectLocation(props);
  const projectId = liveProject.id;
  const executionState = resolveProjectHandoverExecutionState(
    liveProject.executionStateOverride,
    liveProject.statusOverride,
    liveJobs,
  );
  const progress = (
    <ProjectDetailProgressCard
      liveDerivedStatus={liveDerivedStatus}
      jobCounts={state.progressJobCounts}
      office={{ project: liveProject, workLeadPanel, place, materialSummary }}
    />
  );
  const planning = (
    <ProjectDetailManagerSections
      projectId={projectId}
      executionState={executionState}
      instructionItems={content.instructionItems}
    />
  );
  const materials = (
    <ProjectMaterials
      {...{ projectId, executionState, materialSummary, inventoryItems, inventoryLocations }}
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
          customer: liveClient?.name && <RecordTitle title={liveClient.name} />,
          badges: projectBadges(state),
          address: address && <RecordTitle title={address} />,
          quick,
          ...tools,
          next: { region: work.overview },
          main: [
            { id: 'progress', region: progress },
            { id: 'jobs', region: jobs },
          ],
          facts: [
            { id: 'client', region: relations },
            { id: 'details', title: 'Projekt', state: { kind: 'ready', content: props.details } },
            { id: 'lead', title: 'Projektleitung', state: { kind: 'ready', content: props.lead } },
            { id: 'parties', state: { kind: 'ready', content: props.parties } },
          ],
          side: {
            afterMain: [{ id: 'projektmaterial', state: { kind: 'ready', content: materials } }],
            afterFacts: [{ id: 'files', state: { kind: 'ready', content: files } }],
          },
          continuation: [
            { id: 'controls', region: <>{work.controls}</> },
            { id: 'planning', region: planning },
            { id: 'rest', region: <>{children}</> },
          ],
          ...(work.history && { history: [{ id: 'history', region: work.history }] }),
        }}
      />
      {dialog}
    </>
  );
}
