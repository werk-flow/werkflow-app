import 'server-only';

// The work-artifact and work-handover task derivations behind the attention
// Server Actions in `./actions`. Like every derivation there, they read the
// owning domains through the caller's organization and never mutate state.

import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { ActionContext } from '@/lib/org/action-context';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { getEffectiveResponsibilityHolderForActor } from '@/lib/responsibilities/server';
import { resolveProjectHandoverExecutionState } from '@/lib/work-handover/project-state';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { readHandoverCandidateProjects } from '@/lib/attention/pending-sets';
import type { Tables } from '@werkflow/database-types';
import { isHiddenCoworkerDraft } from '@/lib/work-artifacts/field-visibility';
import { getWorkLeadScope, type WorkLeadScope } from '@/lib/responsibilities/work-lead';
import { logError } from '@/lib/logging';
import { workTargetHref, workTargetLabel } from './task-labels';
import type { AttentionTask } from './types';
import {
  latestHandCompletion,
  projectCompletedOn,
  toWorkHandoverTasks,
  type HandoverJobRow,
  type HandoverProjectRow,
} from './handover-tasks';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

type DerivedTasks = { tasks: AttentionTask[]; failed: boolean };

type WorkArtifactAttentionRow = Pick<
  Tables<'work_artifacts'>,
  'id' | 'job_id' | 'project_id' | 'status' | 'kind' | 'current_revision_id' | 'version'
>;
type WorkArtifactRevisionAttentionRow = Pick<
  Tables<'work_artifact_revisions'>,
  'id' | 'title' | 'kind' | 'revision_number' | 'created_by' | 'visibility'
>;
type WorkDefectAttentionRow = Pick<
  Tables<'work_artifact_defect_details'>,
  'revision_id' | 'due_date' | 'severity' | 'state' | 'responsible_employee_record_id'
>;
/** The jobs, projects, own employee record, and assignments that decide who may see an artifact task. */
async function readWorkArtifactAttentionTargets(
  admin: AdminClient,
  context: ActionContext,
  isManager: boolean,
  artifacts: WorkArtifactAttentionRow[],
) {
  const jobIds = [...new Set(artifacts.flatMap((artifact) => (artifact.job_id ? [artifact.job_id] : [])))];
  const projectIds = [
    ...new Set(artifacts.flatMap((artifact) => (artifact.project_id ? [artifact.project_id] : []))),
  ];
  // Managers see every target; others need an assignment on the artifacts' jobs or projects only.
  const noAssignments = { data: [], error: null };
  const [jobsResult, projectsResult, ownRecordResult, jobAssignmentsResult, projectAssignmentsResult] =
    await Promise.all([
      readInBatches(jobIds, (batch) =>
        admin
          .from('jobs')
          .select(
            'id, project_id, title, description, job_number, project:projects!jobs_project_id_fkey(project_number)',
          )
          .eq('organization_id', context.orgId)
          .in('id', [...batch]),
      ),
      readInBatches(projectIds, (batch) =>
        admin
          .from('projects')
          .select('id, name, description, project_number')
          .eq('organization_id', context.orgId)
          .in('id', [...batch]),
      ),
      admin
        .from('employee_records')
        .select('id')
        .eq('organization_id', context.orgId)
        .eq('user_id', context.userId)
        .maybeSingle(),
      isManager
        ? noAssignments
        : readInBatches(jobIds, (batch) =>
            admin
              .from('job_assignments')
              .select('job_id')
              .eq('organization_id', context.orgId)
              .eq('user_id', context.userId)
              .in('job_id', [...batch]),
          ),
      isManager
        ? noAssignments
        : readInBatches(projectIds, (batch) =>
            admin
              .from('job_assignments')
              .select('job_id, jobs!inner(project_id, organization_id)')
              .eq('organization_id', context.orgId)
              .eq('user_id', context.userId)
              .eq('jobs.organization_id', context.orgId)
              .in('jobs.project_id', [...batch]),
          ),
    ]);
  const failure =
    jobsResult.error ??
    projectsResult.error ??
    ownRecordResult.error ??
    jobAssignmentsResult.error ??
    projectAssignmentsResult.error;
  if (failure) {
    logError('Failed to load work artifact attention targets', failure);
    return null;
  }

  return {
    jobs: new Map((jobsResult.data ?? []).map((job) => [job.id, job])),
    projects: new Map((projectsResult.data ?? []).map((project) => [project.id, project])),
    ownRecord: ownRecordResult.data,
    assignedJobIds: new Set((jobAssignmentsResult.data ?? []).map((assignment) => assignment.job_id)),
    assignedProjectIds: new Set(
      (projectAssignmentsResult.data ?? []).flatMap((assignment) => {
        // PostgREST embeds the job as an object; an embed seeded as an array reads its first job.
        const [joined] = [assignment.jobs].flat();
        return joined?.project_id ? [joined.project_id] : [];
      }),
    ),
  };
}

