'use client';

// P1-12: the field worker's own dispatch card on the job detail. One primary
// confirmation action plus a quiet challenge path. Confirming records ONLY
// that this person saw this exact work instruction revision — never
// attendance, time, or a customer promise.

import { createPortal } from 'react-dom';
import { FieldNoticeSlot, FieldStale, useFieldTab } from '@/components/shared/field-record-slots';
import { StaleRegion } from '@/components/shared/stale-region';
import { useContext, useCallback, useState, type ReactElement, type ReactNode } from 'react';

import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { useServerAction } from '@/hooks/use-server-action';
import { SectionError } from '@/components/ui/section-error';
import { acknowledgeDispatch, challengeDispatch } from '@/lib/dispatch/actions';
import { readInBackground } from '@/lib/data/background-read-client';
import { dispatchErrorMessage } from '@/lib/dispatch/types';
import { blocksFieldLifecycleActions } from '@/lib/dispatch/field-state';
import { JobDispatchCard, JOB_DISPATCH_CARD_SKELETON } from './job-dispatch-card';
import type { JobDispatchDetails } from './job-dispatch-details';
import { useJobDispatchChallenge } from './use-job-dispatch-challenge';
import { JobDispatchChallengeDialog } from './job-dispatch-challenge-dialog';
import { jobSectionHeading } from '../shared/job-section-heading';

/** Once the first route succeeded, only the live reader decides which dispatch takes priority. */
export function useJobDispatchCards(
  jobId: string,
  initialCards?: JobDispatchDetails[],
  initialError: string | null = null,
) {
  const visitError = useFieldTab() && initialError;
  const [waiting, setWaiting] = useState(Boolean(visitError));
  const view = useLiveView<JobDispatchDetails[]>({
    tables: ['planning_dispatches', 'planning_dispatch_recipients', 'planning_dispatch_acknowledgements'],
    read: async ({ signal }): Promise<LiveViewResult<JobDispatchDetails[]>> => {
      const result = await readInBackground('job-dispatch-cards', { jobId }, signal);
      return result.success
        ? { ok: true, data: result.cards }
        : { ok: false, error: dispatchErrorMessage(result.error) };
    },
    enabled: !waiting,
    initialData: initialCards,
    resetKey: jobId,
  });
  // The disabled view has no reads in flight. Seed it once on recovery, before subscribing.
  if (waiting && initialCards) {
    view.setData(() => initialCards);
    setWaiting(false);
  }

  const cards = view.data;
  const primaryPendingDispatchId = cards?.find((card) => card.myState === 'ausstehend')?.dispatchId;
  const loadError = cards
    ? null
    : view.isLoading
      ? initialError
      : (view.error ?? dispatchErrorMessage('load_failed'));
  const blocked = blocksFieldLifecycleActions({
    status: view.isStale || loadError ? 'error' : cards ? 'ready' : 'loading',
    hasPending: primaryPendingDispatchId !== undefined,
  });
  return {
    cards,
    primaryPendingDispatchId,
    blocked,
    waiting,
    visitError,
    loadError,
    refresh: view.refresh,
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

export function JobDispatchSection({ jobId }: { jobId: string }) {
  const view = useJobDispatchCards(jobId);
  return <JobDispatchCards view={view} readOnly={false} />;
}

export function JobDispatchCards({
  view,
  readOnly,
}: {
  view: ReturnType<typeof useJobDispatchCards>;
  readOnly: boolean;
}): ReactElement | null {
  const notice = useContext(FieldNoticeSlot);
  // The acknowledge failure belongs to the card it was clicked on.
  const [actionError, setActionError] = useState<DispatchActionError | null>(null);
  const { run: runOnCard, isBusy: isCardBusy } = useBusyIds();
  const { run: runChallenge, isPending: isChallenging } = useServerAction(challengeDispatch);
  const { cards, primaryPendingDispatchId, loadError, refresh, retry, isStale } = view;
  // The dock names no visit, so it may only confirm when a single one waits.
  const docked = cards?.filter((card) => card.myState === 'ausstehend').length === 1;

  const handleAcknowledge = useCallback(
    (card: JobDispatchDetails) => acknowledgeDispatchCard({ card, runOnCard, setActionError, refresh }),
    [refresh, runOnCard],
  );

  const challenge = useJobDispatchChallenge({
    readOnly,
    cards: isStale ? null : (cards ?? null),
    refresh,
    runChallenge,
  });

  // An initial load failure must stay visible instead of silently reading as
  // "kein Einsatz".
  if (loadError) return jobDispatchFrame(<SectionError title={loadError} onRetry={retry} />);
  if (!cards) return JOB_DISPATCH_LOADING;
  // Hidden while empty: no visit to confirm, failed read to retry or open challenge to finish.
  if (!cards.length && !isStale && !challenge.challengeTarget) return null;
  const frame =
    (cards.length > 0 || isStale) &&
    jobDispatchFrame(
      <StaleRegion stale={isStale} onRetry={retry}>
        <FieldStale.Provider value={isStale}>
          {cards.map((card) => (
            <JobDispatchCard
              key={card.dispatchId}
              card={card}
              primaryPendingDispatchId={primaryPendingDispatchId}
              docked={docked}
              readOnly={readOnly}
              isCardBusy={isCardBusy}
              actionError={actionError}
              handleAcknowledge={handleAcknowledge}
              onChallenge={() => challenge.startChallenge(card)}
            />
          ))}
        </FieldStale.Provider>
      </StaleRegion>,
      cards.length,
    );
  return (
    <>
      {primaryPendingDispatchId && notice ? createPortal(frame, notice) : frame}
      <JobDispatchChallengeDialog
        isOpen={!readOnly && challenge.challengeTarget !== null}
        challengeReason={challenge.challengeReason}
        setChallengeReason={challenge.setChallengeReason}
        challengeError={challenge.challengeError}
        closed={challenge.closed}
        isChallenging={isChallenging}
        handleChallenge={challenge.handleChallenge}
        cancelChallenge={challenge.cancelChallenge}
      />
    </>
  );
}

/** Build the static region once; parent updates reuse its host nodes and registry recipes. */
const JOB_DISPATCH_LOADING = jobDispatchFrame(JOB_DISPATCH_CARD_SKELETON, 0, true);
