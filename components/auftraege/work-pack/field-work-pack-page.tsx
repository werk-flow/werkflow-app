import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { kiPanelProps } from '@/components/ki/ki-panel-entry';
import { StatusPill } from '@/components/ui/badge';
import { UrlFlashBanner } from '@/components/ui/banner';
import { TextLink } from '@/components/ui/text-link';
import { FieldWorkPackExecutionSection } from '@/components/auftraege/work-pack/field-work-pack-execution-section';
import { FieldRecordPage } from '@/components/shared/field-record-page';
import { fieldVisit } from '@/components/auftraege/work-pack/field-work-pack-overview';
import { FieldScopeSection } from '@/components/auftraege/work-pack/field-scope-section';
import { readJobScope } from '@/lib/orders/reads';
import { jobDispatchDetails } from '../job-detail/job-dispatch-details';
import { dispatchErrorMessage } from '@/lib/dispatch/types';
import { getJobByNumber } from '@/lib/jobs/actions';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import { FieldWorkPackContextSources, FieldWorkPackEquipmentSource } from './field-work-pack-context-sources';
import { loadFieldWorkPackData, type FieldWorkPackData } from './field-work-pack-data';
import type { JobWithDetails } from '@/lib/jobs/types';
import type { FieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { isWorkAbsent } from '@/lib/jobs/work-absence';
import { fieldSiteAccess } from '@/lib/site-access-proposals/types';
import { fieldSiteAccessSlots } from './field-site-access';
import { fieldRecordSources } from './field-work-pack-record-sources';

export async function FieldWorkPackPage({
  jobNumber,
  expectedProjectNumber,
  currentUserId,
}: {
  jobNumber: string;
  expectedProjectNumber?: string;
  currentUserId: string;
}): Promise<ReactElement> {
  const jobResult = await getJobByNumber(decodeURIComponent(jobNumber));
  // A missing or foreign job leaves the page; a failed read must not look like one.
  if (!jobResult.success && !isWorkAbsent(jobResult.error)) {
    return <RegionLoadError title="Der Auftrag konnte nicht geladen werden" />;
  }
  if (!jobResult.success) redirect('/auftraege');

  const job = jobResult.job;
  const currentUserAssignment = job.assignments.find((assignment) => assignment.userId === currentUserId);
  if (!currentUserAssignment) redirect('/auftraege');

  if (expectedProjectNumber) {
    if (job.project?.projectNumber !== decodeURIComponent(expectedProjectNumber)) {
      redirect('/auftraege');
    }
  } else if (job.project?.projectNumber) {
    redirect(jobDetailHref(job, job.project));
  }

  const [data, scopeResult] = await Promise.all([
    loadFieldWorkPackData(job, currentUserId, currentUserAssignment),
    readJobScope(job.id, jobResult.orders),
  ]);
  return fieldRecord(job.id, data, jobSections(job, data, currentUserId, scopeResult));
}

/** One page for a job on its own and for a job of a project, which adds the way to its project. */
function fieldRecord(
  jobId: string,
  { fieldJob, lifecycleResult, dispatchCards }: FieldWorkPackData,
  sections: ReturnType<typeof jobSections>,
) {
  const { parts, execution, flash, scope, context, equipment, kiPanel, access } = sections;
  const { handover, ...work } = parts;

  const { schedule, place, quick, contact, planning } = fieldVisit(fieldJob, dispatchCards, access);
  const state = lifecycleResult.success ? lifecycleResult.snapshot.executionState : null;
  return (
    <div data-testid="field-work-pack" className="h-full min-w-0">
      {flash}
      <FieldRecordPage
        key={jobId}
        title={fieldJob.title}
        project={
          fieldJob.project && { name: fieldJob.project.name, href: projectDetailHref(fieldJob.project) }
        }
        status={
          <>
            <StatusPill domain="work" state={state ?? 'unknown'}>
              {state ? WORK_EXECUTION_LABELS[state] : 'Arbeitsstand unbekannt'}
            </StatusPill>
            {schedule}
          </>
        }
        goal={fieldJob.requestedOutcome}
        tools={kiPanel.kiPanel}
        place={place}
        quick={quick}
        contact={contact}
        {...work}
        execution={execution}
        details={
          <>
            {planning}
            {context}
            <div id="anlagen" className="empty:hidden">
              {equipment}
            </div>
          </>
        }
        order={
          <>
            <div id="auftrag" className="scroll-mt-28 space-y-2 text-sm">
              <p>Auftrag {fieldJob.jobNumber ?? 'Ohne Nummer'}</p>
              {jobReference(fieldJob)}
            </div>
            {scope}
            {handover}
          </>
        }
      />
    </div>
  );
}

/** Dispatch planning alone needs the fingerprint input behind the readiness checks. */
function fieldLifecycleSnapshot(result: FieldWorkPackData['lifecycleResult']) {
  if (!result.success) return null;
  const { snapshot } = result;
  if (!snapshot.readiness) return snapshot;
  const { dimensions, unplannedReason } = snapshot.readiness;
  return { ...snapshot, readiness: { dimensions, unplannedReason, snapshot: null } };
}

function jobSections(
  job: JobWithDetails,
  data: FieldWorkPackData,
  currentUserId: string,
  scopeResult: Awaited<ReturnType<typeof readJobScope>>,
) {
  const { lifecycleResult, dispatchResult, dispatchCards, readOnly } = data;
  const kiPanel = kiPanelProps(job.organizationId, currentUserId, 'employee', {
    kind: 'auftrag',
    id: job.id,
  });

  const access = job.siteId
    ? fieldSiteAccessSlots(job.id, fieldSiteAccess(job.siteId, data.siteAccessProposalRead))
    : undefined;
  const parts = fieldRecordSources({
    job,
    currentUserId,
    data,
  });
  const execution = (
    <FieldWorkPackExecutionSection
      key={job.id}
      jobId={job.id}
      jobTitle={job.title}
      initialDispatchCards={dispatchCards?.map(jobDispatchDetails)}
      initialDispatchError={dispatchResult.success ? null : dispatchErrorMessage(dispatchResult.error)}
      lifecycleSnapshot={fieldLifecycleSnapshot(lifecycleResult)}
      readOnly={readOnly}
    />
  );
  const flash = (
    <UrlFlashBanner paramKey="field_transition" messageTemplate="Arbeitsstand wurde aktualisiert." />
  );
  const scope = <FieldScopeSection scope={scopeResult.success ? scopeResult.scope : 'failed'} />;
  const context = <FieldWorkPackContextSources job={job} data={data} />;
  const equipment = <FieldWorkPackEquipmentSource job={job} data={data} />;

  return { parts, execution, flash, scope, context, equipment, kiPanel, access };
}

function jobReference(fieldJob: FieldWorkPackJob) {
  return (
    <>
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
    </>
  );
}
