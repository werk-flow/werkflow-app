'use client';

import { useCallback, useState, type FormEvent } from 'react';

import type { challengeDispatch } from '@/lib/dispatch/actions';
import { dispatchErrorMessage } from '@/lib/dispatch/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { REASON_MIN_8_MESSAGE } from '@/lib/ui/planning-field-validation';
import type { JobDispatchDetails } from './job-dispatch-details';

type JobDispatchChallengeOptions = {
  readOnly: boolean;
  /** The current visits, or null while they are not known to be current. */
  cards: readonly JobDispatchDetails[] | null;
  refresh: () => Promise<unknown>;
  runChallenge: typeof challengeDispatch;
};

/** The open challenge ("Rückfrage") of one dispatch card: target, reason and submit. */
export function useJobDispatchChallenge({
  readOnly,
  cards,
  refresh,
  runChallenge,
}: JobDispatchChallengeOptions) {
  const [challengeTarget, setChallengeTarget] = useState<JobDispatchDetails | null>(null);
  const [challengeReason, setChallengeReason] = useState('');
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const handleChallenge = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (readOnly || !challengeTarget) return;
      const reasonError = challengeReason.trim().length < 8 ? REASON_MIN_8_MESSAGE : undefined;
      setChallengeError(reasonError ?? null);
      if (focusFirstInvalidField({ 'dispatch-challenge-reason': reasonError })) return;
      try {
        const result = await runChallenge(
          challengeTarget.dispatchId,
          challengeTarget.revisionNumber,
          challengeReason,
        );
        if (!result.success) {
          // Shown inside the still-open dialog so the typed reason survives.
          setChallengeError(dispatchErrorMessage(result.error));
          return;
        }
        setChallengeTarget(null);
        setChallengeReason('');
        // challengeDispatch's response renders the route; the cards read their own view.
        await refresh();
      } catch {
        setChallengeError(dispatchErrorMessage('unexpected_error'));
      }
    },
    [challengeTarget, challengeReason, readOnly, refresh, runChallenge],
  );

  // The office can withdraw or change the visit while the reason is typed. The server would refuse it.
  const current = challengeTarget && cards?.find((card) => card.dispatchId === challengeTarget.dispatchId);
  const closed =
    challengeTarget && cards && current?.revisionNumber !== challengeTarget.revisionNumber
      ? dispatchErrorMessage(current ? 'stale_dispatch_revision' : 'dispatch_not_active')
      : null;

  function startChallenge(card: JobDispatchDetails) {
    setChallengeReason('');
    setChallengeTarget(card);
  }

  function cancelChallenge() {
    setChallengeTarget(null);
    setChallengeError(null);
  }

  return {
    challengeTarget,
    challengeReason,
    setChallengeReason,
    challengeError: closed ?? challengeError,
    closed: closed !== null,
    handleChallenge,
    startChallenge,
    cancelChallenge,
  };
}