/**
 * Whether the viewer reviews the artifact as the „Projektleitung“ of its work,
 * which reviews its Regie- und Änderungsnachweise like an approval holder,
 * from a page they can open, and where its task links.
 */
function reviewTarget(
  artifact: WorkArtifactAttentionRow,
  job: AttentionTargets['jobs'] extends Map<string, infer Job> ? Job | undefined : never,
  project: Parameters<typeof workTargetHref>[1],
  leadScope: WorkLeadScope | null,
  canAccessTarget: boolean,
): { leads: boolean; targetHref: string } {
  const targetHref = workTargetHref(job, project);
  const leadsWork =
    artifact.kind === 'change_work' &&
    leadScope !== null &&
    (artifact.job_id
      ? leadScope.jobIds.has(artifact.job_id)
      : leadScope.projectIds.has(artifact.project_id ?? ''));
  // An assigned lead and the lead of a project-level Nachweis open their work's page.
  if (!leadsWork || canAccessTarget || !artifact.job_id) return { leads: leadsWork, targetHref };
  // A lead not assigned to a project's job opens it from the project's lead view, which needs them to lead
  // the project too. Otherwise no page opens to them, as on a standalone job, so that review has no task
  // (werk-flow/werkflow-planning#390 follow-up).
  const leadProjectNumber =
    job?.project_id && leadScope?.projectIds.has(job.project_id) ? job.project?.project_number : null;
  return leadProjectNumber
    ? { leads: true, targetHref: `/auftraege/projekt/${encodeURIComponent(leadProjectNumber)}` }
    : { leads: false, targetHref };
}

type AttentionTargets = NonNullable<Awaited<ReturnType<typeof readWorkArtifactAttentionTargets>>>;

function toWorkArtifactTasks(
  context: ActionContext,
  isManager: boolean,
  isApprovalHolder: boolean,
  artifacts: WorkArtifactAttentionRow[],
  revisionRows: WorkArtifactRevisionAttentionRow[],
  defectRows: WorkDefectAttentionRow[],
  targets: AttentionTargets,
  leadScope: WorkLeadScope | null,
): AttentionTask[] {
  const revisions = new Map(revisionRows.map((revision) => [revision.id, revision]));
  const defects = new Map(defectRows.map((defect) => [defect.revision_id, defect]));
  const { jobs, projects, ownRecord, assignedJobIds, assignedProjectIds } = targets;
  const tasks: AttentionTask[] = [];

  for (const artifact of artifacts) {
    if (!artifact.current_revision_id) continue;
    const revision = revisions.get(artifact.current_revision_id);
    // A coworker's internal draft yields no task, as its detail readers refuse it.
    if (!revision || isHiddenCoworkerDraft(context, artifact, revision)) continue;
    const job = artifact.job_id ? jobs.get(artifact.job_id) : undefined;
    const project = artifact.project_id ? projects.get(artifact.project_id) : undefined;
    const targetLabel = workTargetLabel(job, project);
    const canAccessTarget =
      isManager ||
      (artifact.job_id
        ? assignedJobIds.has(artifact.job_id)
        : artifact.project_id !== null && assignedProjectIds.has(artifact.project_id));

    const { leads, targetHref } = reviewTarget(artifact, job, project, leadScope, canAccessTarget);
    if (
      artifact.status === 'submitted' &&
      ((isApprovalHolder && canAccessTarget) || leads) &&
      revision.created_by !== context.userId
    ) {
      tasks.push({
        sourceType: 'work_artifact_review',
        sourceId: artifact.id,
        artifactTitle: revision.title,
        artifactKind: revision.kind,
        revisionNumber: revision.revision_number,
        targetLabel,
        targetHref,
        stateVersion: `review:${artifact.version}:${revision.id}`,
      });
    }
    if (artifact.status === 'correction_requested' && revision.created_by === context.userId) {
      tasks.push({
        sourceType: 'work_artifact_correction',
        sourceId: artifact.id,
        artifactTitle: revision.title,
        artifactKind: revision.kind,
        revisionNumber: revision.revision_number,
        targetLabel,
        targetHref,
        stateVersion: `correction:${artifact.version}:${revision.id}`,
      });
    }

    const defect = defects.get(revision.id);
    const canSeeDefect =
      canAccessTarget || (ownRecord?.id != null && defect?.responsible_employee_record_id === ownRecord.id);
    if (defect?.due_date && canSeeDefect) {
      tasks.push({
        sourceType: 'work_defect_due',
        sourceId: artifact.id,
        artifactTitle: revision.title,
        targetLabel,
        targetHref,
        dueDate: defect.due_date,
        severity: defect.severity,
        stateVersion: `defect:${artifact.version}:${revision.id}:${defect.state}:${defect.due_date}`,
      });
    }
  }
  return tasks;
}

