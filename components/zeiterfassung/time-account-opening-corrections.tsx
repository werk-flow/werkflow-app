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

/** Why an opening date takes no correction, at its row and in a dialog that was open when the month closed. */
export const OPENING_DATE_LOCKED = 'Ein abgeschlossener Monat hängt von diesem Datum ab.';

type MissingValues = { date: boolean; reason: boolean };

/** Marks and focuses an emptied date or a missing reason instead of sending it. */
function useOpeningDateCheck(
  accountId: string,
  handleSubmit: (event: FormEvent<HTMLFormElement>) => Promise<boolean>,
) {
  const [missing, setMissing] = useState<MissingValues>({ date: false, reason: false });
  const formId = `opening-correction-${accountId}`;
  const ids = { date: `${formId}-date`, reason: `${formId}-reason` };
  const errors = {
    date: missing.date ? 'Wähle das Eröffnungsdatum.' : undefined,
    reason: missing.reason ? getTimeAccountFailureMessage('correctOpening', 'reason_required') : undefined,
  };
  const clear = (key: keyof MissingValues): void => setMissing((previous) => ({ ...previous, [key]: false }));
  /** Resolves true only when the server accepted the correction. */
  const submitChecked = async (event: FormEvent<HTMLFormElement>): Promise<boolean> => {
    const values = new FormData(event.currentTarget);
    const next = { date: values.get('openedOn') === '', reason: values.get('reason') === '' };
    setMissing(next);
    const invalid = focusFirstInvalidField({
      [ids.date]: next.date ? 'missing' : undefined,
      [ids.reason]: next.reason ? 'missing' : undefined,
    });
    return invalid ? false : handleSubmit(event);
  };
  return { ids, errors, clear, submitChecked };
}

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
  const { ids, errors, clear, submitChecked } = useOpeningDateCheck(account.id, handleSubmit);
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Eröffnungsdatum korrigieren"
      description={`${account.employeeName} · Saldo ${formatMinutes(account.currentBalanceMinutes)}`}
      state={{
        kind: 'form',
        form: !account.canCorrectOpenedOn
          ? { kind: 'notice', message: OPENING_DATE_LOCKED }
          : {
              kind: 'ready',
              onSubmit: async (event) => {
                if (await submitChecked(event)) onOpenChange(false);
              },
              submit: { label: 'Datum korrigieren', pending: isPending },
              error,
              sections: [
                {
                  fields: (
                    <>
                      <input type="hidden" name="accountId" value={account.id} />
                      <Field
                        density="form"
                        label="Neues Eröffnungsdatum"
                        htmlFor={ids.date}
                        required
                        error={errors.date}
                      >
                        <TimeAccountDateField
                          id={ids.date}
                          name="openedOn"
                          initialValue={suggestedStartDate}
                          ariaLabel={`Neues Eröffnungsdatum für ${account.employeeName}`}
                          onPick={() => {
                            clearError();
                            clear('date');
                          }}
                        />
                      </Field>
                      <Field density="form" label="Grund" htmlFor={ids.reason} required error={errors.reason}>
                        <Input
                          name="reason"
                          aria-label={`Korrekturgrund des Eröffnungsdatums für ${account.employeeName}`}
                          onChange={() => clear('reason')}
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
