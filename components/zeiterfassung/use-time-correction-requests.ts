'use client';

import { useBanner } from '@/components/ui/banner';
import { describeBatchRefusal, describeFailure } from '@werkflow/copy/action-messages';
import type { useBusyIds } from '@/hooks/use-busy-id';
import type { OptimisticList } from '@/hooks/use-optimistic-list';
import {
  resubmitTimeCorrection,
  reviewTimeCorrection,
  reviewTimeCorrectionsBatch,
  withdrawTimeCorrection,
} from '@/lib/time-corrections/actions';
import { TIME_CORRECTION_FAILURE_MESSAGES } from '@/lib/time-corrections/messages';
import type { TimeCorrectionRequest } from '@/lib/time-corrections/types';

// The area's own sentences; describeFailure adds the shared ones
// (invalid_input, period_closed, ...) from lib/action-messages.ts.
const CORRECTION_REVIEW_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  comment_required: 'Bitte gib für Rückfrage oder Ablehnung einen Kommentar an.',
  // An approval checks the timeline again and refuses with the submission's own codes.
  correction_ends_running_time: TIME_CORRECTION_FAILURE_MESSAGES.correction_ends_running_time,
  correction_timeline_conflict: TIME_CORRECTION_FAILURE_MESSAGES.correction_timeline_conflict,
  correction_crosses_midnight: TIME_CORRECTION_FAILURE_MESSAGES.correction_crosses_midnight,
  correction_timeline_unavailable: TIME_CORRECTION_FAILURE_MESSAGES.correction_timeline_unavailable,
  future_timestamp: TIME_CORRECTION_FAILURE_MESSAGES.future_timestamp,
};
const DECISION_NOT_SAVED = 'Die Entscheidung konnte nicht gespeichert werden.';

type TimeCorrectionRequestActionsInput = {
  view: { invalidate: () => void; refresh: () => Promise<void> };
  list: Pick<OptimisticList<unknown>, 'remove' | 'revert'>;
  busy: Pick<ReturnType<typeof useBusyIds>, 'run'>;
  comments: Record<string, string>;
  selectedRequests: TimeCorrectionRequest[];
  setSelected: (selected: Set<string>) => void;
  /** Approval list: a decided request leaves at once instead of settling in place. */
  leavesOnDecision: boolean;
};

type TimeCorrectionRequestActions = {
  review: (
    request: TimeCorrectionRequest,
    decision: 'approve' | 'reject' | 'clarify',
    text?: string,
  ) => Promise<void>;
  withdraw: (request: TimeCorrectionRequest) => Promise<void>;
  resubmit: (request: TimeCorrectionRequest) => Promise<void>;
  reviewBatch: (decision: 'approve' | 'reject', text?: string) => Promise<void>;
};

type CorrectionActionContext = Omit<TimeCorrectionRequestActionsInput, 'setSelected'> & {
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  /** Clears the selection, then reads the list again. */
  refresh: () => Promise<void>;
};

function describeCorrectionFailure(error: string, fallback: string): string {
  return describeFailure(error, CORRECTION_REVIEW_MESSAGES, fallback);
}

