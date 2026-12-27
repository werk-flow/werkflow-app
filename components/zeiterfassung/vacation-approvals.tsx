'use client';

import { SavedAbsenceNote } from '@/components/zeiterfassung/saved-absence-note';
import { StaleRegion } from '@/components/shared/stale-region';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Section } from '@/components/shared/section';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { ApproverVacationRequest } from '@/lib/vacation/actions';
import { readInBackground } from '@/lib/data/background-read-client';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useLiveView, type LiveViewState, type LiveViewResult } from '@/hooks/use-live-view';
import { DAILY_TARGET_LIVE_TABLES } from '@/lib/personnel/targets';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import {
  useVacationApprovalDecisions,
  type DecidedVacation,
  type VacationReasonDialogState,
} from './use-vacation-approvals';
import { VacationApprovalList } from './vacation-approvals-list';
import { ApprovalListSkeleton } from './vacation-approvals-layout';
import { AbsenceAffectedVisits } from '@/components/kalender/absence-affected-visits';

const EMPTY_REQUESTS: ApproverVacationRequest[] = [];
const getVacationRequestId = (item: ApproverVacationRequest) => item.request.id;

type ApproverVacationLists = {
  pending: ApproverVacationRequest[];
  approved: ApproverVacationRequest[];
};

async function readApproverVacationLists(
  signal: AbortSignal,
): Promise<LiveViewResult<ApproverVacationLists>> {
  const [pendingResult, approvedResult] = await Promise.all([
    readInBackground('pending-vacation-for-approver', {}, signal),
    readInBackground('decidable-approved-vacation', {}, signal),
  ]);
  if (!pendingResult.success || !approvedResult.success) {
    return { ok: false };
  }
  return {
    ok: true,
    data: {
      pending: pendingResult.requests,
      approved: approvedResult.requests,
    },
  };
}

/** The reason dialog's title, description and confirm label for a rejection or a cancellation. */
function reasonDialogCopy(reasonDialog: Exclude<VacationReasonDialogState, { mode: 'closed' }>): {
  title: string;
  description: string;
  confirmLabel: string;
} {
  return {
    title: reasonDialog.mode === 'reject' ? 'Urlaubsantrag ablehnen' : 'Genehmigten Urlaub stornieren',
    description:
      reasonDialog.mode === 'reject'
        ? `Der Antrag von ${reasonDialog.item.personName} wird mit Begründung abgelehnt.`
        : `Die Stornierung stellt die verbrauchten Urlaubstage von ${reasonDialog.item.personName} nachvollziehbar wieder her.`,
    confirmLabel: reasonDialog.mode === 'reject' ? 'Ablehnen' : 'Stornieren',
  };
}

/** The approver's vacation queue; `plansWork` (Admin, Büro) also shows the visits an approval affects. */
export function VacationApprovals({
  plansWork,
  approvedSlot,
}: {
  plansWork: boolean;
  /** Inline for leave alone. With time approvals the slot mounts after their lists. */
  approvedSlot?: HTMLDivElement | null | undefined;
}) {
  // Guards a second decision on the same request while its write runs.
  const busy = useBusyIds();

  const view = useLiveView<ApproverVacationLists>({
    // The requests and every source of a daily target: a request's day count
    // is the sum of its days' targets.
    tables: DAILY_TARGET_LIVE_TABLES,
    read: ({ signal }) => readApproverVacationLists(signal),
  });

  // A decided request leaves its list at once; the overlay expires when the
  // authoritative read no longer carries it and rolls back on a refusal.
  const pendingList = useOptimisticList({
    items: view.data?.pending ?? EMPTY_REQUESTS,
    getId: getVacationRequestId,
    placement: { strategy: 'no-inserts' },
  });
  const approvedList = useOptimisticList({
    items: view.data?.approved ?? EMPTY_REQUESTS,
    getId: getVacationRequestId,
    placement: { strategy: 'no-inserts' },
  });
  const pending = pendingList.items.map((row) => row.item);
  const approved = approvedList.items.map((row) => row.item);
  const decisions = useVacationApprovalDecisions({ view, busy, pendingList, approvedList, plansWork });
  const { reasonDialog, setReasonDialog, dialogError, setDialogError, handleReasonSubmit } = decisions;
  const approvedSection = view.isLoading ? (
    <ApprovalListSkeleton pending={false} />
  ) : (
    <ApprovedVacationSection approved={approved} view={view} busy={busy} decisions={decisions} />
  );
  return (
    <>
      {view.isLoading ? (
        <ApprovalListSkeleton pending plansWork={plansWork} />
      ) : view.data ? (
        <PendingVacationSection
          requests={view.data.pending}
          view={view}
          busy={busy}
          pending={pending}
          decisions={decisions}
          plansWork={plansWork}
          showEmpty={!approved.length && (approvedSlot === undefined || view.isStale)}
        />
      ) : (
        <Section
          title="Urlaubsanträge"
          state={{
            kind: 'failed',
            message: 'Die Urlaubsanträge konnten nicht geladen werden',
            retry: view.replace,
          }}
        />
      )}
      {approvedSlot !== null &&
        (approvedSlot ? createPortal(approvedSection, approvedSlot) : approvedSection)}
      {reasonDialog.mode !== 'closed' && (
        <VacationDecisionReasonDialog
          {...reasonDialogCopy(reasonDialog)}
          isBusy={busy.isBusy(reasonDialog.item.request.id)}
          submitError={dialogError}
          onConfirm={handleReasonSubmit}
          onClose={() => {
            setDialogError(null);
            setReasonDialog({ mode: 'closed' });
          }}
        />
      )}
    </>
  );
}

