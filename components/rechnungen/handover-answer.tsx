import { useState } from 'react';
import { Check, Send, MessageSquare } from 'lucide-react';
import { ANSWER_LOST, describeFailure } from '@werkflow/copy/action-messages';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useServerAction } from '@/hooks/use-server-action';
import { useFormDraft } from '@/hooks/use-form-draft';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { recordAccountingAnswer } from '@/lib/accounting/handover-actions';
import type { HandoverRead } from '@/lib/accounting/handover-read';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const required = 'Schreib kurz auf, was die Steuerberatung gesagt hat.';
const errors = {
  state_not_allowed: 'Jemand hat diese Übergabe inzwischen geändert. Lade die Seite neu.',
  reason_required: required,
  accounting_export_not_found: 'Diese Übergabe gibt es nicht mehr. Lade die Seite neu.',
};

function HandoverAnswerDialog({
  description,
  pending,
  error,
  close,
  submit,
}: {
  description: string;
  pending: boolean;
  error: string | null;
  close: () => void;
  submit: (reason: string) => void;
}) {
  const form = useFormDraft(() => ({ reason: '' }));
  const [invalid, setInvalid] = useState(false);
  const reason = form.draft.reason.trim();
  const onSubmit = () => {
    if (!reason) {
      setInvalid(true);
      focusFirstInvalidField({ 'handover-reason': required });
      return;
    }
    submit(reason);
  };
  return (
    <DialogLayout
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title="Als abgelehnt eintragen"
      description={description}
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          error,
          onSubmit,
          submit: { label: 'Als abgelehnt eintragen', pending },
          sections: [
            {
              fields: (
                <Field
                  density="form"
                  required
                  htmlFor="handover-reason"
                  label="Was hat die Steuerberatung gesagt?"
                  error={invalid ? required : null}
                >
                  <Textarea
                    rows={3}
                    value={form.draft.reason}
                    disabled={pending}
                    onBlur={() => setInvalid(!reason)}
                    onChange={(event) => {
                      form.edit({ reason: event.target.value });
                      setInvalid(false);
                    }}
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

export function useHandoverAnswer(organizationId: string, batch: HandoverRead, title: string) {
  const { run, isPending } = useServerAction(recordAccountingAnswer);
  const attempt = usePayloadAttemptKey();
  const { showBanner } = useBanner();
  const [dialog, setDialog] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  function close() {
    setDialog(null);
    setError(null);
  }
  async function save(state: HandoverRead['allowedAnswers'][number], reason?: string) {
    setError(null);
    const payload = { organizationId, exportId: batch.id, state, ...(reason && { reason }) };
    const result = await run({ ...payload, attemptKey: attempt.keyFor(JSON.stringify(payload)) }).catch(
      () => null,
    );
    if (!result?.success) {
      setError(result ? describeFailure(result.error, errors, ANSWER_LOST) : ANSWER_LOST);
      return;
    }
    attempt.settle();
    close();
    showBanner({ variant: 'success', message: 'Die Angaben wurden gespeichert.' });
  }
  const reject = {
    id: 'reject',
    icon: MessageSquare,
    label: batch.state === 'accepted' ? 'Doch abgelehnt' : 'Abgelehnt',
    disabled: isPending,
    onClick: () => {
      setError(null);
      setDialog(
        `Übergabe ${batch.number}, ${title}. Danach kannst du eine korrigierte Übergabe erstellen. Kein Beleg geht verloren oder doppelt raus.`,
      );
    },
  };
  const pending = isPending && !dialog;
  return {
    error: dialog ? null : error,
    reject,
    handover: {
      id: 'send',
      icon: Send,
      label: 'Als übergeben eintragen',
      pending,
      disabled: isPending,
      onClick: () => save('handed_over'),
    },
    accept: {
      id: 'accept',
      icon: Check,
      label: 'Angenommen',
      pending,
      disabled: isPending,
      onClick: () => save('accepted'),
    },
    dialog: dialog && (
      <HandoverAnswerDialog
        description={dialog}
        close={close}
        pending={isPending}
        error={error}
        submit={(reason) => void save('rejected', reason)}
      />
    ),
  };
}
