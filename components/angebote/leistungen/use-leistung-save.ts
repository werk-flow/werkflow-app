import { useState, type FormEvent } from 'react';

import { useStaleRecordGuard, type RetryStale } from '@/components/dokumente/stale-record-guard';
import { usePendingTask } from '@/hooks/use-server-action';
import type { ActionResult } from '@/lib/action-result';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { describeFailure } from '@werkflow/copy/action-messages';
import { LEISTUNG_FAILURE_MESSAGES } from './leistung-form-state';

const SAVE_FAILED = LEISTUNG_FAILURE_MESSAGES.save_failed ?? '';

/**
 * The save of a Leistung dialog. An invalid press shows the field errors and sends nothing; a refused
 * save keeps the dialog with its values and says why; a saved one closes it.
 */
export function useLeistungSave(
  errors: Record<string, string | undefined>,
  save: () => Promise<ActionResult>,
  onClose: () => void,
  retryStale: RetryStale,
) {
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const guard = useStaleRecordGuard(retryStale, () => {
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    void run(async () => {
      setError(null);
      const result = await save().catch(() => null);
      if (!result?.success) {
        setError(
          result ? describeFailure(result.error, LEISTUNG_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED,
        );
        return;
      }
      onClose();
    });
  });
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    guard.onWrite();
  };
  return {
    onSubmit,
    feedback: guard.feedback,
    pending: isPending,
    error,
    shownErrors: attempted ? errors : {},
  };
}
