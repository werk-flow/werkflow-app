import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import type { AuthContext } from '@/lib/jobs/auth';
import { authorizeResponsibilityForTarget } from '@/lib/responsibilities/server';
import type {
  EffectiveResponsibility,
  EffectiveResponsibilityHolder,
} from '@/lib/responsibilities/resolution';
import { isWorkLeadOf } from '@/lib/responsibilities/work-lead';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { toJson } from '@/lib/supabase/json';
import type { Json } from '@werkflow/database-types';

import { readArtifactForDetail } from './detail';
import type { WorkArtifactRow, WorkArtifactTarget } from './types';

// The one rule of who reviews whose Arbeitsnachweis: the review action asks it
// before it writes, and the detail read answers with it whether to offer the review.

type OpenedArtifact = { artifact: Pick<WorkArtifactRow, 'kind'>; target: WorkArtifactTarget };
type ReviewAuthority = { success: true; snapshot: Json; holderAcceptedByDatabase?: boolean } | ActionFailure;

/**
 * Whether the database's own holder check (`app_private.work_artifact_actor_can_approve`)
 * accepts this holder too: it counts nobody with an exit date set, planned ones
 * included, nor the substitute of a default holder with one.
 */
function isAcceptedByDatabase(
  holder: EffectiveResponsibilityHolder,
  { holders }: EffectiveResponsibility,
): boolean {
  const { source } = holder;
  if (!holder.isLastingHolder) return false;
  if (source.kind !== 'delegation' || source.inheritedSource.kind !== 'role_default') return true;
  return holders.some(
    (other) => other.employeeRecordId === source.delegatedFromEmployeeRecordId && other.isLastingHolder,
  );
}

/** The caller leads the work of this Regie- oder Änderungsnachweis; otherwise `not_responsible`. */
async function authorizeLeadReview(context: AuthContext, opened: OpenedArtifact): Promise<ReviewAuthority> {
  if (opened.artifact.kind !== 'change_work') return { success: false, error: 'not_responsible' };
  const lead = await isWorkLeadOf(context, opened.target);
  if (lead === 'load_failed') return { success: false, error: 'load_failed' };
  return lead
    ? { success: true, snapshot: { responsibility: 'work_lead', target: toJson(opened.target) } }
    : { success: false, error: 'not_responsible' };
}

/**
 * The caller's authority over a revision of this author, as the snapshot the
 * action records: a holder of the approval responsibility, or the work's
 * „Projektleitung“ on a Regie- oder Änderungsnachweis. Nobody reviews their
 * own revision. `open` gives the Arbeitsnachweis, asked for only when the lead
 * rule decides.
 */
async function authorizeReviewOfAuthor(
  context: AuthContext,
  authorId: string,
  open: () => Promise<({ success: true } & OpenedArtifact) | ActionFailure>,
): Promise<ReviewAuthority> {
  const { data: membership, error: membershipError } = await loggedRead(
    'authorizeReviewOfAuthor: organization_members read failed',
    createSupabaseAdminClient()
      .from('organization_members')
      .select('role')
      .eq('organization_id', context.orgId)
      .eq('user_id', authorId)
      .maybeSingle(),
  );
  if (membershipError) return { success: false, error: 'load_failed' };
  if (!membership) return { success: false, error: 'work_artifact_author_not_active' };
  const approval = await authorizeResponsibilityForTarget({
    organizationId: context.orgId,
    responsibility: 'work_artifact_approval',
    actorUserId: context.userId,
    targetUserId: authorId,
    targetRole: membership.role,
  });
  if (approval.success) {
    return {
      success: true,
      snapshot: {
        responsibility: 'work_artifact_approval',
        holder: toJson(approval.holder),
        configurationId: approval.effective.configurationId,
      },
      holderAcceptedByDatabase: isAcceptedByDatabase(approval.holder, approval.effective),
    };
  }
  if (approval.error !== 'not_responsible') return approval;
  const opened = await open();
  return opened.success ? authorizeLeadReview(context, opened) : opened;
}

/** The caller's authority to approve, reject or send back this revision. */
export async function authorizeReviewer(
  context: AuthContext,
  input: { artifactId: string; revisionId: string },
): Promise<ReviewAuthority> {
  const admin = createSupabaseAdminClient();
  const { data: revision, error: revisionError } = await loggedRead(
    'authorizeReviewer: work_artifact_revisions read failed',
    admin
      .from('work_artifact_revisions')
      .select('created_by')
      .eq('id', input.revisionId)
      .eq('organization_id', context.orgId)
      .maybeSingle(),
  );
  if (revisionError) return { success: false, error: 'load_failed' };
  if (!revision) return { success: false, error: 'work_artifact_not_found' };
  return authorizeReviewOfAuthor(context, revision.created_by, () =>
    readArtifactForDetail(admin, context, input.artifactId),
  );
}

/**
 * Whether the caller may review the submitted revision the detail shows, by
 * the rule above. A caller who reads the work only as its lead (`via`) reviews
 * only as its lead: the database refuses a holder who cannot open the work.
 * Null when a read of the rule failed.
 */
export async function canReviewArtifact(
  context: AuthContext,
  opened: { artifact: WorkArtifactRow; target: WorkArtifactTarget },
  revisions: ReadonlyArray<{ id: string; created_by: string }>,
  via: 'work' | 'lead',
): Promise<boolean | null> {
  const { artifact } = opened;
  const current = revisions.find((revision) => revision.id === artifact.current_revision_id);
  if (!current || artifact.status !== 'submitted') return false;
  if (via === 'lead' && artifact.kind !== 'change_work') return false;
  // The rule refuses every author, whoever holds the approval, so an own revision needs no read.
  if (current.created_by === context.userId) return false;
  let authority = await authorizeReviewOfAuthor(context, current.created_by, () =>
    Promise.resolve({ success: true, ...opened }),
  );
  // The database still accepts such a holder as the lead of the work.
  if (authority.success && authority.holderAcceptedByDatabase === false)
    authority = await authorizeLeadReview(context, opened);
  if (authority.success) return true;
  return authority.error === 'load_failed' || authority.error === 'responsibility_load_failed' ? null : false;
}
