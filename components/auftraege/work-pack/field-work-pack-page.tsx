import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';

import { DetailPageHeader } from '@/components/shared/detail-page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { kiPanelProps } from '@/components/ki/ki-panel-entry';
import { StatusPill } from '@/components/ui/badge';
import { UrlFlashBanner } from '@/components/ui/banner';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { FieldWorkPackExecutionSection } from '@/components/auftraege/work-pack/field-work-pack-execution-section';
import { FieldRecordPage } from '@/components/shared/field-record-page';
import { FieldWorkPackOverview, fieldVisit } from '@/components/auftraege/work-pack/field-work-pack-overview';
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
import { jobDetailHref } from '@/lib/jobs/routes';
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
  const { fieldJob, lifecycleResult, dispatchCards } = data;
  const sections = jobSections(job, data, currentUserId, scopeResult);
  if (expectedProjectNumber) return projectJob(data, sections);
  const { parts, execution, flash, scope, context, equipment, kiPanel, access } = sections;
  const { handover, ...work } = parts;

  const { schedule, place, quick, contact, planning } = fieldVisit(fieldJob, dispatchCards, access);
  const state = lifecycleResult.success ? lifecycleResult.snapshot.executionState : null;
  return (
    <div data-testid="field-work-pack" className="h-full min-w-0">
      {flash}
      <FieldRecordPage
        key={job.id}
        title={fieldJob.title}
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

function projectJob(
  { fieldJob, lifecycleResult }: FieldWorkPackData,
  { parts, execution, flash, scope, context, equipment, kiPanel, access }: ReturnType<typeof jobSections>,
) {
  const { handover, steps, proofs, photos, material, time } = parts;
  return (
    <PageShell>
      {flash}
      <FieldWorkPackPageHeader fieldJob={fieldJob} lifecycleResult={lifecycleResult} {...kiPanel} />
      <PageBody maxWidth="wide">
        <div data-testid="field-work-pack" className="space-y-4 sm:space-y-6">
          <FieldWorkPackOverview job={fieldJob} {...(access ? { siteAccess: access } : {})} />
          {context}
          {execution}
          {scope}
          {handover}
          {steps}
          {proofs}
          {photos}
          {equipment}
          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            {time}
            {material}
          </div>
          <FieldWorkPackReferenceSection fieldJob={fieldJob} />
        </div>
      </PageBody>
    </PageShell>
  );
}

/** Breadcrumbs, title and the job's execution state. */
function FieldWorkPackPageHeader({
  fieldJob,
  lifecycleResult,
  kiPanel,
}: {
  fieldJob: FieldWorkPackJob;
  lifecycleResult: FieldWorkPackData['lifecycleResult'];
  kiPanel?: ReactElement;
}): ReactElement {
  const executionState = lifecycleResult.success ? lifecycleResult.snapshot.executionState : null;
  return (
    <DetailPageHeader
      breadcrumbs={[
        { label: 'Aufträge', href: '/auftraege' },
        ...(fieldJob.project ? [{ label: fieldJob.project.name }] : []),
        { label: `Auftrag ${fieldJob.jobNumber ?? 'Ohne Nummer'}` },
      ]}
      title={fieldJob.title}
      subtitle={`Auftrag ${fieldJob.jobNumber ?? 'Ohne Nummer'}`}
      actions={kiPanel}
      badges={
        <StatusPill domain="work" state={executionState ?? 'unknown'}>
          {executionState ? WORK_EXECUTION_LABELS[executionState] : 'Arbeitsstand unbekannt'}
        </StatusPill>
      }
    />
  );
}

/** The job's project and the note on separate binding areas, behind a disclosure. */
function FieldWorkPackReferenceSection({ fieldJob }: { fieldJob: FieldWorkPackJob }): ReactElement {
  return (
    <section className="rounded-lg border bg-card p-4 sm:p-5" aria-labelledby="field-reference-heading">
      <FormDisclosure label="Weitere Auftragsangaben">
        <div className="space-y-2 pt-3 text-sm">
          <h2 id="field-reference-heading" className="sr-only">
            Weitere Auftragsangaben
          </h2>
          {jobReference(fieldJob)}
        </div>
      </FormDisclosure>
    </section>
  );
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
          <span className="text-muted-foreground">Projekt:</span> {fieldJob.project.name} ·{' '}
          {fieldJob.project.projectNumber}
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
