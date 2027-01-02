import 'server-only';

// The work-artifact and work-handover task derivations behind the attention
// Server Actions in `./actions`. Like every derivation there, they read the
// owning domains through the caller's organization and never mutate state.

import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { ActionContext } from '@/lib/org/action-context';
import {
  findEffectiveResponsibilityHolder,
  loadResponsibilityRuntimeState,
} from '@/lib/responsibilities/server';
import type { EffectiveResponsibilityHolder } from '@/lib/responsibilities/resolution';
import { resolveProjectHandoverExecutionState } from '@/lib/work-handover/project-state';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import type { Tables } from '@werkflow/database-types';
import { isHiddenCoworkerDraft } from '@/lib/work-artifacts/field-visibility';
import { reviewHolders } from '@/lib/work-artifacts/review-authority';
import { getWorkLeadScope, type WorkLeadScope } from '@/lib/responsibilities/work-lead';
import { logError } from '@/lib/logging';
import type { AttentionFirstSets } from './first-sets';
import { workTargetHref, workTargetLabel } from './task-labels';
import type { AttentionTask } from './types';
import {
  latestHandCompletion,
  projectCompletedOn,
  toWorkHandoverTasks,
  type HandoverJobRow,
  type HandoverProjectRow,
} from './handover-tasks';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

type DerivedTasks = { tasks: AttentionTask[]; failed: boolean; missingSets?: string[] };

function failedWorkRead(error: unknown) {
  logError('Failed to load work task details', error);
  return null;
}

type WorkArtifactAttentionRow = Pick<
  Tables<'work_artifacts'>,
  'id' | 'job_id' | 'project_id' | 'status' | 'kind' | 'current_revision_id' | 'version'
>;
type WorkArtifactRevisionAttentionRow = Pick<
  Tables<'work_artifact_revisions'>,
  'id' | 'title' | 'kind' | 'revision_number' | 'created_by' | 'visibility'
>;
type WorkDefectAttentionRow = AttentionFirstSets['due_defects'][number];

