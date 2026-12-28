'use client';

import { CalendarPlus, ClipboardCheck, UserPlus } from 'lucide-react';
import { formatGermanDate } from '@/lib/utils';
import { jobFormEditsSchedule } from '@/lib/jobs/visit-schedule';
import { lazyAssignJobDialog, lazyEditJobDialog } from './job-detail-content-dialogs';
import { getSessionPersonName } from './job-detail-person';
import type { JobSteps } from '../lifecycle/work-lifecycle-office';
import type { JobWithDetails, Project } from '@/lib/jobs/types';
import type { WorkRequestEntry } from '@/lib/requests/types';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { WorkLifecycleCard, WorkLifecycleLoadError } from '../lifecycle/work-lifecycle-card';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { WorkHandoverSummary, workHandoverActionLabel } from '../handover/work-handover-section';
import { OriginRequestLine, type OriginRequestLink } from '../shared/origin-request-line';
import { WorkRequestEntriesSection } from '../shared/work-request-entries-section';

type JobDetailOverviewProps = {
  liveJob: JobWithDetails;
  parentProject: Pick<Project, 'id' | 'name' | 'projectNumber'> | undefined;
  displayTitle: string;
  openAssignDialog: () => void;
  openEditDialog: () => void;
  editing: boolean;
  assigning: boolean;
  isAdminOrManager: boolean;
  lifecycleSnapshot: WorkLifecycleSnapshot | null;
  // Null: the read failed. 'not_reviewer': the user does not hold the handover review.
  handoverWorkspace: WorkHandoverWorkspace | 'not_reviewer' | null;
  originRequest: OriginRequestLink | undefined;
  // Undefined: the server read failed, and the section reads them itself.
  requestEntries: WorkRequestEntry[] | undefined;
};

function useJobSteps({
  liveJob,
  parentProject,
  handoverWorkspace,
  editing,
  assigning,
  openEditDialog,
  openAssignDialog,
}: JobDetailOverviewProps): JobSteps {
  const editWaiting = lazyEditJobDialog.useWaiting(editing);
  const assignWaiting = lazyAssignJobDialog.useWaiting(assigning);
  const multiple = !jobFormEditsSchedule(liveJob.scheduledVisitCount ?? 0);
  const schedule = multiple
    ? 'Mehrere Termine'
    : [formatGermanDate(liveJob.plannedDate, { empty: 'Kein Termin' }), liveJob.plannedTime?.slice(0, 5)]
        .filter(Boolean)
        .join(', ');
  const people = liveJob.assignments.map((person) => getSessionPersonName(person)).join(', ');
  const handover =
    handoverWorkspace && handoverWorkspace !== 'not_reviewer'
      ? {
          workspace: handoverWorkspace,
          id: 'handover',
          icon: ClipboardCheck,
          label: workHandoverActionLabel(handoverWorkspace),
          href:
            liveJob.jobNumber && parentProject?.projectNumber
              ? `/auftraege/projekt/${encodeURIComponent(parentProject.projectNumber)}/${encodeURIComponent(liveJob.jobNumber)}/uebergabe`
              : liveJob.jobNumber
                ? `/auftraege/${encodeURIComponent(liveJob.jobNumber)}/uebergabe`
                : `/auftraege/uebergaben/auftrag/${handoverWorkspace.targetId}`,
        }
      : null;
  const plan = { id: 'plan', icon: CalendarPlus };
  return {
    details: [schedule, people || 'Niemand zugewiesen'].join(' · '),
    plan: multiple
      ? {
          ...plan,
          label: 'In der Plantafel planen',
          href: liveJob.plannedDate ? `/kalender?date=${liveJob.plannedDate}` : '/kalender',
        }
      : {
          ...plan,
          label: 'Einsatz planen',
          onClick: openEditDialog,
          preload: lazyEditJobDialog.preload,
          pending: editWaiting,
        },
    assign: {
      id: 'assign',
      icon: UserPlus,
      label: 'Mitarbeiter zuweisen',
      onClick: openAssignDialog,
      preload: lazyAssignJobDialog.preload,
      pending: assignWaiting,
    },
    ...(handover && {
      handover: {
        ...handover,
        summary: (promoted: boolean) => (
          <WorkHandoverSummary
            workspace={handover.workspace}
            href={handover.href}
            office={promoted ? 'promoted' : 'secondary'}
          />
        ),
      },
    }),
  };
}

export function JobDetailOverview(props: JobDetailOverviewProps) {
  const {
    liveJob,
    displayTitle,
    isAdminOrManager,
    lifecycleSnapshot,
    handoverWorkspace,
    originRequest,
    requestEntries,
  } = props;
  const steps = useJobSteps(props);
  const office = isAdminOrManager && lifecycleSnapshot?.targetType === 'job';
  return (
    <>
      {isAdminOrManager ? <OriginRequestLine originRequest={originRequest} /> : null}
      <div className="mb-6">
        {lifecycleSnapshot ? (
          <WorkLifecycleCard
            initialSnapshot={lifecycleSnapshot}
            jobSteps={office ? steps : undefined}
            targetLabel={displayTitle}
            isManager={isAdminOrManager}
          />
        ) : (
          <WorkLifecycleLoadError />
        )}
        {handoverWorkspace === null && (
          <RegionLoadError title="Die Übergabe konnte nicht geladen werden" className="mt-4" />
        )}
        {!office && steps.handover && handoverWorkspace && handoverWorkspace !== 'not_reviewer' && (
          <div className="mt-4">
            <WorkHandoverSummary workspace={handoverWorkspace} href={steps.handover.href} />
          </div>
        )}
      </div>
      {isAdminOrManager ? (
        <WorkRequestEntriesSection
          kind="job"
          id={liveJob.id}
          initialEntries={requestEntries}
          className="mb-6"
        />
      ) : null}
    </>
  );
}
