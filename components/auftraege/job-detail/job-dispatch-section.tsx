'use client';

// P1-12: the field worker's own dispatch card on the job detail. One primary
// confirmation action plus a quiet challenge path. Confirming records ONLY
// that this person saw this exact work instruction revision — never
// attendance, time, or a customer promise.

import { StaleRegion } from '@/components/shared/stale-region';
import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Send } from 'lucide-react';

import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { useServerAction } from '@/hooks/use-server-action';
import { SectionError } from '@/components/ui/section-error';
import { acknowledgeDispatch, challengeDispatch } from '@/lib/dispatch/actions';
import { readInBackground } from '@/lib/data/background-read-client';
import { dispatchErrorMessage, type EmployeeDispatchCard } from '@/lib/dispatch/types';
import type { FieldDispatchState } from '@/lib/dispatch/field-state';
import { JobDispatchCard, JOB_DISPATCH_CARD_SKELETON } from './job-dispatch-card';
import { useJobDispatchChallenge } from './use-job-dispatch-challenge';
import { JobDispatchChallengeDialog } from './job-dispatch-challenge-dialog';
import { SectionTitle, sectionTitleProps } from '@/components/shared/section-title';
import { skeletonProps } from '@/components/ui/skeleton';

type JobDispatchSectionProps = {
  jobId: string;
  initialCards?: EmployeeDispatchCard[] | undefined;
  initialError?: string | null;
  readOnly?: boolean;
  onStateChange?: (state: FieldDispatchState) => void;
};

// The live cards of this job and the load state reported to the parent. The
// background read stays in this file (lib/data/background-read-http.test.ts).
function useJobDispatchCards({
  jobId,
  initialCards,
  initialError,
  onStateChange,
}: {
  jobId: string;
  initialCards: JobDispatchSectionProps['initialCards'];
  initialError: string | null;
  onStateChange: JobDispatchSectionProps['onStateChange'];
}) {
  const view = useLiveView<EmployeeDispatchCard[]>({
    tables: ['planning_dispatches', 'planning_dispatch_recipients', 'planning_dispatch_acknowledgements'],
    read: async ({ signal }): Promise<LiveViewResult<EmployeeDispatchCard[]>> => {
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

  // Latest-callback ref: an inline parent callback must not refire this
  // effect (its own setState would re-render the parent every time).
  const onStateChangeRef = useRef(onStateChange);
  useEffect(() => {
    onStateChangeRef.current = onStateChange;
  });
  useEffect(() => {
    onStateChangeRef.current?.({
      status: view.data !== undefined ? 'ready' : view.isLoading && !initialError ? 'loading' : 'error',
      hasPending: view.data?.some((card) => card.myState === 'ausstehend') ?? false,
    });
  }, [view.data, view.isLoading, initialError]);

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
  card: EmployeeDispatchCard;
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

/**
 * The same region frame for its ready, failed and loading states. The loading title is host
 * markup with a placeholder icon, so a pending first read mounts no component of its own.
 */
function jobDispatchFrame(children: ReactNode, loading = false) {
  return (
    <section
      className="rounded-lg border bg-card p-4 sm:p-5"
      aria-labelledby="job-dispatch-heading"
      aria-busy={loading || undefined}
      data-testid="job-dispatch-section"
    >
      {loading ? (
        <h3 id="job-dispatch-heading" {...sectionTitleProps('mb-4')}>
          <span {...skeletonProps('size-4')} />
          {DISPATCH_TITLE}
        </h3>
      ) : (
        <SectionTitle id="job-dispatch-heading" icon={<Send className="size-4" />} className="mb-4">
          {DISPATCH_TITLE}
        </SectionTitle>
      )}
      {children}
    </section>
  );
}

export function JobDispatchSection({
  jobId,
  initialCards,
  initialError = null,
  readOnly = false,
  onStateChange,
}: JobDispatchSectionProps): ReactElement | null {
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
    onStateChange,
  });

  const handleAcknowledge = useCallback(
    (card: EmployeeDispatchCard) => acknowledgeDispatchCard({ card, runOnCard, setActionError, refresh }),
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

  return jobDispatchFrame(
    <>
      <StaleRegion stale={isStale} onRetry={retry} className="space-y-3">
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
  );
}

/** Build the static region once; parent updates reuse its host nodes and registry recipes. */
const JOB_DISPATCH_LOADING = jobDispatchFrame(JOB_DISPATCH_CARD_SKELETON, true);