function ApprovedVacationSection({
  approved,
  view,
  busy,
  decisions,
}: {
  approved: ApproverVacationRequest[];
  view: Pick<LiveViewState<ApproverVacationLists>, 'isStale' | 'replace'>;
  busy: ReturnType<typeof useBusyIds>;
  decisions: ReturnType<typeof useVacationApprovalDecisions>;
}) {
  const { reasonDialog, setReasonDialog } = decisions;
  // Hidden while empty: there is no leave to cancel and the pending section covers an empty queue.
  if (!approved.length && reasonDialog.mode !== 'cancel') return null;
  const content = (
    <StaleRegion stale={view.isStale} onRetry={view.replace}>
      <VacationApprovalList items={approved} busy={busy} setReasonDialog={setReasonDialog} />
    </StaleRegion>
  );
  return <Section title="Genehmigter Urlaub" count={approved.length} state={{ kind: 'ready', content }} />;
}

function PendingVacationSection({
  requests,
  view,
  busy,
  pending,
  decisions,
  plansWork,
  showEmpty,
}: {
  requests: readonly ApproverVacationRequest[];
  view: Pick<LiveViewState<ApproverVacationLists>, 'isStale' | 'replace'>;
  busy: ReturnType<typeof useBusyIds>;
  pending: ApproverVacationRequest[];
  decisions: ReturnType<typeof useVacationApprovalDecisions>;
  plansWork: boolean;
  showEmpty: boolean;
}) {
  const { actionError, decidedHere, dismissDecided, reasonDialog, setReasonDialog, handleApprove } =
    decisions;
  // Feedback and the dialog outlive the last row. Time approvals own the combined empty state.
  const feedback = actionError || decidedHere.length > 0 || reasonDialog.mode === 'reject';
  const empty = showEmpty && !busy.anyBusy && !feedback && reasonDialog.mode === 'closed';
  // Hidden while empty: no decision awaits the approver here and another section covers the queue.
  if (!pending.length && !empty && !feedback) return null;
  const content = (
    <div className="space-y-3">
      <ErrorText>{actionError}</ErrorText>
      <DecidedVacationEffects decidedHere={decidedHere} onClose={dismissDecided} />
      <StaleRegion stale={view.isStale} onRetry={view.replace}>
        {pending.length > 0 ? (
          <VacationApprovalList
            items={pending}
            busy={busy}
            setReasonDialog={setReasonDialog}
            pending={{ requests, plansWork, approve: handleApprove }}
          />
        ) : (
          empty && (
            <EmptyState
              size="compact"
              title="Keine offenen Urlaubsanträge"
              reason="Sobald du über einen Antrag entscheiden kannst, erscheint er hier."
              done
            />
          )
        )}
      </StaleRegion>
    </div>
  );
  return <Section title="Urlaubsanträge" count={pending.length} state={{ kind: 'ready', content }} />;
}

/** What each decision made here affects: an approval's visits, and closed months that miss it. */
function DecidedVacationEffects({
  decidedHere,
  onClose,
}: {
  decidedHere: readonly DecidedVacation[];
  onClose: (requestId: string) => void;
}) {
  return decidedHere.map(({ item, decision, closedNote }) => {
    const { id, employeeRecordId, startDate, endDate } = item.request;
    return (
      <div
        key={id}
        className="space-y-3 rounded-lg bg-panel p-4 text-sm wrap-anywhere"
        data-decided-vacation-effects={id}
      >
        <p className="font-semibold">
          Urlaub von {item.personName} {decision === 'approved' ? 'genehmigt' : 'storniert'}
        </p>
        {closedNote && <SavedAbsenceNote>{closedNote}</SavedAbsenceNote>}
        {decision === 'approved' && (
          <AbsenceAffectedVisits absence={{ employeeRecordId, startDate, endDate }} />
        )}
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => onClose(id)}>
            Schließen
          </Button>
        </div>
      </div>
    );
  });
}

function VacationDecisionReasonDialog({
  title,
  description,
  confirmLabel,
  isBusy,
  submitError,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  isBusy: boolean;
  submitError: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [attempted, setAttempted] = useState(false);
  const reasonError = reason.trim() ? undefined : 'Bitte gib einen Grund an.';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (focusFirstInvalidField({ 'vacation-decision-reason': reasonError })) return;
    onConfirm(reason.trim());
  };

  return (
    <DialogLayout
      open
      size="md"
      title={title}
      description={description}
      onOpenChange={(open) => !open && onClose()}
      state={{
        kind: 'form',
        cancel: false,
        secondaryAction: { label: 'Abbrechen', variant: 'ghost', onClick: onClose },
        form: {
          kind: 'ready',
          onSubmit: handleSubmit,
          submit: { label: confirmLabel, pending: isBusy },
          error: submitError,
          sections: [
            {
              fields: (
                <Field
                  density="form"
                  label="Grund"
                  htmlFor="vacation-decision-reason"
                  required
                  error={attempted ? reasonError : undefined}
                >
                  <Textarea value={reason} onChange={(e) => setReason(e.target.value)} disabled={isBusy} />
                </Field>
              ),
            },
          ],
        },
      }}
    />
  );
}
