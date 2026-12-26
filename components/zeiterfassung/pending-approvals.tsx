'use client';

import { StaleRegion } from '@/components/shared/stale-region';
import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { reviewEntries, reviewChangeRequest } from '@/lib/time-tracking/review-actions';
import { readInBackground } from '@/lib/data/background-read-client';
import type { PendingSession, ChangeRequestWithDetails } from '@/lib/time-tracking/types';
import type { OrgRole } from '@/lib/roles';
import { useBanner } from '@/components/ui/banner';
import type { ActionResult } from '@/lib/action-result';
import { describeBatchRefusal, describeFailure } from '@werkflow/copy/action-messages';
import { useOptimisticList, type OptimisticList } from '@/hooks/use-optimistic-list';
import { useLiveView, type LiveViewResult, type LiveViewState } from '@/hooks/use-live-view';
import { createSaveEchoes, type SaveEchoes } from '@/lib/realtime/save-echoes';
import { reviewSaveEcho } from '@/lib/time-tracking/review-save-echo';
import { CORRECTION_TIMELINE_CONFLICT } from '@/lib/time-corrections/messages';
import { PendingApprovalsHeader, type ConfirmedSessions } from './pending-approvals-header';
import { combinePendingApprovalItems, PendingApprovalsList } from './pending-approvals-list';

interface PendingApprovalsProps {
  organizationId: string;
  isAdmin: boolean;
  currentUserRole: OrgRole;
  currentUserId: string;
}

type PendingApprovalData = {
  sessions: PendingSession[];
  changeRequests: ChangeRequestWithDetails[];
};

// The area's own sentences; describeFailure adds the shared ones
// (invalid_input, period_closed, ...) from lib/action-messages.ts.
const APPROVAL_ERROR_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  self_approval_not_allowed: 'Eigene Arbeitszeiten können nicht selbst freigegeben werden.',
  not_responsible: 'Du bist für diese Freigabe nicht mehr verantwortlich. Die Ansicht wurde aktualisiert.',
  fetch_failed: 'Die ausstehenden Anträge konnten nicht geladen werden.',
  not_authenticated: 'Bitte melde dich erneut an.',
  not_a_member: 'Du gehörst dieser Organisation nicht mehr an.',
  not_authorized: 'Du darfst diesen Antrag nicht bearbeiten.',
  request_not_found: 'Der Antrag wurde nicht gefunden.',
  request_already_reviewed: 'Der Antrag wurde bereits bearbeitet.',
  // An approval checks the entries again beside the time recorded on their days since.
  correction_timeline_conflict: CORRECTION_TIMELINE_CONFLICT,
  entry_not_pending: 'Ein Eintrag wurde bereits bearbeitet. Die Ansicht wurde aktualisiert.',
  unexpected_error: 'Die Freigabe konnte nicht gespeichert werden.',
};

const EMPTY_SESSIONS: PendingSession[] = [];
const EMPTY_CHANGE_REQUESTS: ChangeRequestWithDetails[] = [];
const getPendingItemId = (item: { id: string }) => item.id;

function getApprovalErrorMessage(error: string): string {
  return describeFailure(error, APPROVAL_ERROR_MESSAGES, 'Die Freigabe konnte nicht gespeichert werden.');
}

// The server reviews every entry of a selection or none of them.
function getEntryReviewErrorMessage(error: string): string {
  return describeBatchRefusal(error, getApprovalErrorMessage(error));
}

// A failed read says that the list could not load, never that a decision was not saved.
const READ_FAILURE = 'Die ausstehenden Anträge konnten nicht geladen werden.';
function getApprovalReadErrorMessage(error: string): string {
  return describeFailure(error, APPROVAL_ERROR_MESSAGES, READ_FAILURE);
}