export async function deriveWorkArtifactTasks(context: ActionContext): Promise<DerivedTasks> {
  const admin = createSupabaseAdminClient();
  const isManager = canDoOfficeWork(context.role);
  const artifactReader = isManager ? admin : await createSupabaseServerClient();
  const businessToday = getBusinessTodayIso();
  const [reviewArtifactsResult, dueDefectsResult, holder] = await Promise.all([
    readCompleteRows(
      (from, to) =>
        artifactReader
          .from('work_artifacts')
          .select('id, job_id, project_id, status, kind, current_revision_id, version')
          .eq('organization_id', context.orgId)
          .in('status', ['submitted', 'correction_requested'])
          .order('updated_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to),
      LIST_ROW_CAP,
    ),
    // The service role reads the defects; an employee's tasks keep only the
    // defects of artifacts that artifactReader returns for them.
    readCompleteRows(
      (from, to) =>
        admin
          .from('work_artifact_defect_details')
          .select('revision_id, due_date, severity, state, responsible_employee_record_id')
          .eq('organization_id', context.orgId)
          .neq('state', 'resolved')
          .lte('due_date', businessToday)
          .order('revision_id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    getEffectiveResponsibilityHolderForActor({
      organizationId: context.orgId,
      responsibility: 'work_artifact_approval',
      actorUserId: context.userId,
    }),
  ]);
  if (reviewArtifactsResult.error || dueDefectsResult.error) {
    logError(
      'Failed to load work artifact attention contexts',
      reviewArtifactsResult.error ?? dueDefectsResult.error,
    );
    return { tasks: [], failed: true };
  }

  const dueRevisionIds = (dueDefectsResult.data ?? []).map((defect) => defect.revision_id);
  const dueArtifactsResult = await readInBatches(dueRevisionIds, (batch) =>
    artifactReader
      .from('work_artifacts')
      .select('id, job_id, project_id, status, kind, current_revision_id, version')
      .eq('organization_id', context.orgId)
      .neq('status', 'voided')
      .in('current_revision_id', [...batch]),
  );
  if (dueArtifactsResult.error) {
    logError('Failed to load due-defect artifact contexts', dueArtifactsResult.error);
    return { tasks: [], failed: true };
  }
  const artifacts = [
    ...new Map(
      [...(reviewArtifactsResult.data ?? []), ...(dueArtifactsResult.data ?? [])].map((artifact) => [
        artifact.id,
        artifact,
      ]),
    ).values(),
  ];
  if (!artifacts.length) return { tasks: [], failed: false };
  const facts = await readWorkArtifactTaskFacts(admin, context, isManager, artifacts);
  if (!facts) return { tasks: [], failed: true };
  const tasks = toWorkArtifactTasks(
    context,
    isManager,
    Boolean(holder),
    artifacts,
    facts.revisions,
    dueDefectsResult.data ?? [],
    facts.targets,
    facts.leadScope,
  );
  return { tasks, failed: false };
}

/**
 * The viewer's lead scope, read only while a Regie- oder Änderungsnachweis
 * waits for review: null when none does, `load_failed` when the rule failed.
 */
async function readLeadScopeForReview(
  context: ActionContext,
  artifacts: WorkArtifactAttentionRow[],
): Promise<WorkLeadScope | null | 'load_failed'> {
  if (!artifacts.some((artifact) => artifact.kind === 'change_work' && artifact.status === 'submitted'))
    return null;
  return (await getWorkLeadScope(context)) ?? 'load_failed';
}

/** The current revisions of the artifacts and the targets that decide who sees them; null when a read failed. */
async function readWorkArtifactTaskFacts(
  admin: AdminClient,
  context: ActionContext,
  isManager: boolean,
  artifacts: WorkArtifactAttentionRow[],
) {
  const revisionIds = artifacts.flatMap((artifact) =>
    artifact.current_revision_id ? [artifact.current_revision_id] : [],
  );
  const revisionsResult = await readInBatches(revisionIds, (batch) =>
    admin
      .from('work_artifact_revisions')
      .select('id, title, kind, revision_number, created_by, visibility')
      .eq('organization_id', context.orgId)
      .in('id', [...batch]),
  );
  if (revisionsResult.error) {
    logError('Failed to load work artifact attention facts', revisionsResult.error);
    return null;
  }
  const [targets, leadScope] = await Promise.all([
    readWorkArtifactAttentionTargets(admin, context, isManager, artifacts),
    readLeadScopeForReview(context, artifacts),
  ]);
  if (!targets || leadScope === 'load_failed') return null;
  return { revisions: revisionsResult.data ?? [], targets, leadScope };
}

type CompletedProjectRow = Omit<HandoverProjectRow, 'completedOn'>;

/** The child jobs of the candidate projects, by project, with their states and completion dates; null when a read fails. */
async function readProjectChildren(
  admin: AdminClient,
  context: ActionContext,
  possibleProjects: CompletedProjectRow[],
) {
  const possibleProjectIds = possibleProjects.map((project) => project.id);
  const projectJobsResult = await readInBatches(possibleProjectIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('jobs')
          .select('project_id, execution_state, status, actual_completion_date')
          .eq('organization_id', context.orgId)
          .in('project_id', [...batch])
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (projectJobsResult.error) {
    logError('Failed to load project handover states', projectJobsResult.error);
    return null;
  }
  const childJobsByProject = new Map<string, Parameters<typeof projectCompletedOn>[2][number][]>();
  for (const childJob of projectJobsResult.data ?? []) {
    if (!childJob.project_id) continue;
    const projectJobs = childJobsByProject.get(childJob.project_id) ?? [];
    projectJobs.push({
      executionState: childJob.execution_state,
      status: childJob.status,
      actualCompletionDate: childJob.actual_completion_date,
    });
    childJobsByProject.set(childJob.project_id, projectJobs);
  }
  return childJobsByProject;
}

/**
 * The projects whose handover is due: the explicitly completed ones plus the
 * derived ones whose child jobs all reached a terminal state, each with the
 * Berlin day its completion was recorded. Null when a read fails.
 */
async function resolveCompleteHandoverProjects(
  admin: AdminClient,
  context: ActionContext,
  explicitProjects: CompletedProjectRow[],
  terminalChildSignals: Array<{ project_id: string | null }>,
  handCompletions: ReadonlyMap<string, string>,
): Promise<HandoverProjectRow[] | null> {
  const childProjectIds = [
    ...new Set(terminalChildSignals.flatMap((job) => (job.project_id ? [job.project_id] : []))),
  ];
  const derivedProjectsResult = await readInBatches(childProjectIds, (batch) =>
    admin
      .from('projects')
      .select(
        'id, project_number, name, execution_version, execution_state_override, status_override, updated_at',
      )
      .eq('organization_id', context.orgId)
      .in('id', [...batch])
      .is('execution_state_override', null),
  );
  if (derivedProjectsResult.error) {
    logError('Failed to load derived project handover attention contexts', derivedProjectsResult.error);
    return null;
  }
  const possibleProjects = [
    ...new Map(
      [
        ...explicitProjects,
        ...derivedProjectsResult.data.toSorted(
          (left, right) => Date.parse(left.updated_at) - Date.parse(right.updated_at),
        ),
      ].map((project) => [project.id, project]),
    ).values(),
  ];
  const childJobsByProject = await readProjectChildren(admin, context, possibleProjects);
  if (!childJobsByProject) return null;
  return possibleProjects.flatMap((project) => {
    const children = childJobsByProject.get(project.id) ?? [];
    return resolveProjectHandoverExecutionState(
      project.execution_state_override,
      project.status_override,
      children,
    ) === 'execution_complete'
      ? [{ ...project, completedOn: projectCompletedOn(project, handCompletions.get(project.id), children) }]
      : [];
  });
}
export async function deriveWorkHandoverTasks(context: ActionContext): Promise<DerivedTasks> {
  const holder = await getEffectiveResponsibilityHolderForActor({
    organizationId: context.orgId,
    responsibility: 'work_handover_review',
    actorUserId: context.userId,
  });
  if (!holder) return { tasks: [], failed: false };
  const admin = createSupabaseAdminClient();
  const [jobsResult, terminalChildSignalsResult, explicitProjectsResult] = await Promise.all([
    readCompleteRows(
      (from, to) =>
        admin
          .from('jobs')
          .select('id, job_number, title, execution_version, project_id, updated_at, actual_completion_date')
          .eq('organization_id', context.orgId)
          .or('execution_state.eq.execution_complete,and(execution_state.is.null,status.eq.fertig)')
          .order('updated_at', { ascending: true })
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    // The projects without an explicit state that have a terminal child job; a
    // handed-over project and its children are never read.
    readHandoverCandidateProjects(admin, context.orgId),
    readCompleteRows(
      (from, to) =>
        admin
          .from('projects')
          // A later edit of the project moves its updated_at, never its recorded transitions.
          .select(
            'id, project_number, name, execution_version, execution_state_override, status_override, updated_at, work_execution_events(event_type, created_at)',
          )
          .eq('organization_id', context.orgId)
          .eq('work_execution_events.to_state', 'execution_complete')
          .or(
            'execution_state_override.eq.execution_complete,and(execution_state_override.is.null,status_override.eq.abgeschlossen)',
          )
          .order('updated_at', { ascending: true })
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  ]);
  if (jobsResult.error || terminalChildSignalsResult.error || explicitProjectsResult.error) {
    logError(
      'Failed to load work handover attention contexts',
      jobsResult.error ?? terminalChildSignalsResult.error ?? explicitProjectsResult.error,
    );
    return { tasks: [], failed: true };
  }

  const explicitProjects = explicitProjectsResult.data ?? [];
  const handCompletions = new Map(
    explicitProjects.flatMap((project) => {
      const completedOn = latestHandCompletion(project.work_execution_events);
      return completedOn === null ? [] : [[project.id, completedOn] as const];
    }),
  );
  const projects = await resolveCompleteHandoverProjects(
    admin,
    context,
    explicitProjects,
    terminalChildSignalsResult.data ?? [],
    handCompletions,
  );
  if (!projects) return { tasks: [], failed: true };
  const packages = await readHandoverPackageStates(admin, context, jobsResult.data ?? [], projects);
  if (!packages) return { tasks: [], failed: true };
  const tasks = toWorkHandoverTasks(
    jobsResult.data ?? [],
    projects,
    packages.jobPackages,
    packages.projectPackages,
    packages.parentProjects,
  );
  return { tasks, failed: false };
}

/** The handover packages of the due jobs and projects, and the numbers of the jobs' projects; null when a read failed. */
async function readHandoverPackageStates(
  admin: AdminClient,
  context: ActionContext,
  jobs: HandoverJobRow[],
  projects: HandoverProjectRow[],
) {
  const jobIds = jobs.map((job) => job.id);
  const projectIds = projects.map((project) => project.id);
  const parentProjectIds = [...new Set(jobs.flatMap((job) => (job.project_id ? [job.project_id] : [])))];
  const [jobPackagesResult, projectPackagesResult, parentProjectsResult] = await Promise.all([
    readInBatches(jobIds, (batch) =>
      admin
        .from('work_handover_packages')
        .select('id, job_id, state, version')
        .eq('organization_id', context.orgId)
        .in('job_id', [...batch]),
    ),
    readInBatches(projectIds, (batch) =>
      admin
        .from('work_handover_packages')
        .select('id, project_id, state, version')
        .eq('organization_id', context.orgId)
        .in('project_id', [...batch]),
    ),
    readInBatches(parentProjectIds, (batch) =>
      admin
        .from('projects')
        .select('id, project_number')
        .eq('organization_id', context.orgId)
        .in('id', [...batch]),
    ),
  ]);
  if (jobPackagesResult.error || projectPackagesResult.error || parentProjectsResult.error) {
    logError(
      'Failed to load work handover attention package states',
      jobPackagesResult.error ?? projectPackagesResult.error ?? parentProjectsResult.error,
    );
    return null;
  }
  return {
    jobPackages: jobPackagesResult.data ?? [],
    projectPackages: projectPackagesResult.data ?? [],
    parentProjects: parentProjectsResult.data ?? [],
  };
}
