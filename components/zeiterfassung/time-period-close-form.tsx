'use client';

import { Lock } from 'lucide-react';
import { useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { RecordNextStep } from '@/components/shared/record-groups';
import { ErrorText } from '@/components/ui/error-text';
import { useServerAction } from '@/hooks/use-server-action';
import { closeTimePeriod } from '@/lib/time-accounts/actions';
import { getClosePeriodFailureMessage } from '@/lib/time-accounts/messages';

/**
 * Closes a prepared period. The button stays enabled: while the page knows a
 * blocker, a press answers with the blocker sentences instead of a request
 * (werk-flow/werkflow-planning#88). The database refuses the close on its
 * own too; that refusal stays beside the button and names the employees
 * whose session runs.
 */
export function TimePeriodCloseForm({
  periodId,
  blockers,
}: {
  periodId: string;
  /** What still blocks the close, one sentence each; empty when the close may run. */
  blockers: readonly string[];
}) {
  const { showBanner } = useBanner();
  const [error, setError] = useState<string | null>(null);
  const [pressedWhileBlocked, setPressedWhileBlocked] = useState(false);
  const { run, isPending } = useServerAction(closeTimePeriod);
  const blockerText = blockers.join(' ');

  const handleSubmit = async () => {
    setError(null);
    if (blockers.length > 0) {
      setPressedWhileBlocked(true);
      return;
    }
    const formData = new FormData();
    formData.set('periodId', periodId);
    try {
      const result = await run(formData);
      if (!result.success) {
        setError(getClosePeriodFailureMessage(result));
        return;
      }
      showBanner({ variant: 'success', message: 'Der Monat ist abgeschlossen.' });
    } catch {
      setError(getClosePeriodFailureMessage({ success: false, error: 'close_failed' }));
    }
  };

  return (
    <RecordNextStep
      step={{
        title: 'Nächster Schritt: Monat abschließen',
        action: {
          id: 'close',
          label: 'Monat abschließen',
          icon: Lock,
          onClick: handleSubmit,
          pending: isPending,
        },
        detail:
          blockerText &&
          (pressedWhileBlocked ? (
            <ErrorText className="text-action">{blockerText}</ErrorText>
          ) : (
            <span role="status">{blockerText}</span>
          )),
        feedback: <ErrorText>{error}</ErrorText>,
      }}
    />
  );
}