async function reviewRequest(
  { view, list, busy, leavesOnDecision, showBanner, refresh }: CorrectionActionContext,
  request: TimeCorrectionRequest,
  decision: 'approve' | 'reject' | 'clarify',
  text?: string,
): Promise<void> {
  const comment = text?.trim() || null;
  if (decision !== 'approve' && !comment) {
    showBanner({
      variant: 'error',
      message: 'Bitte gib für Rückfrage oder Ablehnung einen Kommentar an.',
    });
    return;
  }
  if (leavesOnDecision) {
    view.invalidate();
    list.remove(request.id);
  }
  await busy.run(request.id, async () => {
    const result = await reviewTimeCorrection({
      requestId: request.id,
      expectedRevision: request.currentRevision,
      decision,
      comment,
      operationId: crypto.randomUUID(),
    }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
    if (!result.success) {
      list.revert(request.id, describeCorrectionFailure(result.error, DECISION_NOT_SAVED), (message) =>
        showBanner({ variant: 'error', message }),
      );
      // A refusal often means the request changed elsewhere; read it again.
      await refresh();
      return;
    }
    showBanner({ variant: 'success', message: 'Die Entscheidung wurde gespeichert.' });
    await refresh();
  });
}

function withdrawRequest(
  { busy, showBanner, refresh }: CorrectionActionContext,
  request: TimeCorrectionRequest,
): Promise<void> {
  return busy.run(request.id, async () => {
    const result = await withdrawTimeCorrection({
      requestId: request.id,
      operationId: crypto.randomUUID(),
    }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
    showBanner(
      result.success
        ? { variant: 'success', message: 'Der Antrag wurde zurückgezogen.' }
        : {
            variant: 'error',
            message: describeCorrectionFailure(result.error, 'Der Antrag konnte nicht zurückgezogen werden.'),
          },
    );
    if (result.success) await refresh();
  });
}

async function resubmitRequest(
  { busy, comments, showBanner, refresh }: CorrectionActionContext,
  request: TimeCorrectionRequest,
): Promise<void> {
  const reason = comments[request.id]?.trim();
  if (!reason) {
    showBanner({ variant: 'error', message: 'Bitte beantworte die Rückfrage.' });
    return;
  }
  await busy.run(request.id, async () => {
    const result = await resubmitTimeCorrection({
      requestId: request.id,
      expectedRevision: request.currentRevision,
      reason,
      operationId: crypto.randomUUID(),
    }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
    showBanner(
      result.success
        ? { variant: 'success', message: 'Die Antwort wurde erneut eingereicht.' }
        : {
            variant: 'error',
            message: describeCorrectionFailure(result.error, 'Die Antwort konnte nicht eingereicht werden.'),
          },
    );
    if (result.success) await refresh();
  });
}

// One all-or-nothing server call for the whole selection (not per-item
// progress): the selected cards leave at once and the progress banner
// resolves into the result; a refusal returns every card with its selection.
async function reviewSelection(
  { view, list, selectedRequests, showBanner, refresh }: CorrectionActionContext,
  decision: 'approve' | 'reject',
  text?: string,
): Promise<void> {
  if (selectedRequests.length === 0) return;
  const batchComment = text?.trim() || null;
  if (decision === 'reject' && !batchComment) {
    showBanner({ variant: 'error', message: 'Bitte gib einen Ablehnungsgrund an.' });
    return;
  }
  const count = selectedRequests.length;
  showBanner({
    variant: 'progress',
    message: `${count} ${count === 1 ? 'Antrag wird' : 'Anträge werden'} bearbeitet …`,
  });
  const batch = selectedRequests;
  view.invalidate();
  for (const request of batch) list.remove(request.id);
  const result = await reviewTimeCorrectionsBatch({
    requests: batch.map((request) => ({
      requestId: request.id,
      expectedRevision: request.currentRevision,
    })),
    decision,
    comment: batchComment,
  }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
  if (!result.success) {
    list.revert(
      batch.map((request) => request.id),
      describeBatchRefusal(result.error, describeCorrectionFailure(result.error, DECISION_NOT_SAVED)),
      (message) => showBanner({ variant: 'error', message }),
    );
    await view.refresh();
    return;
  }
  showBanner({
    variant: 'success',
    message: count === 1 ? '1 Antrag wurde bearbeitet.' : `${count} Anträge wurden gemeinsam bearbeitet.`,
  });
  await refresh();
}

// The writes of the correction list: single review, withdraw, resubmit and
// the all-or-nothing batch review, each with its banner and follow-up read.
export function useTimeCorrectionRequestActions({
  view,
  list,
  busy,
  comments,
  selectedRequests,
  setSelected,
  leavesOnDecision,
}: TimeCorrectionRequestActionsInput): TimeCorrectionRequestActions {
  const { showBanner } = useBanner();

  const refresh = async () => {
    setSelected(new Set());
    await view.refresh();
  };
  const context: CorrectionActionContext = {
    view,
    list,
    busy,
    comments,
    selectedRequests,
    leavesOnDecision,
    showBanner,
    refresh,
  };

  return {
    review: (request, decision, text) => reviewRequest(context, request, decision, text),
    withdraw: (request) => withdrawRequest(context, request),
    resubmit: (request) => resubmitRequest(context, request),
    reviewBatch: (decision, text) => reviewSelection(context, decision, text),
  };
}
