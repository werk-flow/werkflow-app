import { useEffect, useRef, useState } from 'react';
import { CustomerNumberForm } from '@/components/settings/customer-number-dialog';
import { numberSaveFailure } from '@/components/settings/customer-numbers';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useFormDraft } from '@/hooks/use-form-draft';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { useServerAction } from '@/hooks/use-server-action';
import { saveMonthNumbers, type readMonthPartners } from '@/lib/accounting/month-actions';
import { numberProblem } from '@/lib/settings/customer-number';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

type Proposals = Extract<Awaited<ReturnType<typeof readMonthPartners>>, { success: true }>;
type BatchProps = Pick<Proposals, 'rows' | 'length'> & {
  organizationId: string;
  close: () => void;
  saved: () => void;
  stale: () => void;
  documents: Map<string, string>;
};
function useNumberBatch({ organizationId, rows, length, saved, stale }: BatchProps) {
  const form = useFormDraft<Record<string, string>>(() =>
    Object.fromEntries(rows.map((row) => [row.client_id, row.proposed_number ?? ''])),
  );
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const attempt = usePayloadAttemptKey();
  const { isPending, run } = useServerAction(async () => {
    const numbers = rows.map(({ client_id }) => ({
      clientId: client_id,
      version: 0,
      number: form.draft[client_id]?.trim() ?? '',
    }));
    const messages = Object.fromEntries(
      numbers.map(({ clientId, number }) => [clientId, numberProblem(number, length)]),
    );
    setError(null);
    setErrors(messages);
    if (focusFirstInvalidField(messages)) return;
    const input = { organizationId, numbers, attemptKey: attempt.keyFor(JSON.stringify(numbers)) };
    const result = await saveMonthNumbers(input).catch(
      () => ({ success: false, error: 'update_failed' }) as const,
    );
    if (result.success) {
      saved();
      return;
    }
    if (result.error === 'stale_version') stale();
    const { message } = numberSaveFailure(result);
    if ('taken' in result && result.taken.length) {
      setErrors(
        Object.fromEntries(
          numbers.filter((n) => result.taken.includes(n.number)).map((n) => [n.clientId, message]),
        ),
      );
    } else setError(message);
  });
  const focus = useRef(false);
  useEffect(() => {
    if (!isPending && focus.current) {
      focusFirstInvalidField(errors);
      focus.current = false;
    }
  }, [isPending, errors]);
  return {
    form,
    errors,
    setErrors,
    error,
    setError,
    isPending,
    submit: () => {
      focus.current = true;
      void run();
    },
  };
}
export function MonthNumbers(props: BatchProps) {
  const { rows, documents, length, close } = props;
  const { form, errors, setErrors, error, setError, isPending, submit } = useNumberBatch(props);
  return (
    <CustomerNumberForm
      title="Debitorennummern vergeben"
      description="WerkFlow schlägt die nächsten freien Nummern vor. Hat deine Steuerberatung für einen Kunden schon eine, trag sie hier ein."
      close={close}
      form={{
        kind: 'ready',
        sections: [
          {
            fields: (
              <>
                {rows.map(({ client_id: id, name }) => (
                  <Field
                    key={id}
                    density="form"
                    label={name}
                    required
                    htmlFor={id}
                    error={errors[id]}
                    description={documents.get(id)}
                  >
                    <Input
                      inputMode="numeric"
                      disabled={isPending}
                      value={form.draft[id] ?? ''}
                      onBlur={(e) => {
                        const message = numberProblem(e.target.value.trim(), length);
                        if (message) setErrors((current) => ({ ...current, [id]: message }));
                      }}
                      onChange={(e) => {
                        form.edit({ [id]: e.target.value });
                        setErrors((current) => ({ ...current, [id]: undefined }));
                        setError(null);
                      }}
                    />
                  </Field>
                ))}
              </>
            ),
          },
        ],
        error,
        onSubmit: submit,
        submit: {
          label: rows.length === 1 ? '1 Nummer speichern' : rows.length + ' Nummern speichern',
          pending: isPending,
          pendingLabel: 'Speichert…',
        },
      }}
    />
  );
}