async function readPendingApprovalData(
  organizationId: string,
  isAdmin: boolean,
  signal: AbortSignal,
): Promise<LiveViewResult<PendingApprovalData>> {
  try {
    // Fetch pending sessions (for all admin/manager)
    const sessionsResult = await readInBackground('pending-sessions', { organizationId }, signal);
    if (!sessionsResult.success) {
      return {
        ok: false,
        error: getApprovalReadErrorMessage(sessionsResult.error),
      };
    }

    // Fetch change requests (admin only)
    let changeRequests: ChangeRequestWithDetails[] = [];
    if (isAdmin) {
      const changeRequestsResult = await readInBackground(
        'pending-change-requests',
        { organizationId },
        signal,
      );
      if (!changeRequestsResult.success) {
        return {
          ok: false,
          error: getApprovalReadErrorMessage(changeRequestsResult.error),
        };
      }
      changeRequests = changeRequestsResult.requests;
    }

    return {
      ok: true,
      data: { sessions: sessionsResult.sessions, changeRequests },
    };
  } catch {
    // A transport failure; the server logs its own failures.
    return { ok: false, error: READ_FAILURE };
  }
}

type ReviewList = Pick<OptimisticList<unknown>, 'remove' | 'revert'>;

type PendingApprovalReviewsInput = {
  view: LiveViewState<PendingApprovalData>;
  sessionList: ReviewList;
  changeRequestList: ReviewList;
  setActionError: (error: string | null) => void;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  echoes: SaveEchoes;
};

/** The approve and reject handlers of the list, built on every render as before. */
function pendingApprovalReviews({
  view,
  sessionList,
  changeRequestList,
  setActionError,
  showBanner,
  echoes,
}: PendingApprovalReviewsInput) {
  // Confirmation appears only after the server accepted the review. Answers the refusal, or null.
  const review = async (
    list: ReviewList,
    ids: string[],
    write: () => Promise<ActionResult>,
    confirmation: string,
    describeRefusal: (error: string) => string,
  ): Promise<string | null> => {
    setActionError(null);
    view.invalidate();
    for (const id of ids) list.remove(id);
    const result = await write().catch(() => ({ success: false as const, error: 'unexpected_error' }));
    let refusal: string | null = null;
    if (result.success) {
      showBanner({ variant: 'success', message: confirmation });
    } else {
      // The caller shows the refusal where the review started: above the list or in the confirmation.
      list.revert(ids, describeRefusal(result.error), (message) => {
        refusal = message;
      });
    }
    // Read again: another session may have decided items meanwhile.
    await view.refresh();
    return refusal;
  };

  // The read after the review covers the review's own echo (rule 8 of the freshness contract).
  const reviewAndCover = async (entryIds: string[], decision: 'approved' | 'rejected') => {
    const result = await reviewEntries(entryIds, decision);
    if (result.success && result.stamp) echoes.expect(reviewSaveEcho(entryIds, result.stamp));
    return result;
  };

  const reviewPendingSession = (session: PendingSession, decision: 'approved' | 'rejected') =>
    review(
      sessionList,
      [session.id],
      () => reviewAndCover(session.entryIds, decision),
      decision === 'approved' ? 'Der Zeiteintrag wurde genehmigt.' : 'Der Zeiteintrag wurde abgelehnt.',
      getEntryReviewErrorMessage,
    ).then(setActionError);

  // One round trip for the confirmed entries; the server re-checks every one and refuses all when one
  // is no longer pending. The rows stay until the answer: the confirmation that shows a refusal sits
  // in the header, which only these rows keep open.
  const approveAllSessions = (confirmed: ConfirmedSessions) =>
    review(
      sessionList,
      [],
      () => reviewAndCover(confirmed.entryIds, 'approved'),
      `${confirmed.count} Zeiteinträge wurden genehmigt.`,
      getEntryReviewErrorMessage,
    );

  const reviewPendingChangeRequest = (request: ChangeRequestWithDetails, decision: 'approve' | 'reject') =>
    review(
      changeRequestList,
      [request.id],
      () => reviewChangeRequest(request.id, decision),
      decision === 'approve'
        ? 'Der Änderungsantrag wurde genehmigt.'
        : 'Der Änderungsantrag wurde abgelehnt.',
      getApprovalErrorMessage,
    ).then(setActionError);

  return { reviewPendingSession, approveAllSessions, reviewPendingChangeRequest };
}

