import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import { composeReadinessForTarget } from '@/lib/dispatch/readiness-target';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import 'server-only';
import { loadEntityOptions, loadOwnOwnerOption } from './options';
import { knownWorkError } from './read-errors';
import { parseWorkLifecycleSnapshot, type WorkLifecycleSnapshot, type WorkTargetType } from './types';

export async function readWorkLifecycleSnapshot(
  context: ActionContext,
  input: { targetType: WorkTargetType; targetId: string },
  readinessContext?: ActionContext,
): Promise<ActionResult<{ snapshot: WorkLifecycleSnapshot }>> {
  const admin = createSupabaseAdminClient();
  const targetColumn = input.targetType === 'job' ? 'job_id' : 'project_id';
  let loadErrorCode = 'work_snapshot_load_failed';
  const results = await Promise.all([
    admin.rpc('get_work_lifecycle_snapshot', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_target_type: input.targetType,
      p_target_id: input.targetId,
    }),
    context.isManagerOrAbove
      ? loadEntityOptions(context.orgId, context.userId)
      : loadOwnOwnerOption(context.orgId, context.userId),
    input.targetType === 'job'
      ? composeReadinessForTarget({
          admin,
          ...(readinessContext ? { context: readinessContext } : {}),
          orgId: context.orgId,
          occurrenceId: null,
          jobId: input.targetId,
          assessPeople: context.isManagerOrAbove,
        })
      : Promise.resolve(null),
    admin
      .from('work_blockers')
      .select('*')
      .eq('organization_id', context.orgId)
      .eq(targetColumn, input.targetId)
      .eq('state', 'resolved')
      .order('resolved_at', { ascending: false })
      .limit(10),
  ]).catch((error: unknown) => {
    loadErrorCode =
      error instanceof Error && error.message === 'work_options_load_failed'
        ? error.message
        : 'work_snapshot_load_failed';
    logError('Failed to load work lifecycle options', loadErrorCode);
    return null;
  });
  if (!results) {
    return { success: false, error: loadErrorCode };
  }
  const [snapshotResult, options, readinessResult, resolvedBlockersResult] = results;
  if (snapshotResult.error || !snapshotResult.data || resolvedBlockersResult.error) {
    logReadErrors(
      'getWorkLifecycleSnapshot: read failed',
      snapshotResult.error,
      resolvedBlockersResult.error,
    );
    return {
      success: false,
      error:
        readinessContext && snapshotResult.error?.message.includes('work_snapshot_not_authorized')
          ? 'not_authorized'
          : (knownWorkError(snapshotResult.error ?? resolvedBlockersResult.error) ?? 'work_action_failed'),
    };
  }
  const parsedSnapshot = parseWorkLifecycleSnapshot(snapshotResult.data);
  if (!parsedSnapshot.success) {
    logError('Failed to parse work lifecycle snapshot', parsedSnapshot.error);
    return parsedSnapshot;
  }
  return {
    success: true,
    snapshot: {
      ...parsedSnapshot.snapshot,
      ...options,
      resolvedBlockers: resolvedBlockersResult.data ?? [],
      readiness: readinessResult?.success ? readinessResult.readiness : null,
      readinessLoadFailed: readinessResult !== null && !readinessResult.success,
    },
  };
}
