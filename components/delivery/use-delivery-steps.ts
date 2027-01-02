import { useState } from 'react';

import type { Step } from '@/components/delivery/use-step-focus';
import type { useClientRead } from '@/hooks/use-client-read';
import type { ActionResult } from '@/lib/action-result';
import type { DeliveryView } from '@/lib/delivery/delivery-types';

export type DeliveryRead = ReturnType<typeof useClientRead<ActionResult<{ delivery: DeliveryView }>>>;

/**
 * What a step's press compares with: the attempts the sends showed when the step opened. A press refused because
 * of others returns to the sends, which list them. The step opened from there names its button as the deliberate
 * one (`again`).
 */
export type ShownSends = { attempts: number; again: boolean; onRefused: () => void };

/** The dialog's step, and the sends its next press was made from. */
export function useDeliverySteps(read: DeliveryRead) {
  const [step, setStep] = useState<Step>('overview');
  const [attempts, setAttempts] = useState(0);
  const [changed, setChanged] = useState(false);
  const list = !read.loading && !read.failure ? read.data?.delivery.list : undefined;
  const showChanges = () => {
    setStep('overview');
    setChanged(true);
  };
  if (step === 'email' && list && list.attempts !== attempts) showChanges();
  return {
    step,
    /** The sends changed while a step was open. */
    changed,
    sends: {
      attempts,
      again: changed,
      onRefused: () => {
        showChanges();
        read.reload();
      },
    } satisfies ShownSends,
    back: () => setStep('overview'),
    // The email step reads the sends again, so its note of an earlier email includes another session's.
    openStep: (next: Step) => {
      setStep(next);
      setAttempts(read.data?.delivery.list.attempts ?? 0);
      if (next === 'email') read.reload();
    },
    /** The send failed: the sends list it with „Erneut senden“. */
    onFailed: () => {
      setChanged(false);
      setStep('overview');
      read.reload();
    },
  };
}
