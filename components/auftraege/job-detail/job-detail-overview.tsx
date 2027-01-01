'use client';

import { CalendarPlus, ClipboardCheck } from 'lucide-react';
import { formatGermanDate } from '@/lib/utils';
import { jobFormEditsSchedule } from '@/lib/jobs/visit-schedule';
import { lazyEditJobDialog } from './job-detail-content-dialogs';
import { getSessionPersonName } from './job-detail-person';
import { useJobGroupRead, useJobRouteRetry } from './job-route-retry';
import { OFFICE_WORK, type JobSteps, type OfficeRecord } from '../lifecycle/work-lifecycle-office';
import type { JobWithDetails, Project } from '@/lib/jobs/types';
import type { WorkRequestEntry } from '@/lib/requests/types';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { WorkLifecycleCard } from '../lifecycle/work-lifecycle-card';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { WorkHandoverSummary, workHandoverActionLabel } from '../handover/work-handover-section';
import { useOriginRequest, type OriginRequestLink } from '../shared/origin-request-line';
import { WorkRequestEntriesSection } from '../shared/work-request-entries-section';

type JobDetailOverviewProps = {
  record?: JobSteps['record'];
  liveJob: JobWithDetails;
  parentProject: Pick<Project, 'id' | 'name' | 'projectNumber'> | undefined;
  displayTitle: string;
  openEditDialog: () => void;
  editing: boolean;
  isAdminOrManager: boolean;
  /** The whole page shows its last read; its own notice and retry stand above. */
  pageStale: boolean;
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
  handover: { shown: handoverWorkspace, stale },
  pageStale,
  editing,
  openEditDialog,
}: Pick<JobDetailOverviewProps, 'liveJob' | 'parentProject' | 'pageStale' | 'editing' | 'openEditDialog'> & {
  handover: ReturnType<typeof useJobGroupRead<NonNullable<JobDetailOverviewProps['handoverWorkspace']>>>;
}): JobSteps {
  const editWaiting = lazyEditJobDialog.useWaiting(editing);
  const multiple = !jobFormEditsSchedule(liveJob.scheduledVisitCount ?? 0);
  const schedule = multiple
    ? 'Mehrere Termine'
    : [formatGermanDate(liveJob.plannedDate, { empty: 'Kein Termin' }), liveJob.plannedTime?.slice(0, 5)]
        .filter(Boolean)
        .join(', ');
  const people = liveJob.assignments.map((person) => getSessionPersonName(person)).join(', ');
  const workspace = handoverWorkspace === 'not_reviewer' ? null : handoverWorkspace;
  const handover = workspace && {
    id: 'handover',
    icon: ClipboardCheck,
    label: workHandoverActionLabel(workspace),
    href:
      liveJob.jobNumber && parentProject?.projectNumber
        ? `/auftraege/projekt/${encodeURIComponent(parentProject.projectNumber)}/${encodeURIComponent(liveJob.jobNumber)}/uebergabe`
        : liveJob.jobNumber
          ? `/auftraege/${encodeURIComponent(liveJob.jobNumber)}/uebergabe`
          : `/auftraege/uebergaben/auftrag/${workspace.targetId}`,
  };
  const plan = { id: 'plan', icon: CalendarPlus };
  // The job team only staffs an unstarted legacy visit. The job date alone cannot identify one.
  const board = {
    ...plan,
    label: 'In der Plantafel planen',
    href: !multiple && liveJob.plannedDate ? `/kalender?date=${liveJob.plannedDate}` : '/kalender',
  };
  return {
    status: liveJob.status,
    details: multiple ? schedule : [schedule, people || 'Niemand zugewiesen'].join(' · '),
    plan: multiple
      ? board
      : {
          ...plan,
          label: 'Einsatz planen',
          onClick: openEditDialog,
          preload: lazyEditJobDialog.preload,
          pending: editWaiting,
        },
    assign: board,
    ...(handover && !stale.stale && !pageStale && { handover }),
    ...(workspace &&
      handover && {
        handoverSummary: (promoted: boolean) => (
          <StaleRegion {...stale}>
            <WorkHandoverSummary
              workspace={workspace}
              href={handover.href}
              office={promoted ? 'promoted' : 'secondary'}
            />
          </StaleRegion>
        ),
      }),
  };
}

export function JobDetailOverview(props: JobDetailOverviewProps) {
  const { liveJob, displayTitle, isAdminOrManager, pageStale, originRequest, requestEntries } = props;
  // A stale page makes its Arbeitsstand stale too: the next step must not advise from it.
  const lifecycle = useJobGroupRead(pageStale ? null : props.lifecycleSnapshot, liveJob.id);
  const handover = useJobGroupRead(props.handoverWorkspace, liveJob.id);
  const steps = useJobSteps({ ...props, handover });
  const origin = useOriginRequest(
    useJobRouteRetry(),
    isAdminOrManager ? originRequest : null,
    liveJob.id,
    'mb-4',
  );
  const office = isAdminOrManager && lifecycle.shown?.targetType === 'job';
  const layout = (work: OfficeRecord) => {
    const overview = (
      <>
        {origin}
        {work.overview}
        {props.handoverWorkspace === null && !steps.handoverSummary && (
          <RegionLoadError title="Die Übergabe konnte nicht geladen werden" />
        )}
        {!office && steps.handoverSummary?.(false)}
        {isAdminOrManager && (
          <WorkRequestEntriesSection kind="job" id={liveJob.id} initialEntries={requestEntries} />
        )}
      </>
    );
    return props.record ? (
      props.record({ ...work, overview })
    ) : (
      <div className="mb-6 space-y-4">{overview}</div>
    );
  };
  const jobSteps = props.record ? { ...steps, record: layout } : office ? steps : undefined;
  const card = (
    <WorkLifecycleCard
      initialSnapshot={lifecycle.shown}
      route={{ ...lifecycle.stale, noticeAbove: pageStale }}
      office={jobSteps ? { work: OFFICE_WORK, jobSteps } : undefined}
      targetLabel={displayTitle}
      isManager={isAdminOrManager}
    />
  );
  return props.record ? card : layout({ overview: card });
}
