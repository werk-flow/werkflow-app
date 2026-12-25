import 'server-only';
import type { ActionResult } from '@/lib/action-result';
import type { ActionContext } from '@/lib/org/action-context';
import type { AdminClient } from '@/lib/supabase/admin';
import { loadApprovedCorrectionProjection } from '@/lib/time-corrections/approved-projection';
import { keepEffectiveFacts } from '@/lib/time-corrections/person-corrections';
import { correctionsReadFrom } from '@/lib/time-corrections/projection';
import {
  readProvisionalTimeCorrectionProjection,
  type ProvisionalTimeCorrectionProjection,
} from '@/lib/time-corrections/provisional-projection-read';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import { getCanonicalTimeEntries } from './canonical-entries';
import type { TimeEntry, TimeEntryStatus } from './types';

// The projections the window read (entry-window-read.ts) reads beside the
// legacy rows. The caller authorizes the organization and the subject first.

/**
 * Canonical entries, approved corrections and pending corrections of the
 * window, started together. A status filter other than approved skips the
 * first two, and any status filter skips the pending corrections. The approved
 * corrections keep only the facts of each person's effective employee record,
 * the one the canonical read found for them (`keepEffectiveFacts`): the week,
 * the member status and the whole organization's day alike.
 */
export async function readWindowProjections(
  admin: AdminClient,
  context: ActionContext,
  input: {
    from: string;
    to: string;
    /** Where segments and approved corrections are read to: the window's end, or the next midnight that closes its last day. */
    readTo: string;
    status: TimeEntryStatus | undefined;
    /** The one person whose time is read, an employee's own; undefined for the whole organization. */
    effectiveUserId: string | undefined;
  },
): Promise<
  [
    ActionResult<{ entries: TimeEntry[] }, 'load_failed'>,
    TimeCorrectionApplicationProjection[],
    ProvisionalTimeCorrectionProjection,
  ]
> {
  const organizationId = context.orgId;
  const { from, to, status, effectiveUserId } = input;
  if (status && status !== 'approved') {
    return [{ success: true, entries: [] }, [], { entries: [], sources: [] }];
  }
  const [canonical, applications, provisional] = await Promise.all([
    getCanonicalTimeEntries({ organizationId, from, to: input.readTo, userId: effectiveUserId }),
    loadApprovedCorrectionProjection(admin, {
      organizationId,
      from: correctionsReadFrom(from),
      to: input.readTo,
      ...(effectiveUserId ? { userIds: [effectiveUserId] } : {}),
    }),
    status
      ? Promise.resolve({ entries: [], sources: [] })
      : readProvisionalTimeCorrectionProjection(context, { from, to, userId: effectiveUserId }),
  ]);
  return [
    canonical,
    canonical.success ? keepEffectiveFacts(applications, canonical.recordByUser) : [],
    provisional,
  ];
}
