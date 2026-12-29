'use client';

import { type FormEvent } from 'react';

import { useBanner } from '@/components/ui/banner';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { usePeriodReason } from './time-period-reason';

import { useServerAction } from '@/hooks/use-server-action';
import { reopenTimePeriod } from '@/lib/time-accounts/actions';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';

const REASON_FIELD_ID = 'time-period-reopen-reason';

/** Reopens a closed period with a reason (admin only); the refusal stays beside the button. */
export function TimePeriodReopenForm({
  periodId,
  open,
  onOpenChange,
  unavailable,
}: {
  unavailable: boolean;
  periodId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { showBanner } = useBanner();
  const { field, reason, error, setError, validate } = usePeriodReason(
    REASON_FIELD_ID,
    'Korrektur erforderlich',
    getTimeAccountFailureMessage('reopen', 'reason_required'),
  );
  const { run, isPending } = useServerAction(reopenTimePeriod);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validate()) return;
    const formData = new FormData();
    formData.set('periodId', periodId);
    formData.set('reason', reason);
    try {
      const result = await run(formData);
      if (!result.success) {
        setError(getTimeAccountFailureMessage('reopen', result.error));
        return;
      }
      showBanner({ variant: 'success', message: 'Der Monat ist wieder geöffnet.' });
      onOpenChange(false);
    } catch {
      setError(getTimeAccountFailureMessage('reopen', 'reopen_failed'));
    }
  };

  return (
    <DialogLayout
      size="md"
      open={open}
      onOpenChange={onOpenChange}
      title="Periode wieder öffnen"
      description="Gib an, warum du den Monat wieder öffnest."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: handleSubmit,
          error,
          sections: [{ fields: field }],
          submit: {
            disabled: unavailable,
            label: 'Wieder öffnen',
            pending: isPending,
            pendingLabel: 'Monat wird wieder geöffnet',
          },
        },
      }}
    />
  );
}
