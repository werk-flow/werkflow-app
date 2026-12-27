'use client';

// P1-12: the field worker's own dispatch card on the job detail. One primary
// confirmation action plus a quiet challenge path. Confirming records ONLY
// that this person saw this exact work instruction revision — never
// attendance, time, or a customer promise.

import { createPortal } from 'react-dom';
import { FieldNoticeSlot, FieldStale } from '@/components/shared/field-record-slots';
import { StaleRegion } from '@/components/shared/stale-region';
import { useContext, useCallback, useEffect, useState, type ReactElement, type ReactNode } from 'react';

import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { useServerAction } from '@/hooks/use-server-action';
import { SectionError } from '@/components/ui/section-error';
import { acknowledgeDispatch, challengeDispatch } from '@/lib/dispatch/actions';
import { readInBackground } from '@/lib/data/background-read-client';
import { dispatchErrorMessage } from '@/lib/dispatch/types';
import { blocksFieldLifecycleActions, type FieldDispatchState } from '@/lib/dispatch/field-state';
import { JobDispatchCard, JOB_DISPATCH_CARD_SKELETON } from './job-dispatch-card';
import type { JobDispatchDetails } from './job-dispatch-details';
import { useJobDispatchChallenge } from './use-job-dispatch-challenge';
import { JobDispatchChallengeDialog } from './job-dispatch-challenge-dialog';
import { jobSectionHeading } from '../shared/job-section-heading';

type JobDispatchSectionProps = {
  jobId: string;
  initialCards?: JobDispatchDetails[] | undefined;
  initialError?: string | null;
  readOnly?: boolean;
  onBlockedChange?: (blocked: boolean) => void;
};

export function dispatchBlocksLifecycle(
  cards: JobDispatchDetails[] | undefined,
  missing: Exclude<FieldDispatchState['status'], 'ready'>,
): boolean {
  return blocksFieldLifecycleActions({
    status: cards ? 'ready' : missing,
    hasPending: cards?.some((card) => card.myState === 'ausstehend') ?? false,
  });
}

// The live cards of this job and the load state reported to the parent. The
// background read stays in this file (lib/data/background-read-http.test.ts).
function useJobDispatchCards({
  jobId,
  initialCards,
  initialError,
  onBlockedChange,
}: {
  jobId: string;
  initialCards: JobDispatchSectionProps['initialCards'];
  initialError: string | null;
  onBlockedChange: JobDispatchSectionProps['onBlockedChange'];
}) {
  const view = useLiveView<JobDispatchDetails[]>({
    tables: ['planning_dispatches', 'planning_dispatch_recipients', 'planning_dispatch_acknowledgements'],
    read: async ({ signal }): Promise<LiveViewResult<JobDispatchDetails[]>> => {
      const result = await readInBackground('job-dispatch-cards', { jobId }, signal);
      return result.success
        ? { ok: true, data: result.cards }
        : { ok: false, error: dispatchErrorMessage(result.error) };
    },
    initialData: initialCards,
    resetKey: jobId,
  });
  const { refresh } = view;
  const cards = view.data ?? null;
  // An initial load failure must stay visible; transient later failures keep
  // last-known cards (the primitive's keep-last-known).
  const loadError =
    view.data !== undefined
      ? null
      : view.isLoading
        ? initialError
        : (view.error ?? dispatchErrorMessage('load_failed'));

  useEffect(() => {
    onBlockedChange?.(
      dispatchBlocksLifecycle(view.data, view.isLoading && !initialError ? 'loading' : 'error'),
    );
  }, [view.data, view.isLoading, initialError, onBlockedChange]);

  return {
    cards,
    loadError,
    refresh,
    retry: view.replace,
    isStale: view.isStale,
  };
}

type DispatchActionError = { dispatchId: string; message: string };

