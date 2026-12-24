'use client';

import { useState, type FormEvent } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { TimeAccountDateField } from '@/components/zeiterfassung/time-account-date-field';
import { useTimeAccountForm } from '@/components/zeiterfassung/use-time-account-form';
import { correctTimeAccountOpeningDate } from '@/lib/time-accounts/actions';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { formatMinutes } from '@/lib/time-accounts/presentation';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

/**
 * Corrects one account's opening date with a reason, while no closed month
 * depends on it. The history keeps every earlier date.
 */
export function OpeningDateDialog({
  account,
  suggestedStartDate,
  open,
  onOpenChange,
}: {
  account: TimeAccountSettingsData['accounts'][number];
  suggestedStartDate: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { handleSubmit, isPending, error, clearError } = useTimeAccountForm({
    action: 'correctOpening',
    serverAction: correctTimeAccountOpeningDate,
    fallback: 'correction_failed',
    successMessage: () => 'Das Eröffnungsdatum ist korrigiert. Bereite betroffene Monate neu vor.',
  });
  const [reasonMissing, setReasonMissing] = useState(false);
  const reasonId = `opening-correction-${account.id}-reason`;
  const reasonError = reasonMissing
    ? getTimeAccountFailureMessage('correctOpening', 'reason_required')
    : undefined;
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    const missing = new FormData(event.currentTarget).get('reason') === '';
    setReasonMissing(missing);
    if (focusFirstInvalidField({ [reasonId]: missing ? 'missing' : undefined })) return;
    if (await handleSubmit(event)) onOpenChange(false);
  };
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Eröffnungsdatum korrigieren"
      description={`${account.employeeName} · Saldo ${formatMinutes(account.currentBalanceMinutes)}`}
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: { label: 'Datum korrigieren', pending: isPending },
          error,
          sections: [
            {
              fields: (
                <>
                  <input type="hidden" name="accountId" value={account.id} />
                  <Field density="form" label="Neues Eröffnungsdatum" required>
                    <TimeAccountDateField
                      name="openedOn"
                      initialValue={suggestedStartDate}
                      ariaLabel={`Neues Eröffnungsdatum für ${account.employeeName}`}
                      onPick={clearError}
                    />
                  </Field>
                  <Field density="form" label="Grund" htmlFor={reasonId} required error={reasonError}>
                    <Input
                      name="reason"
                      aria-label={`Korrekturgrund des Eröffnungsdatums für ${account.employeeName}`}
                      onChange={() => setReasonMissing(false)}
                    />
                  </Field>
                  <p className="text-action text-muted-foreground">
                    Ein Zeitkonto zählt erst ab seinem Eröffnungsdatum. Der Anfangssaldo wandert mit dem
                    Datum, frühere Daten bleiben mit Grund in der Historie.
                  </p>
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}