/** An approve or reject failure above the list, while items exist. */
function PendingApprovalsActionError({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive flex items-center justify-between">
      <ErrorText>{message}</ErrorText>
      <Button
        variant="ghost"
        size="icon"
        label="Fehlermeldung ausblenden"
        onClick={onDismiss}
        className="size-auto p-1 text-destructive hover:text-destructive"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

export function PendingApprovals({
  organizationId,
  isAdmin,
  currentUserRole,
  currentUserId,
}: PendingApprovalsProps) {
  // Errors from approve/reject actions; read errors come from view.error.
  const [actionError, setActionError] = useState<string | null>(null);
  const { showBanner } = useBanner();
  const [echoes] = useState(createSaveEchoes);

  const view = useLiveView<PendingApprovalData>({
    tables: ['time_entries', 'entry_change_requests'],
    eventFilter: (event) => !echoes.covers(event),
    read: ({ signal }) => readPendingApprovalData(organizationId, isAdmin, signal),
    resetKey: `${organizationId}:${isAdmin ? 'admin' : 'manager'}`,
  });

  // A reviewed card leaves the list in the first frame. The overlay expires
  // when the authoritative read no longer carries the item and rolls back when
  // the server refuses, so the card returns together with the reason.
  const sessionList = useOptimisticList({
    items: view.data?.sessions ?? EMPTY_SESSIONS,
    getId: getPendingItemId,
    placement: { strategy: 'no-inserts' },
  });
  const changeRequestList = useOptimisticList({
    items: view.data?.changeRequests ?? EMPTY_CHANGE_REQUESTS,
    getId: getPendingItemId,
    placement: { strategy: 'no-inserts' },
  });
  const sessions = sessionList.items.map((row) => row.item);
  const changeRequests = changeRequestList.items.map((row) => row.item);
  const isInitialLoading = view.isLoading;
  const error = actionError ?? view.error;
  const listError = view.isStale ? actionError : error;

  const { reviewPendingSession, approveAllSessions, reviewPendingChangeRequest } = pendingApprovalReviews({
    view,
    sessionList,
    changeRequestList,
    setActionError,
    showBanner,
    echoes,
  });

  const allItems = combinePendingApprovalItems(sessions, changeRequests);

  return (
    <div
      className="space-y-3"
      data-testid="pending-approvals-panel"
      data-loaded={isInitialLoading ? 'false' : 'true'}
    >
      <StaleRegion stale={view.isStale} onRetry={view.replace} className="space-y-3">
        <PendingApprovalsHeader
          isInitialLoading={isInitialLoading}
          loadFailed={Boolean(error) && allItems.length === 0}
          itemCount={allItems.length}
          sessions={sessions}
          approveAllSessions={approveAllSessions}
          onRefresh={view.replace}
        />

        {/* Inline error message for operation failures (when items exist); a
          failed refresh shows as the stale notice instead. */}
        {listError && allItems.length > 0 && (
          <PendingApprovalsActionError message={listError} onDismiss={() => setActionError(null)} />
        )}

        <PendingApprovalsList
          isInitialLoading={isInitialLoading}
          error={error}
          allItems={allItems}
          onRetry={() => {
            setActionError(null);
            void view.replace();
          }}
          onRefresh={() => void view.refresh()}
          reviewPendingSession={reviewPendingSession}
          reviewPendingChangeRequest={reviewPendingChangeRequest}
          currentUserRole={currentUserRole}
          currentUserId={currentUserId}
        />
      </StaleRegion>
    </div>
  );
}
