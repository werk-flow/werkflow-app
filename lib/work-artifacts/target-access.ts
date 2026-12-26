import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { readJobAssignmentOfUser, readOrganizationJob } from '@/lib/jobs/job-access-reads';
import type { ActionContext } from '@/lib/org/action-context';
import { isWorkLeadOf } from '@/lib/responsibilities/work-lead';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { WorkArtifactTarget } from './types';

/** A job or project of the caller's organization, read with the assignments the caller has on it. */
type TargetWithAssignments = { assigned: readonly unknown[] };

/** The rule below over a target that was read together with the caller's assignments; null when there is none. */
export function mayWriteTarget(context: ActionContext, target: TargetWithAssignments | null): boolean {
  return Boolean(target && (context.isManagerOrAbove || target.assigned.length > 0));
}

/**
 * Whether the caller may read and write Arbeitsnachweise of a job or project:
 * the target belongs to the caller's organization, and a field worker is
 * assigned to the job, or to a job of the project. A failed read is never a
 * refusal: the caller sees that the check could not run.
 */
export async function authorizeWorkArtifactTarget(
  context: ActionContext,
  target: WorkArtifactTarget,
): Promise<ActionResult<object, 'not_authorized' | 'load_failed'>> {
  const admin = createSupabaseAdminClient();
  const allowed = { success: true } as const;
  const refused = { success: false, error: 'not_authorized' } as const;
  const loadFailed = { success: false, error: 'load_failed' } as const;
  if (target.targetType === 'job') {
    const { data: job, error: jobError } = await readOrganizationJob(context.orgId, target.targetId);
    if (jobError) return loadFailed;
    if (!job) return refused;
    if (context.isManagerOrAbove) return allowed;
    const { data: assignment, error: assignmentError } = await readJobAssignmentOfUser(
      context.orgId,
      target.targetId,
      context.userId,
    );
    if (assignmentError) return loadFailed;
    return assignment ? allowed : refused;
  }
  const { data: project, error: projectError } = await loggedRead(
    'authorizeWorkArtifactTarget: projects read failed',
    admin
      .from('projects')
      .select('id')
      .eq('id', target.targetId)
      .eq('organization_id', context.orgId)
      .maybeSingle(),
  );
  if (projectError) return loadFailed;
  if (!project) return refused;
  if (context.isManagerOrAbove) return allowed;
  const { data: assignedJob, error: assignedJobError } = await loggedRead(
    'authorizeWorkArtifactTarget: jobs read failed',
    admin
      .from('jobs')
      .select('job_assignments!inner(id)')
      .eq('project_id', target.targetId)
      .eq('organization_id', context.orgId)
      .eq('job_assignments.user_id', context.userId)
      .limit(1)
      .maybeSingle(),
  );
  if (assignedJobError) return loadFailed;
  return assignedJob ? allowed : refused;
}

/**
 * `authorizeWorkArtifactTarget` in one read, for the save, which waits for it
 * before it writes. The office needs no assignment, so the function above is
 * one read for it already. A reader keeps that function: its two job reads
 * are shared with the other readers of the same request.
 */
export async function authorizeWorkArtifactSave(
  context: ActionContext,
  target: WorkArtifactTarget,
): Promise<ActionResult<object, 'not_authorized' | 'load_failed'>> {
  if (context.isManagerOrAbove) return authorizeWorkArtifactTarget(context, target);
  const admin = createSupabaseAdminClient();
  const { data, error } =
    target.targetType === 'job'
      ? await loggedRead(
          'authorizeWorkArtifactSave: jobs read failed',
          admin
            .from('jobs')
            .select('assigned:job_assignments(id)')
            .eq('id', target.targetId)
            .eq('organization_id', context.orgId)
            .eq('assigned.organization_id', context.orgId)
            .eq('assigned.user_id', context.userId)
            .maybeSingle(),
        )
      : await loggedRead(
          'authorizeWorkArtifactSave: projects read failed',
          admin
            .from('projects')
            .select('assigned:jobs(id, job_assignments!inner(id))')
            .eq('id', target.targetId)
            .eq('organization_id', context.orgId)
            .eq('assigned.organization_id', context.orgId)
            .eq('assigned.job_assignments.user_id', context.userId)
            .limit(1, { referencedTable: 'assigned' })
            .maybeSingle(),
        );
  if (error) return { success: false, error: 'load_failed' };
  return mayWriteTarget(context, data) ? { success: true } : { success: false, error: 'not_authorized' };
}

/** Who may not write the work may still read it as its „Projektleitung“. */
export async function authorizeLeadRead(
  context: ActionContext,
  target: WorkArtifactTarget,
): Promise<ActionResult<{ via: 'lead' }, 'not_authorized' | 'load_failed'>> {
  const lead = await isWorkLeadOf(context, target);
  if (lead === 'load_failed') return { success: false, error: 'load_failed' };
  return lead ? { success: true, via: 'lead' } : { success: false, error: 'not_authorized' };
}

/**
 * Whether the caller may read the Arbeitsnachweise of a job or project, and
 * how: `work` for who may write them, `lead` for the work's „Projektleitung“,
 * who only reads them to review (authorizeWorkArtifactTarget refuses the lead
 * every write).
 */
export async function authorizeWorkArtifactRead(
  context: ActionContext,
  target: WorkArtifactTarget,
): Promise<ActionResult<{ via: 'work' | 'lead' }, 'not_authorized' | 'load_failed'>> {
  const access = await authorizeWorkArtifactTarget(context, target);
  if (access.success) return { success: true, via: 'work' };
  return access.error === 'not_authorized' ? authorizeLeadRead(context, target) : access;
}