/** Acknowledges the card's revision; a failure stays on that card, and the cards re-read either way. */
async function acknowledgeDispatchCard({
  card,
  runOnCard,
  setActionError,
  refresh,
}: {
  card: JobDispatchDetails;
  runOnCard: ReturnType<typeof useBusyIds>['run'];
  setActionError: (error: DispatchActionError | null) => void;
  refresh: () => Promise<void>;
}) {
  setActionError(null);
  try {
    const result = await runOnCard(card.dispatchId, () =>
      acknowledgeDispatch(card.dispatchId, card.revisionNumber),
    );
    // A success renders the route in acknowledgeDispatch's response.
    if (!result.success) {
      setActionError({
        dispatchId: card.dispatchId,
        message: dispatchErrorMessage(result.error),
      });
    }
  } catch {
    setActionError({
      dispatchId: card.dispatchId,
      message: dispatchErrorMessage('unexpected_error'),
    });
  }
  // Re-read either way: a rejected acknowledgement usually means the
  // card itself changed (new revision, withdrawn dispatch).
  await refresh();
}

const DISPATCH_TITLE = 'Mein Einsatz';

/** The same region frame for its ready, failed and loading states. */
function jobDispatchFrame(children: ReactNode, count = 0, loading = false) {
  return (
    <section
      className="min-w-0"
      aria-label={DISPATCH_TITLE}
      aria-busy={loading || undefined}
      data-testid="job-dispatch-section"
    >
      {jobSectionHeading({ title: DISPATCH_TITLE, count })}
      {children}
    </section>
  );
}

export function JobDispatchSection({
  jobId,
  initialCards,
  initialError = null,
  readOnly = false,
  onBlockedChange,
}: JobDispatchSectionProps): ReactElement | null {
  const notice = useContext(FieldNoticeSlot);
  // The acknowledge failure belongs to the card it was clicked on.
  const [actionError, setActionError] = useState<{
    dispatchId: string;
    message: string;
  } | null>(null);
  const { run: runOnCard, isBusy: isCardBusy } = useBusyIds();
  const { run: runChallenge, isPending: isChallenging } = useServerAction(challengeDispatch);
  const { cards, loadError, refresh, retry, isStale } = useJobDispatchCards({
    jobId,
    initialCards,
    initialError,
    onBlockedChange,
  });

  const handleAcknowledge = useCallback(
    (card: JobDispatchDetails) => acknowledgeDispatchCard({ card, runOnCard, setActionError, refresh }),
    [refresh, runOnCard],
  );

  const challenge = useJobDispatchChallenge({
    readOnly,
    refresh,
    runChallenge,
  });

  // An initial load failure must stay visible instead of silently reading as
  // "kein Einsatz".
  if (loadError) return jobDispatchFrame(<SectionError title={loadError} onRetry={retry} />);
  if (!cards) return JOB_DISPATCH_LOADING;
  // Hidden while empty: the job has no visit to confirm.
  if (cards.length === 0) return null;
  const primaryPendingDispatchId = cards.find((card) => card.myState === 'ausstehend')?.dispatchId;

  const frame = jobDispatchFrame(
    <>
      <StaleRegion stale={isStale} onRetry={retry}>
        <FieldStale.Provider value={isStale}>
          {cards.map((card) => (
            <JobDispatchCard
              key={card.dispatchId}
              card={card}
              primaryPendingDispatchId={primaryPendingDispatchId}
              readOnly={readOnly}
              isCardBusy={isCardBusy}
              actionError={actionError}
              handleAcknowledge={handleAcknowledge}
              onChallenge={() => challenge.startChallenge(card)}
            />
          ))}
        </FieldStale.Provider>
      </StaleRegion>

      <JobDispatchChallengeDialog
        isOpen={!readOnly && challenge.challengeTarget !== null}
        challengeReason={challenge.challengeReason}
        setChallengeReason={challenge.setChallengeReason}
        challengeError={challenge.challengeError}
        isChallenging={isChallenging}
        handleChallenge={challenge.handleChallenge}
        cancelChallenge={challenge.cancelChallenge}
      />
    </>,
    cards.length,
  );
  return primaryPendingDispatchId && notice ? createPortal(frame, notice) : frame;
}

/** Build the static region once; parent updates reuse its host nodes and registry recipes. */
const JOB_DISPATCH_LOADING = jobDispatchFrame(JOB_DISPATCH_CARD_SKELETON, 0, true);