/** The jobs, projects and assignments that decide who may see an artifact task. */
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
  const failedTarget = (error: unknown) => ({ data: [], error: error ?? new Error('Target read failed') });
  const [jobsResult, projectsResult, jobAssignmentsResult, projectAssignmentsResult] = await Promise.all([
    readInBatches(jobIds, (batch) =>
      admin
        .from('jobs')
        .select(
          'id, project_id, title, description, job_number, project:projects!jobs_project_id_fkey(project_number)',
        )
        .eq('organization_id', context.orgId)
        .in('id', [...batch]),
    ).catch(failedTarget),
    readInBatches(projectIds, (batch) =>
      admin
        .from('projects')
        .select('id, name, description, project_number')
        .eq('organization_id', context.orgId)
        .in('id', [...batch]),
    ).catch(failedTarget),
    isManager
      ? noAssignments
      : readInBatches(jobIds, (batch) =>
          admin
            .from('job_assignments')
            .select('job_id')
            .eq('organization_id', context.orgId)
            .eq('user_id', context.userId)
            .in('job_id', [...batch]),
        ).catch(failedTarget),
    isManager
      ? noAssignments
      : readInBatches(projectIds, (batch) =>
          readCompleteRows(
            (from, to) =>
              admin
                .from('job_assignments')
                .select('job_id, jobs!inner(project_id, organization_id)')
                .eq('organization_id', context.orgId)
                .eq('user_id', context.userId)
                .eq('jobs.organization_id', context.orgId)
                .in('jobs.project_id', [...batch])
                .order('id')
                .range(from, to),
            LIST_ROW_CAP,
          ),
        ).catch(failedTarget),
  ]);
  const jobError = jobsResult.error ?? jobAssignmentsResult.error;
  const projectError = projectsResult.error ?? projectAssignmentsResult.error;
  if (jobError || projectError)
    logError('Failed to load work artifact attention targets', jobError ?? projectError);

  return {
    unavailable: (row: WorkArtifactAttentionRow) => (row.job_id ? jobError : projectError) !== null,
    jobs: new Map((jobsResult.data ?? []).map((job) => [job.id, job])),
    projects: new Map((projectsResult.data ?? []).map((project) => [project.id, project])),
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

type ReviewHolders = EffectiveResponsibilityHolder[] | null;
type AttentionTargets = NonNullable<Awaited<ReturnType<typeof readWorkArtifactAttentionTargets>>>;

function toWorkArtifactTasks(
  context: ActionContext,
  isManager: boolean,
  holdersByRevision: ReadonlyMap<string, ReviewHolders> | null,
  artifacts: WorkArtifactAttentionRow[],
  revisionRows: WorkArtifactRevisionAttentionRow[],
  defectRows: WorkDefectAttentionRow[],
  targets: AttentionTargets,
  leadScope: WorkLeadScope | null,
  ownRecordId: string | null,
): AttentionTask[] {
  const revisions = new Map(revisionRows.map((revision) => [revision.id, revision]));
  const defects = new Map(defectRows.map((defect) => [defect.revision_id, defect]));
  const { jobs, projects, assignedJobIds, assignedProjectIds } = targets;
  const tasks: AttentionTask[] = [];

  for (const artifact of artifacts) {
    if (!artifact.current_revision_id || targets.unavailable(artifact)) continue;
    const revision = revisions.get(artifact.current_revision_id);
    if (!revision || artifact.status === 'voided') continue;
    const live = { status: artifact.status, voided_as_draft: false };
    if (isHiddenCoworkerDraft(context, live, revision)) continue;
    const job = artifact.job_id ? jobs.get(artifact.job_id) : undefined;
    const project = artifact.project_id ? projects.get(artifact.project_id) : undefined;
    const targetLabel = workTargetLabel(job, project);
    const canAccessTarget =
      isManager ||
      (artifact.job_id
        ? assignedJobIds.has(artifact.job_id)
        : artifact.project_id !== null && assignedProjectIds.has(artifact.project_id));

    const holders = holdersByRevision?.get(revision.id) ?? null;
    const { leads, targetHref } = reviewTarget(artifact, job, project, leadScope, canAccessTarget);
    // Every Admin sees a review no holder can reach. Only `authorizeReviewer` decides who approves.
    const fallback = canAdminister(context.role) && !holders?.length;
    const mayReview =
      holders &&
      revision.created_by !== context.userId &&
      (leads || (canAccessTarget && holders.some((holder) => holder.userId === context.userId)));
    if (artifact.status === 'submitted' && holdersByRevision && (fallback || mayReview)) {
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
      canAccessTarget || (ownRecordId !== null && defect?.responsible_employee_record_id === ownRecordId);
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

/**
 * The waiting artifacts the caller may see: every one for the office, else
 * those their own session returns. It is asked by id alone: a read by status makes
 * row level security judge every artifact the organization ever had, and a filter
 * on the organization can pull the read onto that history. The filter is not
 * needed: the ids come from read_attention_first_sets, which checks the
 * organization, and row level security still decides. Null when the read failed.
 */
async function visibleWaitingArtifacts(
  context: ActionContext,
  artifacts: AttentionFirstSets['artifacts'],
): Promise<WorkArtifactAttentionRow[] | null> {
  if (canDoOfficeWork(context.role) || !artifacts.length) return artifacts;
  const session = await createSupabaseServerClient();
  const visible = await readInBatches(
    artifacts.map((artifact) => artifact.id),
    (batch) =>
      session
        .from('work_artifacts')
        .select('id')
        .in('id', [...batch]),
  );
  if (visible.error) {
    logError('Failed to load work artifact attention contexts', visible.error);
    return null;
  }
  const visibleIds = new Set(visible.data.map((artifact) => artifact.id));
  return artifacts.filter((artifact) => visibleIds.has(artifact.id));
}

async function readHolderAssignments(admin: AdminClient, orgId: string, filters: string[]) {
  const { data, error } = await readInBatches(
    filters,
    (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('job_assignments')
            .select('user_id, job_id, jobs!inner(project_id)')
            .eq('organization_id', orgId)
            .eq('jobs.organization_id', orgId)
            .or(batch.join(','), { referencedTable: 'jobs' })
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    'text',
  );
  if (error) {
    logError('Failed to load review holder assignments', error);
    return null;
  }
  return new Set(
    data.flatMap(({ user_id, job_id, jobs }) => [
      `id.eq.${job_id}:${user_id}`,
      `project_id.eq.${jobs.project_id}:${user_id}`,
    ]),
  );
}

export async function deriveWorkArtifactTasks(
  context: ActionContext,
  first: Pick<AttentionFirstSets, 'artifacts' | 'due_defects' | 'approvals' | 'own_record_id'>,
): Promise<DerivedTasks> {
  const admin = createSupabaseAdminClient();
  const isManager = canDoOfficeWork(context.role);
  const artifactReader = isManager ? admin : await createSupabaseServerClient();
  // The first sets name every due defect of the organization; an employee's
  // tasks keep only the defects of artifacts that artifactReader returns for them.
  const dueRevisionIds = first.due_defects.map((defect) => defect.revision_id);
  const [waitingArtifacts, dueArtifactsResult] = await Promise.all([
    visibleWaitingArtifacts(context, first.artifacts).catch(failedWorkRead),
    readInBatches(dueRevisionIds, (batch) =>
      artifactReader
        .from('work_artifacts')
        .select('id, job_id, project_id, status, kind, current_revision_id, version')
        .eq('organization_id', context.orgId)
        .neq('status', 'voided')
        .in('current_revision_id', [...batch]),
    ).catch(failedWorkRead),
  ]);
  if (dueArtifactsResult?.error)
    logError('Failed to load due-defect artifact contexts', dueArtifactsResult.error);
  const due = dueArtifactsResult && !dueArtifactsResult.error ? dueArtifactsResult.data : null;
  const missingSets: string[] = [];
  if (!waitingArtifacts) missingSets.push('artifacts');
  if (!due) missingSets.push('due_defects');
  const artifacts = [
    ...new Map(
      [...(waitingArtifacts ?? []), ...(due ?? [])].map((artifact) => [artifact.id, artifact]),
    ).values(),
  ];
  if (!artifacts.length) return { tasks: [], failed: missingSets.length > 0, missingSets };
  const [responsibilities, facts] = await Promise.all([
    first.approvals && artifacts.some((row) => row.status === 'submitted')
      ? loadResponsibilityRuntimeState(context.orgId).catch(failedWorkRead)
      : ('none' as const),
    readWorkArtifactTaskFacts(admin, context, isManager, artifacts).catch(failedWorkRead),
  ]);
  const unavailable = facts?.targets.unavailable ?? (() => true);
  if (waitingArtifacts?.some(unavailable)) missingSets.push('artifacts');
  if (due?.some(unavailable)) missingSets.push('due_defects');
  if (!facts) return { tasks: [], failed: true, missingSets };
  const holdersFor = responsibilities && responsibilities !== 'none' ? reviewHolders(responsibilities) : null;
  const holdersByRevision = new Map<string, ReviewHolders>(
    facts.revisions.map(({ id, created_by }) => [id, holdersFor ? holdersFor(created_by) : []]),
  );
  let reviewsAvailable = responsibilities !== null;
  if (canAdminister(context.role) && responsibilities && responsibilities !== 'none') {
    // Office holders can open every job. Only field holders need an assignment to this work.
    const isFieldHolder = ({ userId }: EffectiveResponsibilityHolder) =>
      responsibilities.roleByUser.get(userId) === 'employee';
    const fieldOnly = artifacts.flatMap(({ status, current_revision_id: id, job_id, project_id }) => {
      if (status !== 'submitted' || !id) return [];
      const holders = holdersByRevision.get(id);
      if (!holders?.length || !holders.every(isFieldHolder)) return [];
      return [{ id, holders, target: job_id ? `id.eq.${job_id}` : `project_id.eq.${project_id}` }];
    });
    const filters = fieldOnly.map((row) => row.target);
    const assigned = await readHolderAssignments(admin, context.orgId, filters).catch(failedWorkRead);
    if (!assigned) reviewsAvailable = false;
    else
      for (const { id, holders, target } of fieldOnly) {
        if (!holders.some(({ userId }) => assigned.has(`${target}:${userId}`))) holdersByRevision.set(id, []);
      }
  }
  const scopeFailed = facts.leadScope === 'load_failed';
  if (!reviewsAvailable || scopeFailed) missingSets.push('work_artifact_review');
  const tasks = toWorkArtifactTasks(
    context,
    isManager,
    reviewsAvailable ? holdersByRevision : null,
    scopeFailed
      ? artifacts.filter((row) => row.kind !== 'change_work' || row.status !== 'submitted')
      : artifacts,
    facts.revisions,
    due ? first.due_defects : [],
    facts.targets,
    facts.leadScope === 'load_failed' ? null : facts.leadScope,
    first.own_record_id,
  );
  return { tasks, failed: missingSets.length > 0, missingSets };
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
  return (await getWorkLeadScope(context).catch(failedWorkRead)) ?? 'load_failed';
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
  derivedProjectIds: string[],
  handCompletions: ReadonlyMap<string, string>,
  missingSets: string[],
): Promise<HandoverProjectRow[] | null> {
  const derivedProjectsResult = await readInBatches(derivedProjectIds, (batch) =>
    admin
      .from('projects')
      .select(
        'id, project_number, name, execution_version, execution_state_override, status_override, updated_at',
      )
      .eq('organization_id', context.orgId)
      .in('id', [...batch])
      .is('execution_state_override', null),
  ).catch(failedWorkRead);
  if (derivedProjectsResult?.error)
    logError('Failed to load derived project handover attention contexts', derivedProjectsResult.error);
  if (!derivedProjectsResult || derivedProjectsResult.error) missingSets.push('handover_candidates');
  const possibleProjects = [
    ...new Map(
      [
        ...explicitProjects,
        ...(derivedProjectsResult?.data ?? []).toSorted(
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

export async function deriveWorkHandoverTasks(
  context: ActionContext,
  { approvals }: Pick<AttentionFirstSets, 'approvals'>,
): Promise<DerivedTasks> {
  if (!approvals) return { tasks: [], failed: false };
  const { handover_jobs: jobs, handover_projects: explicitProjects } = approvals;
  // A project whose jobs are not all done is no handover yet, so nothing more is read for it.
  const derivedProjectIds = approvals.handover_candidates
    .filter(
      (candidate) =>
        resolveProjectHandoverExecutionState(
          null,
          null,
          candidate.child_states.map((child) => ({
            executionState: child.execution_state,
            status: child.status,
          })),
        ) === 'execution_complete',
    )
    .map((candidate) => candidate.project_id);
  if (!jobs.length && !explicitProjects.length && !derivedProjectIds.length) {
    return { tasks: [], failed: false };
  }
  const responsibilities = await loadResponsibilityRuntimeState(context.orgId);
  if (!responsibilities) return { tasks: [], failed: true };
  const holder = findEffectiveResponsibilityHolder(responsibilities, {
    responsibility: 'work_handover_review',
    actorUserId: context.userId,
  });
  if (!holder) return { tasks: [], failed: false };
  const admin = createSupabaseAdminClient();
  const handCompletions = new Map(
    explicitProjects.flatMap((project) => {
      const completedOn = latestHandCompletion(project.work_execution_events);
      return completedOn === null ? [] : [[project.id, completedOn] as const];
    }),
  );
  const missingSets: string[] = [];
  const projects = await resolveCompleteHandoverProjects(
    admin,
    context,
    explicitProjects,
    derivedProjectIds,
    handCompletions,
    missingSets,
  ).catch(failedWorkRead);
  const packages = await readHandoverPackageStates(admin, context, jobs, projects ?? []);
  if (!projects || !packages.projectPackages) missingSets.push('handover_projects');
  if (!packages.jobPackages || !packages.parentProjects) missingSets.push('handover_jobs');
  // A failed package lookup cannot stand in for a package that does not exist.
  const tasks = toWorkHandoverTasks(
    packages.jobPackages ? jobs.filter((job) => !job.project_id || packages.parentProjects) : [],
    projects && packages.projectPackages ? projects : [],
    packages.jobPackages ?? [],
    packages.projectPackages ?? [],
    packages.parentProjects ?? [],
  );
  return { tasks, failed: missingSets.length > 0, missingSets };
}

/** A null result withholds only the handovers that depend on that read. */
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
    ).catch(failedWorkRead),
    readInBatches(projectIds, (batch) =>
      admin
        .from('work_handover_packages')
        .select('id, project_id, state, version')
        .eq('organization_id', context.orgId)
        .in('project_id', [...batch]),
    ).catch(failedWorkRead),
    readInBatches(parentProjectIds, (batch) =>
      admin
        .from('projects')
        .select('id, project_number')
        .eq('organization_id', context.orgId)
        .in('id', [...batch]),
    ).catch(failedWorkRead),
  ]);
  const error = jobPackagesResult?.error ?? projectPackagesResult?.error ?? parentProjectsResult?.error;
  if (error) logError('Failed to load work handover attention package states', error);
  return {
    jobPackages: jobPackagesResult && !jobPackagesResult.error ? jobPackagesResult.data : null,
    projectPackages:
      projectPackagesResult && !projectPackagesResult.error ? projectPackagesResult.data : null,
    parentProjects: parentProjectsResult && !parentProjectsResult.error ? parentProjectsResult.data : null,
  };
}
