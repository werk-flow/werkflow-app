'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { MonthPicker } from '@/components/ui/month-picker';
import { useServerAction } from '@/hooks/use-server-action';
import { prepareTimePeriod } from '@/lib/time-accounts/actions';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

import { PREPARE_PERIOD } from '@/lib/time-accounts/presentation';

const MONTH_FIELD_ID = 'time-period-month';

export function TimePeriodPrepareForm({
  initialMonth,
  open,
  onOpenChange,
  unavailable,
}: {
  unavailable: boolean;
  initialMonth: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [month, setMonth] = useState(initialMonth);
  const [monthError, setMonthError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(prepareTimePeriod);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const nextMonthError = month ? undefined : 'Wähle einen Monat.';
    setMonthError(nextMonthError);
    if (focusFirstInvalidField({ [MONTH_FIELD_ID]: nextMonthError })) return;
    const formData = new FormData();
    formData.set('month', month);
    try {
      const result = await run(formData);
      if (!result.success) {
        setError(getTimeAccountFailureMessage('prepare', result.error));
        return;
      }
      showBanner({ variant: 'success', message: 'Die Periode ist vorbereitet.' });
      onOpenChange(false);
      if (result.periodId) router.push(`/zeiterfassung/perioden/${result.periodId}`);
    } catch {
      setError(getTimeAccountFailureMessage('prepare', 'prepare_failed'));
    }
  };

  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title="Monat vorbereiten oder neu berechnen"
      description="Jeder Kalendermonat wird vorbereitet, geprüft und dann für die Lohnabrechnung abgeschlossen."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: handleSubmit,
          error,
          submit: {
            label: PREPARE_PERIOD,
            disabled: unavailable,
            pending: isPending,
            pendingLabel: 'Periode wird vorbereitet',
          },
          sections: [
            {
              fields: (
                <Field density="form" label="Monat" htmlFor={MONTH_FIELD_ID} required error={monthError}>
                  <MonthPicker
                    id={MONTH_FIELD_ID}
                    value={month}
                    onChange={(value) => {
                      setMonth(value);
                      setMonthError(undefined);
                      setError(null);
                    }}
                    disabled={isPending}
                  />
                </Field>
              ),
            },
          ],
        },
      }}
    />
  );
}
