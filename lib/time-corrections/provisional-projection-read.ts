import 'server-only';

import type { ActionContext } from '@/lib/org/action-context';
import { getEffectiveResponsibilityHolderForActor } from '@/lib/responsibilities/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import {
  createPendingProjectionPort,
  loadPendingCorrectionProjection,
  type PendingCorrectionRequest,
} from './pending-projection';
import { isEffectiveFact, readRecordByUser } from './person-corrections';
import { correctionSourceId, type TimeCorrectionRequest, type TimeCorrectionSource } from './types';

// The provisional projection the time-tracking entry reads merge in: the
// pending corrections a caller may see, as provisional entries and as the
// sources they would change. The Server Action in actions.ts and the window
// read of lib/time-tracking/entry-window-read.ts call it with a caller they
// established; it reads no cookie.

export type ProvisionalTimeCorrectionProjection = {
  entries: TimeEntry[];
  sources: Array<{
    requestId: string;
    kind: TimeCorrectionRequest['kind'];
    sourceKind: TimeCorrectionSource['kind'];
    sourceId: string;
    awaitsCaller: boolean;
  }>;
};

/**
 * The proposed facts of the pending requests as provisional entries inside the window, an end at
 * midnight with the day it closes, as the recorded entries count it (`isInEntryWindow`).
 */
function provisionalEntries(
  pending: PendingCorrectionRequest[],
  window: { organizationId: string; fromMs: number; toMs: number; userId?: string | undefined },
  recordByUser: ReadonlyMap<string, string>,
): TimeEntry[] {
  return pending.flatMap((request) =>
    request.proposedSnapshot.facts.flatMap((fact) => {
      if (
        !isInEntryWindow(fact, window) ||
        (window.userId && fact.userId !== window.userId) ||
        !isEffectiveFact(fact, recordByUser)
      ) {
        return [];
      }
      return [
        {
          id: `proposal:${request.id}:${request.currentRevision}:${fact.factId}`,
          userId: fact.userId,
          organizationId: window.organizationId,
          entryType: fact.entryType,
          timestamp: fact.timestamp,
          isManual: true,
          jobId: fact.jobId,
          status: 'pending' as const,
          reviewedBy: null,
          reviewedAt: null,
          createdAt: request.updatedAt,
          updatedAt: request.updatedAt,
          activityKind: fact.activityKind ?? undefined,
          pendingCorrectionRequestId: request.id,
          pendingCorrectionKind: request.kind,
          isProvisionalCorrection: true,
        },
      ];
    }),
  );
}

/**
 * The pending corrections of a window the caller may see. The caller is
 * established; its organization is the projection's. Managers see every
 * pending request; an employee sees their own and, without a subject, those a
 * delegated time approval gives them. A bound that is no date fails the read: it
 * would bound nothing and show every pending correction.
 */
export async function readProvisionalTimeCorrectionProjection(
  context: ActionContext,
  input: { from: string; to: string; userId?: string | undefined },
): Promise<ProvisionalTimeCorrectionProjection> {
  const fromMs = Date.parse(input.from);
  const toMs = Date.parse(input.to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs))
    throw new Error('The window of the pending time corrections is no date range.');
  const organizationId = context.orgId;
  const callerRole = context.role;
  // Managers can view every pending request; an employee's own-subject
  // projection needs no delegated approval scope. Resolve it only for the
  // unfiltered employee view that may include another person's requests.
  const holder =
    callerRole === 'employee' && input.userId === undefined
      ? await getEffectiveResponsibilityHolderForActor({
          organizationId,
          responsibility: 'time_approval',
          actorUserId: context.userId,
        })
      : null;
  const admin = createSupabaseAdminClient();
  const projection = await loadPendingCorrectionProjection(createPendingProjectionPort(admin), {
    organizationId,
    subjectUserId: input.userId,
    caller: { userId: context.userId, role: callerRole, holder },
  });
  if (!projection) throw new Error('Pending time corrections could not be read completely.');
  if (projection.requests.length === 0) return { entries: [], sources: [] };
  // Only the requests filed on the record their subject holds now, and only
  // the facts of each person's effective record, show (`isEffectiveFact`).
  const people = new Set(
    projection.requests.flatMap((request) => [
      request.subjectUserId,
      ...request.proposedSnapshot.facts.map((fact) => fact.userId),
    ]),
  );
  const recordByUser = await readRecordByUser(admin, organizationId, [...people]);
  const pending = projection.requests.filter((request) =>
    isEffectiveFact(
      { userId: request.subjectUserId, employeeRecordId: request.subjectEmployeeRecordId },
      recordByUser,
    ),
  );
  const requestById = new Map(pending.map((request) => [request.id, request]));
  const sources = projection.sources.flatMap((source) => {
    const sourceId = correctionSourceId(source);
    const request = requestById.get(source.request_id);
    return sourceId && request && source.revision === request.currentRevision
      ? [
          {
            requestId: request.id,
            kind: request.kind,
            sourceKind: source.source_kind,
            sourceId,
            awaitsCaller: request.awaitsCaller,
          },
        ]
      : [];
  });
  return {
    entries: provisionalEntries(
      pending,
      { organizationId, fromMs, toMs, userId: input.userId },
      recordByUser,
    ),
    sources,
  };
}
