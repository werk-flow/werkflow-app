import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import type { AuthContext } from '@/lib/jobs/auth';
import {
  canHolderApproveTarget,
  type EffectiveResponsibilityHolder,
} from '@/lib/responsibilities/resolution';
import { effectiveResponsibilityIn, loadResponsibilityRuntimeState } from '@/lib/responsibilities/server';
import { isWorkLeadOf } from '@/lib/responsibilities/work-lead';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { toJson } from '@/lib/supabase/json';
import type { Json } from '@werkflow/database-types';

import { readArtifactForDetail } from './detail';
import type { WorkArtifactRow, WorkArtifactTarget } from './types';

// The one rule of who reviews whose Arbeitsnachweis: the review action asks it
// before it writes, the detail read answers with it whether to offer the review,
// and `Aufgaben` lists the review by its `reviewHolders`.

type OpenedArtifact = { artifact: Pick<WorkArtifactRow, 'kind'>; target: WorkArtifactTarget };
type ReviewAuthority = { success: true; snapshot: Json } | ActionFailure;
type ResponsibilityState = NonNullable<Awaited<ReturnType<typeof loadResponsibilityRuntimeState>>>;

/**
 * By author, the holders of the approval with access today who may review that
 * person's revisions; null for an author who left the organization, whose
 * revisions nobody reviews.
 */
export function reviewHolders(
  state: ResponsibilityState,
): (authorId: string) => EffectiveResponsibilityHolder[] | null {
  const holders = effectiveResponsibilityIn(state, 'work_artifact_approval').holders.filter((holder) =>
    state.recordByUser.has(holder.userId),
  );
  return (authorId) => {
    const authorRole = state.roleByUser.get(authorId);
    return authorRole
      ? holders.filter((holder) => canHolderApproveTarget(holder, authorId, authorRole))
      : null;
  };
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
  const state = await loadResponsibilityRuntimeState(context.orgId);
  if (!state) return { success: false, error: 'responsibility_load_failed' };
  const holders = reviewHolders(state)(authorId);
  if (!holders) return { success: false, error: 'work_artifact_author_not_active' };
  if (authorId === context.userId) return { success: false, error: 'self_approval_not_allowed' };
  const holder = holders.find((candidate) => candidate.userId === context.userId);
  if (holder) {
    return {
      success: true,
      snapshot: {
        responsibility: 'work_artifact_approval',
        holder: toJson(holder),
        configurationId: holder.source.configurationId,
      },
    };
  }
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
  const authority = await authorizeReviewOfAuthor(context, current.created_by, () =>
    Promise.resolve({ success: true, ...opened }),
  );
  if (authority.success) return true;
  return authority.error === 'load_failed' || authority.error === 'responsibility_load_failed' ? null : false;
}
