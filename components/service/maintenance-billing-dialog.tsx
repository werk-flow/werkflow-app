'use client';

import { useState } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import {
  recordMaintenanceBillingDecision,
  reverseMaintenanceBillingDecision,
} from '@/lib/maintenance/billing-actions';
import {
  isMaintenanceBillingAccessRefusal,
  type MaintenanceBillingRow,
} from '@/lib/maintenance/billing-types';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export type BillingTarget = {
  row: MaintenanceBillingRow;
  kind: 'in_sykasoft_abgerechnet' | 'nicht_abzurechnen' | 'reversal';
};
const labels = {
  in_sykasoft_abgerechnet: 'In Sykasoft abgerechnet',
  nicht_abzurechnen: 'Nicht abrechnen',
  reversal: 'Zurücknehmen',
};

/** The text field of the target's form. It keeps the focus while the save runs, read-only. */
const textFieldId = ({ kind }: BillingTarget) =>
  kind === 'in_sykasoft_abgerechnet' ? 'billing-number' : 'billing-reason';

type BillingDialogProps = {
  target: BillingTarget;
  onClose: () => void;
  onSaving: () => void;
  /** A refused or lost save: the list takes its row back and the dialog shows why. */
  onFailed: (revertMessage: string, show: (message: string) => void) => void;
  onDenied: () => void;
  onSaved: () => void;
};

async function saveBillingTarget(
  target: BillingTarget,
  key: string,
  values: { invoiceNumber: string; billingDay: string; reason: string },
) {
  const { invoiceNumber, billingDay, reason } = values;
  const input = { jobId: target.row.job_id, idempotencyKey: key };
  return target.kind === 'reversal'
    ? await reverseMaintenanceBillingDecision({ ...input, decisionId: target.row.decision_id, reason })
    : await recordMaintenanceBillingDecision(
        target.kind === 'in_sykasoft_abgerechnet'
          ? { ...input, kind: target.kind, invoiceNumber, billingDay }
          : { ...input, kind: target.kind, reason },
      );
}

function useBillingDecision({ target, onSaving, onFailed, onDenied, onSaved }: BillingDialogProps) {
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [billingDay, setBillingDay] = useState(getBusinessTodayIso);
  const [reason, setReason] = useState('');
  // Keep the key after a lost response; a changed form is a new intent.
  const [attempt, setAttempt] = useState({ fingerprint: '', key: crypto.randomUUID() });
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(async (key: string) => {
    setError(null);
    onSaving();
    try {
      const result = await saveBillingTarget(target, key, { invoiceNumber, billingDay, reason });
      if (!result.success) {
        if (isMaintenanceBillingAccessRefusal(result.error)) {
          onDenied();
          return;
        }
        onFailed(
          describeFailure(
            result,
            {
              maintenance_billing_stale:
                'Der Besuch wurde inzwischen anders abgerechnet. Lade die Liste neu.',
              maintenance_billing_visit_not_found: 'Der abgeschlossene Wartungsbesuch wurde nicht gefunden.',
            },
            'Die Entscheidung konnte nicht gespeichert werden. Versuche es erneut.',
          ),
          setError,
        );
        return;
      }
      onSaved();
    } catch (error) {
      if (isMaintenanceBillingAccessRefusal(error)) {
        onDenied();
        return;
      }
      onFailed('Die Antwort ist ausgeblieben. Versuche es erneut.', setError);
    }
  });
  const errors =
    target.kind === 'in_sykasoft_abgerechnet'
      ? {
          'billing-number': invoiceNumber.trim().length > 60 ? 'Gib höchstens 60 Zeichen ein.' : undefined,
          'billing-day': billingDay ? undefined : 'Wähle ein Datum.',
        }
      : {
          'billing-reason':
            reason.trim().length < 3 ? 'Gib eine Begründung mit mindestens 3 Zeichen ein.' : undefined,
        };
  function submit() {
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    // The pressed button is disabled while the save runs, which would drop the focus onto the dialog's frame.
    const textField = document.getElementById(textFieldId(target));
    textField?.focus();
    const fingerprint = JSON.stringify({ invoiceNumber, billingDay, reason });
    const next = attempt.fingerprint === fingerprint ? attempt : { fingerprint, key: crypto.randomUUID() };
    setAttempt(next);
    void run(next.key);
  }
  return {
    invoiceNumber,
    setInvoiceNumber,
    billingDay,
    setBillingDay,
    reason,
    setReason,
    attempted,
    errors,
    error,
    isPending,
    submit,
  };
}

function BillingFields({
  target,
  form,
}: {
  target: BillingTarget;
  form: ReturnType<typeof useBillingDecision>;
}) {
  const {
    invoiceNumber,
    setInvoiceNumber,
    billingDay,
    setBillingDay,
    reason,
    setReason,
    attempted,
    errors,
    isPending,
  } = form;
  if (target.kind !== 'in_sykasoft_abgerechnet')
    return (
      <Field
        density="form"
        label="Begründung"
        htmlFor="billing-reason"
        required
        error={attempted ? errors['billing-reason'] : undefined}
      >
        <Textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={1000}
          readOnly={isPending}
        />
      </Field>
    );
  return (
    <FormPair>
      <Field
        density="form"
        label="Rechnungsnummer in Sykasoft (optional)"
        htmlFor="billing-number"
        error={attempted ? errors['billing-number'] : undefined}
      >
        <Input
          value={invoiceNumber}
          onChange={(event) => setInvoiceNumber(event.target.value)}
          maxLength={60}
          readOnly={isPending}
        />
      </Field>
      <Field
        density="form"
        label="Datum"
        htmlFor="billing-day"
        required
        error={attempted ? errors['billing-day'] : undefined}
      >
        <DatePicker
          value={parseIsoLocalDate(billingDay)}
          onChange={(day) => setBillingDay(day ? toLocalDateString(day) : '')}
          disabled={isPending}
        />
      </Field>
    </FormPair>
  );
}

export function MaintenanceBillingDialog(props: BillingDialogProps) {
  const { target, onClose } = props;
  const form = useBillingDecision(props);
  return (
    <DialogLayout
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={labels[target.kind]}
      description={`${['Wartungsbesuch', target.row.job_number].filter(Boolean).join(' ')}. Die Entscheidung bleibt im Verlauf erhalten.`}
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [{ fields: <BillingFields target={target} form={form} /> }],
          onSubmit: form.submit,
          submit: { label: labels[target.kind], pending: form.isPending },
          error: form.error,
        },
      }}
    />
  );
}
