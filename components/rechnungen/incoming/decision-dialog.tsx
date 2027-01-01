import { useState } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useFormDraft } from '@/hooks/use-form-draft';
import { invoiceRefusalText, isReopeningRefusal } from '@/lib/incoming-invoices/write-refusals';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export const invoiceReasons = {
  dispute: {
    label: 'Als strittig markieren',
    title: 'Rechnung als strittig markieren',
    description:
      'Du findest sie in der Liste unter „Strittig“. Bis du sie freigibst, zählt sie nicht zu den offenen Posten.',
  },
  reject: {
    label: 'Ablehnen',
    title: 'Rechnung ablehnen',
    description: 'Du findest die Rechnung danach unter „Abgelehnt“.',
  },
  reopen: {
    label: 'Wieder öffnen',
    title: 'Rechnung wieder öffnen',
    description: 'Die Rechnung steht danach wieder unter „Zu prüfen“.',
  },
};
export type InvoiceReason = keyof typeof invoiceReasons;
const fieldId = 'incoming-decision-reason';

export function InvoiceDecisionDialog({
  decision,
  initialReason,
  pending,
  error,
  step,
  close,
  review,
  submit,
}: {
  decision: InvoiceReason;
  initialReason: string;
  pending: boolean;
  error: string | null;
  /** Names what to do first, where the refusal alone only states a fact. */
  step: string | null;
  close: () => void;
  review: (reason: string) => void;
  submit: (reason: string) => void;
}) {
  const form = useFormDraft(() => ({ reason: initialReason }));
  const { reason } = form.draft;
  const [checked, setChecked] = useState(false);
  const invalid = reason.trim() ? undefined : invoiceRefusalText('reason_required');
  const copy = invoiceReasons[decision];
  // The page shows what changed, or the step to take first. The reason stays for the next try.
  const stale = !!error && (error === 'stale_version' || isReopeningRefusal(error));
  function confirm() {
    if (stale) return review(reason);
    setChecked(true);
    if (!focusFirstInvalidField({ [fieldId]: invalid })) submit(reason.trim());
  }
  return (
    <DialogLayout
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open) {
          if (stale) review(reason);
          else close();
        }
      }}
      title={copy.title}
      description={copy.description}
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: confirm,
          submit: { label: stale ? 'Rechnung prüfen' : copy.label, pending },
          error: error && (step ?? invoiceRefusalText(error)),
          sections: [
            {
              fields: (
                <Field
                  density="form"
                  label="Grund"
                  htmlFor={fieldId}
                  required
                  error={checked ? invalid : undefined}
                >
                  <Textarea
                    value={reason}
                    disabled={pending}
                    onBlur={() => setChecked(true)}
                    onChange={(event) => form.edit({ reason: event.target.value })}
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
