'use client';

import { useState } from 'react';
import {
  cancelApprovedVacationRequest,
  decideVacationRequest,
  type ApproverVacationRequest,
} from '@/lib/vacation/actions';
import { useBanner } from '@/components/ui/banner';
import { describeFailure } from '@werkflow/copy/action-messages';
import { closedMonthsNote } from '@/components/zeiterfassung/closed-months-note';
import type { useBusyIds } from '@/hooks/use-busy-id';
import type { OptimisticList } from '@/hooks/use-optimistic-list';

// The area's own sentences; describeFailure adds the shared ones
// (invalid_input, period_closed, ...) from lib/action-messages.ts.
const DECISION_ERROR_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  self_approval_not_allowed: 'Eigene Urlaubsanträge können nicht selbst freigegeben werden.',
  not_responsible:
    'Du bist für diese Urlaubsfreigabe nicht mehr verantwortlich. Die Ansicht wurde aktualisiert.',
  reason_required: 'Bitte gib einen Grund an.',
  request_not_pending: 'Der Antrag ist nicht mehr offen.',
  request_not_approved: 'Der Antrag ist nicht mehr genehmigt.',
  request_not_found: 'Der Antrag wurde nicht gefunden.',
  target_not_found: 'Die Person wurde nicht gefunden.',
  not_authenticated: 'Bitte melde dich erneut an.',
  not_a_member: 'Du gehörst dieser Organisation nicht mehr an.',
  load_failed: 'Die Anträge konnten nicht geladen werden.',
  fetch_failed: 'Die Anträge konnten nicht geladen werden.',
  update_failed: 'Die Entscheidung konnte nicht gespeichert werden.',
  unexpected_error: 'Die Entscheidung konnte nicht gespeichert werden.',
};

export type VacationReasonDialogState =
  | { mode: 'closed' }
  | { mode: 'reject'; item: ApproverVacationRequest }
  | { mode: 'cancel'; item: ApproverVacationRequest };

type VacationApprovalOptimisticList = Pick<OptimisticList<unknown>, 'remove' | 'revert'>;

type VacationApprovalDecisionsInput = {
  view: { invalidate: () => void; refresh: () => Promise<void> };
  busy: Pick<ReturnType<typeof useBusyIds>, 'isBusy' | 'run'>;
  pendingList: VacationApprovalOptimisticList;
  approvedList: VacationApprovalOptimisticList;
  /** Admin and Büro plan the work an approved vacation affects; other approvers do not. */
  plansWork: boolean;
};

/** A decision saved here, with what the office should read about it. */
export type DecidedVacation = {
  item: ApproverVacationRequest;
  decision: 'approved' | 'cancelled';
  /** The closed months that do not count the decision. */
  closedNote: string | null;
};

type VacationApprovalDecisions = {
  actionError: string | null;
  reasonDialog: VacationReasonDialogState;
  setReasonDialog: (state: VacationReasonDialogState) => void;
  dialogError: string | null;
  setDialogError: (error: string | null) => void;
  handleApprove: (item: ApproverVacationRequest) => Promise<void>;
  handleReasonSubmit: (reason: string) => Promise<void>;
  /**
   * The approvals made here, with the visits they affect, and the cancellations
   * a closed month misses, each until the approver closes it. Both are office
   * work: only Admin and Büro get them.
   */
  decidedHere: DecidedVacation[];
  dismissDecided: (requestId: string) => void;
};

function vacationDecisionFailure(error: string): string {
  return describeFailure(error, DECISION_ERROR_MESSAGES, 'Die Entscheidung konnte nicht gespeichert werden.');
}

function approvalFailure(error: string): string {
  return describeFailure(error, DECISION_ERROR_MESSAGES, 'Die Freigabe konnte nicht gespeichert werden.');
}

function reasonDecisionConfirmation(mode: 'reject' | 'cancel', item: ApproverVacationRequest): string {
  return mode === 'reject'
    ? `Der Urlaubsantrag von ${item.personName} wurde abgelehnt.`
    : `Der Urlaub von ${item.personName} wurde storniert.`;
}

// The approver's decisions: approve in place, reject or cancel through the
// reason dialog, each with its optimistic removal, banner and follow-up read.
export function useVacationApprovalDecisions({
  view,
  busy,
  pendingList,
  approvedList,
  plansWork,
}: VacationApprovalDecisionsInput): VacationApprovalDecisions {
  const { showBanner } = useBanner();
  const [actionError, setActionError] = useState<string | null>(null);
  const [reasonDialog, setReasonDialog] = useState<VacationReasonDialogState>({
    mode: 'closed',
  });
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [decidedHere, setDecidedHere] = useState<DecidedVacation[]>([]);
  const refetch = view.refresh;
  const dismissDecided = (requestId: string) =>
    setDecidedHere((current) => current.filter((decided) => decided.item.request.id !== requestId));

  // The card leaves in the first frame. The confirmation appears only after
  // the server accepted the decision; a refusal brings the card back with the
  // reason.
  const handleApprove = async (item: ApproverVacationRequest) => {
    const requestId = item.request.id;
    if (busy.isBusy(requestId)) return;
    setActionError(null);
    view.invalidate();
    pendingList.remove(requestId);
    await busy.run(requestId, async () => {
      const result = await decideVacationRequest({
        requestId,
        decision: 'approve',
      }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
      if (result.success) {
        showBanner({
          variant: 'success',
          message: `Der Urlaubsantrag von ${item.personName} wurde genehmigt.`,
        });
        const closedNote = closedMonthsNote(result.closedMonths, 'office');
        // The server names closed months only to Admin and Büro, so a note counts
        // even when this page still holds the approver's earlier role.
        if (plansWork || closedNote) {
          setDecidedHere((current) => [...current, { item, decision: 'approved', closedNote }]);
        }
      } else {
        // One failure, one surface: the section-level error survives the follow-up
        // refetch even when the acted-on card disappears (the section deliberately
        // stays mounted while an actionError is set).
        pendingList.revert(requestId, approvalFailure(result.error), setActionError);
      }
      await refetch();
    });
  };

  // A decision with a reason keeps its dialog open and pending until the
  // server answers, so a refused write never discards the typed reason.
  const handleReasonSubmit = async (reason: string) => {
    if (reasonDialog.mode === 'closed') return;
    const { item, mode } = reasonDialog;
    const requestId = item.request.id;
    setDialogError(null);
    await busy.run(requestId, async () => {
      const result = await (
        mode === 'reject'
          ? decideVacationRequest({ requestId, decision: 'reject', comment: reason })
          : cancelApprovedVacationRequest({ requestId, reason })
      ).catch(() => ({ success: false as const, error: 'unexpected_error' }));
      if (!result.success) {
        setDialogError(vacationDecisionFailure(result.error));
        return;
      }
      view.invalidate();
      (mode === 'reject' ? pendingList : approvedList).remove(requestId);
      setReasonDialog({ mode: 'closed' });
      showBanner({ variant: 'success', message: reasonDecisionConfirmation(mode, item) });
      // A cancellation ends what its approval above still shows.
      dismissDecided(requestId);
      const closedNote = closedMonthsNote(result.closedMonths, 'office');
      if (closedNote) setDecidedHere((current) => [...current, { item, decision: 'cancelled', closedNote }]);
      await refetch();
    });
  };

  return {
    actionError,
    reasonDialog,
    setReasonDialog,
    dialogError,
    setDialogError,
    handleApprove,
    handleReasonSubmit,
    decidedHere,
    dismissDecided,
  };
}
