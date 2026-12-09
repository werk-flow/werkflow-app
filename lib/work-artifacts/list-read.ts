import type { ActionFailure } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import 'server-only';
import { pageRevision } from './detail';
import { isHiddenCoworkerDraft } from './field-visibility';
import { authorizeWorkArtifactRead } from './target-access';
import type { WorkArtifactSummary, WorkArtifactTarget } from './types';

export async function readWorkArtifacts(
  context: ActionContext,
  target: WorkArtifactTarget,
): Promise<{ success: true; artifacts: WorkArtifactSummary[] } | ActionFailure> {
  const access = await authorizeWorkArtifactRead(context, target);
  if (!access.success) return access;
  const admin = createSupabaseAdminClient();
  const targetColumn = target.targetType === 'job' ? 'job_id' : 'project_id';
  const { data: artifacts, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('work_artifacts')
        .select('*')
        .eq('organization_id', context.orgId)
        .eq(targetColumn, target.targetId)
        .order('updated_at', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  const revisionIds = artifacts.flatMap((artifact) =>
    artifact.current_revision_id ? [artifact.current_revision_id] : [],
  );
  const revisionsResult = await readInBatches(revisionIds, (batch) =>
    admin
      .from('work_artifact_revisions')
      .select('*')
      .eq('organization_id', context.orgId)
      .in('id', [...batch]),
  );
  const loadError = error ?? revisionsResult.error;
  if (loadError) {
    logReadFailure('getWorkArtifacts: artifact or revision read failed', { code: loadError.code });
    return { success: false, error: 'work_artifacts_load_failed' };
  }
  const revisionById = new Map(revisionsResult.data.map((revision) => [revision.id, pageRevision(revision)]));
  return {
    success: true,
    artifacts: artifacts.flatMap((artifact) => {
      const revision = artifact.current_revision_id ? revisionById.get(artifact.current_revision_id) : null;
      if (!revision) return [];
      return isHiddenCoworkerDraft(context, artifact, revision)
        ? []
        : [{ ...artifact, currentRevision: revision }];
    }),
  };
}
