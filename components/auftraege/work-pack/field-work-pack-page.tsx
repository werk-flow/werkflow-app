import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { kiPanelProps } from '@/components/ki/ki-panel-entry';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/badge';
import { UrlFlashBanner } from '@/components/ui/banner';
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
import { JOB_BACK } from '../job-detail/job-record-labels';
import type { ListSearchParams } from '@/lib/jobs/list-page';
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
  query,
  currentUserId,
}: {
  jobNumber: string;
  expectedProjectNumber?: string;
  query?: ListSearchParams | undefined;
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

  const origin = query?.von === 'heute' || query?.von === 'projekt' ? query.von : null;
  if (expectedProjectNumber) {
    if (job.project?.projectNumber !== decodeURIComponent(expectedProjectNumber)) {
      redirect('/auftraege');
    }
  } else if (job.project?.projectNumber) {
    const params = new URLSearchParams();
    if (origin) params.set('von', origin);
    if (query?.field_transition === 'updated') params.set('field_transition', 'updated');
    redirect(jobDetailHref(job, job.project) + (params.size ? `?${params}` : ''));
  }

  const [data, scopeResult] = await Promise.all([
    loadFieldWorkPackData(job, currentUserId, currentUserAssignment),
    readJobScope(job.id, jobResult.orders),
  ]);
  const { fieldJob, lifecycleResult } = data;
  const sections = jobSections(job, data, currentUserId, scopeResult);
  const { project, parts, execution, flash, order, details, kiPanel, visit } = sections;
  const state = lifecycleResult.success ? lifecycleResult.snapshot.executionState : null;
  return (
    <div data-testid="field-work-pack" className="h-full min-w-0">
      {flash}
      <FieldRecordPage
        key={job.id}
        path={fieldJobPath(origin, project)}
        title={fieldJob.title}
        status={
          <>
            <StatusPill domain="work" state={state ?? 'unknown'}>
              {state ? WORK_EXECUTION_LABELS[state] : 'Arbeitsstand unbekannt'}
            </StatusPill>
            {visit.schedule}
          </>
        }
        goal={fieldJob.requestedOutcome}
        tools={kiPanel}
        place={visit.place}
        quick={visit.quick}
        contact={visit.contact}
        steps={parts.steps}
        photos={parts.photos}
        proofs={parts.proofs}
        material={parts.material}
        time={parts.time}
        execution={execution}
        details={details}
        order={order}
      />
    </div>
  );
}

function fieldJobPath(origin: 'heute' | 'projekt' | null, project: typeof JOB_BACK | undefined) {
  if (origin === 'projekt' && project) return [project, JOB_BACK];
  const path = project ? [JOB_BACK, project] : [JOB_BACK];
  if (origin === 'heute') path.unshift({ label: 'Heute', href: '/dashboard' });
  return path;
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
  const { fieldJob, lifecycleResult, dispatchResult, dispatchCards, readOnly } = data;
  const { kiPanel } = kiPanelProps(job.organizationId, currentUserId, 'employee', {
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
  const visit = fieldVisit(fieldJob, dispatchCards, access);
  const details = (
    <>
      {visit.planning}
      <FieldWorkPackContextSources job={job} data={data} />
      <div id="anlagen" className="empty:hidden">
        <FieldWorkPackEquipmentSource job={job} data={data} />
      </div>
    </>
  );
  const { project, reference } = jobReference(fieldJob);
  const order = (
    <>
      {reference}
      <FieldScopeSection scope={scopeResult.success ? scopeResult.scope : 'failed'} />
      {parts.handover}
    </>
  );

  return { project, parts, execution, flash, order, details, kiPanel, visit };
}

function jobReference(fieldJob: FieldWorkPackJob) {
  const project = fieldJob.project
    ? { label: fieldJob.project.name, href: projectDetailHref(fieldJob.project) }
    : undefined;
  const reference = (
    <section id="auftrag" aria-label="Weitere Auftragsangaben" className="scroll-mt-28 space-y-2 text-sm">
      <p>Auftrag {fieldJob.jobNumber ?? 'Ohne Nummer'}</p>
      {fieldJob.sourceNumber && (
        <p>
          <span className="text-muted-foreground">Nummer im Altsystem:</span> {fieldJob.sourceNumber}
        </p>
      )}
      {project && fieldJob.project ? (
        <div>
          <p className="text-muted-foreground">Projekt:</p>
          <Button asChild variant="link" size="choice" flushStart>
            <Link href={project.href}>
              {project.label} · {fieldJob.project.projectNumber}
            </Link>
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">Dieser Auftrag gehört zu keinem Projekt.</p>
      )}
      <p className="text-muted-foreground">
        Planung, Zeiterfassung, Material, Dokumente und Nachweise bleiben getrennte verbindliche Bereiche.
      </p>
    </section>
  );
  return { project, reference };
}
