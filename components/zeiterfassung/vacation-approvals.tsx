'use client';

import { SavedAbsenceNote } from '@/components/zeiterfassung/saved-absence-note';
import { StaleRegion } from '@/components/shared/stale-region';
import { useState } from 'react';
import { Palmtree } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import type { ApproverVacationRequest } from '@/lib/vacation/actions';
import { readInBackground } from '@/lib/data/background-read-client';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { DAILY_TARGET_LIVE_TABLES } from '@/lib/personnel/targets';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import {
  useVacationApprovalDecisions,
  type DecidedVacation,
  type VacationReasonDialogState,
} from './use-vacation-approvals';
import { VacationApprovalApprovedList, VacationApprovalPendingCard } from './vacation-approvals-cards';
import { AbsenceAffectedVisits } from '@/components/kalender/absence-affected-visits';
import { Card, CardContent } from '@/components/ui/card';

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

function VacationApprovalsSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-24 w-full" />
    </div>
  );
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

/**
 * The section may only disappear when nothing is in progress: an open
 * decision dialog must never be unmounted by a background refresh that
 * empties the lists (the user would lose their in-progress reason mid-typing
 * and the pending server action), an action error must stay readable so the
 * user understands why a card vanished, and a decision's affected visits and
 * closed months stay until the approver closes them.
 */
function sectionIsIdle(state: {
  pending: readonly ApproverVacationRequest[];
  approved: readonly ApproverVacationRequest[];
  actionError: string | null;
  reasonDialog: VacationReasonDialogState;
  decidedHere: readonly DecidedVacation[];
}): boolean {
  return (
    state.pending.length === 0 &&
    state.approved.length === 0 &&
    !state.actionError &&
    state.reasonDialog.mode === 'closed' &&
    state.decidedHere.length === 0
  );
}

/** The approver's vacation queue; `plansWork` (Admin, Büro) also shows the visits an approval affects. */
export function VacationApprovals({ plansWork }: { plansWork: boolean }) {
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
  const isLoading = view.isLoading;
  // Keep last-known data on transient failures; only an initial load that
  // never produced data shows the visible failure state.
  const loadFailed = !isLoading && view.data === undefined;

  const {
    actionError,
    reasonDialog,
    setReasonDialog,
    dialogError,
    setDialogError,
    handleApprove,
    handleReasonSubmit,
    decidedHere,
    dismissDecided,
  } = useVacationApprovalDecisions({ view, busy, pendingList, approvedList, plansWork });

  if (isLoading) {
    return <VacationApprovalsSkeleton />;
  }

  // A failed initial load must be visible, never an empty screen.
  if (loadFailed && pending.length === 0 && approved.length === 0) {
    return <SectionError title="Die Urlaubsanträge konnten nicht geladen werden" onRetry={view.replace} />;
  }

  if (sectionIsIdle({ pending, approved, actionError, reasonDialog, decidedHere })) return null;

  return (
    <div className="space-y-3">
      <h2 className="flex items-center gap-1.5 px-1 text-sm font-medium text-muted-foreground">
        <Palmtree className="size-4" />
        Urlaubsanträge
      </h2>

      <ErrorText className="px-1">{actionError}</ErrorText>

      <DecidedVacationEffects decidedHere={decidedHere} onClose={dismissDecided} />

      <StaleRegion stale={view.isStale} onRetry={view.replace} className="space-y-3">
        {pending.map((item) => (
          <VacationApprovalPendingCard
            key={item.request.id}
            item={item}
            busy={busy}
            setReasonDialog={setReasonDialog}
            handleApprove={handleApprove}
          />
        ))}

        {approved.length > 0 && (
          <VacationApprovalApprovedList approved={approved} busy={busy} setReasonDialog={setReasonDialog} />
        )}
      </StaleRegion>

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
    </div>
  );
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
      <Card key={id} className="py-0" data-decided-vacation-effects={id}>
        <CardContent className="space-y-3 p-4">
          <p className="font-medium">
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
        </CardContent>
      </Card>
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
    <Dialog open onOpenChange={(open) => !open && onClose()} pending={isBusy}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate>
          <div className="grid gap-4 py-4">
            <Field
              label="Grund"
              htmlFor="vacation-decision-reason"
              required
              error={attempted ? reasonError : undefined}
            >
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} disabled={isBusy} />
            </Field>
          </div>
          <ErrorText className="pb-3">{submitError}</ErrorText>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
              Abbrechen
            </Button>
            <Button pending={isBusy} type="submit" disabled={isBusy}>
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
